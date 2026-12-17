"""The ``locate_quote`` rules as one SQL query, for computing locators where the bodies are.

Document bodies live in Supabase and are too large to move through an agent session, so
task 77 computed the locators in the database with this query (the same rules as
``pipeline.provenance.locator.locate_quote``) and wrote the results into a literal,
guarded load. ``tests/test_task77_locator_sql_parity.py`` runs it on a real Postgres
against the ``locate_quote`` fixtures, so the two cannot drift apart unnoticed.

The query reads a relation ``locator_input(mention_id, attribute, evidence, body,
source_type, source_name)`` (a CTE or view supplied by the caller) and returns
``mention_id, attribute, found, section, comment_permalink``. The quote is matched as a
case-insensitive regular expression with every whitespace run widened to ``\\s+``.

Task 78 added the ``On-screen text:`` block: the social section is decided by the last
``Transcript:`` / ``On-screen text:`` header before the quote (the greedy leading ``.*``
picks the last one), as in ``locate_quote``. Task 182 added the ``Comments:`` block:
after its header every quote is ``comment`` (no permalink; only Reddit has one).
``request_key`` is not computed here: it comes from
``documents.raw_meta.section_requests``, which callers can join themselves.
"""

from __future__ import annotations

LOCATOR_SQL = r"""
with q as (
  select
    i.mention_id,
    i.attribute,
    i.body,
    lower(coalesce(i.source_type, '')) as st,
    lower(coalesce(i.source_name, '')) as sn,
    regexp_replace(
      regexp_replace(btrim(coalesce(i.evidence, '')), '([.^$*+?()\[\]{}|\\])', '\\\1', 'g'),
      '\s+', '\\s+', 'g'
    ) as pat
  from locator_input i
),
p as (
  select
    q.*,
    case when q.pat = '' or q.body is null then 0
         else regexp_instr(q.body, q.pat, 1, 1, 0, 'i') end as start
  from q
),
pre as (
  select p.*, case when p.start > 0 then left(p.body, p.start - 1) end as prefix
  from p
),
mk as (
  select
    pre.*,
    (
      select m.match[2]
      from regexp_matches(
        coalesce(pre.prefix, ''), '(?:^|\n[ \t]*\n)(\[c (\S+)\] \(\+?-?\d+\))', 'g'
      ) with ordinality as m(match, ord)
      order by m.ord desc
      limit 1
    ) as permalink,
    substring(
      pre.prefix from '^.*(?:^|\n[ \t]*\n)(Transcript|On-screen text|Comments):[ \t]*\n'
    ) as block,
    substring(
      pre.prefix from '^.*(?:^|\n[ \t]*\n)(?:Transcript|On-screen text|Comments):[ \t]*\n(.*)$'
    ) as block_tail
  from pre
)
select
  mk.mention_id,
  mk.attribute,
  mk.start > 0 as found,
  case
    when mk.start = 0 then null
    when mk.st = 'reddit' or mk.sn = 'reddit' then
      case
        when mk.permalink is not null then 'comment'
        when mk.prefix ~ '\n[ \t]*\n' then 'post'
        else 'title'
      end
    when mk.st = 'review' then 'review'
    when mk.st = 'video' or mk.sn in ('tiktok', 'instagram') then
      case
        when mk.block is null then 'caption'
        when mk.block = 'Comments' then 'comment'
        when mk.block_tail ~ '\n[ \t]*\n' then 'description'
        when mk.block = 'Transcript' then 'transcript'
        else 'on_screen_text'
      end
    else 'post'
  end as section,
  case
    when mk.start > 0 and (mk.st = 'reddit' or mk.sn = 'reddit') then mk.permalink
  end as comment_permalink
from mk
"""
