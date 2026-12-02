-- Task 71 round 2 (2026-12-02): restore mention 644 "Burp Castle" (doc 213), which round 1
-- superseded in 2026-12-02_noncity_bar_supersede.sql.
--
-- Why: its own comment (l4ysnlq) says "you'll see people coworking quietly, reading, etc.",
-- so it passes the bar rule as written (docs/extraction_guide.md, "Non-cafe venues"). The
-- top reply under it (l4z6uju, +36) disputes the claim; whether a reply can rebut a comment
-- is an open owner question, and no "rebuttal" rule is added without the owner.
--
-- Evidence fix: the stored evidence was only "It's a quiet bar where people shush each other
-- and it's generally quiet.", which carries no work claim. It is set to the comment's two
-- sentences, which include the coworking line (a verbatim substring of document 213's body).
-- attributes (noise: quiet) are unchanged.
--
-- Data fix, not a migration. One statement, safe to re-run: it is guarded on id, document_id
-- and mention_key, skips a row that was replaced (superseded_by set), and only updates while
-- superseded_at is set or the evidence differs, so a second run updates 0 rows. Nothing is
-- deleted and no other column changes.
with restore (id, document_id, mention_key, evidence) as (
  values
    (644, 213, 'burp castle|',
     'It''s a quiet bar where people shush each other and it''s generally quiet. you''ll see people coworking quietly, reading, etc.')
)
update cafe_mentions m
set superseded_at = null,
    evidence = r.evidence,
    updated_at = now()
from restore r
where m.id = r.id
  and m.document_id = r.document_id
  and m.mention_key = r.mention_key
  and m.superseded_by is null
  and (m.superseded_at is not null or m.evidence is distinct from r.evidence)
returning m.id, m.document_id, m.mention_key, m.superseded_at, m.evidence;
