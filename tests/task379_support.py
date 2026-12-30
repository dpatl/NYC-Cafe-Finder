"""Shared facts for the task 379 acceptance checks (harvest run 2, an agent data run).

Builds on ``tests/task378_support.py`` (run 1). The run commits exactly one manifest,
``supabase/loads/2026-12-30_task379_harvest_run2_manifest.json``, and its load files with
the same ``2026-12-30_task379_harvest_run2_`` prefix::

    {
      "task": 379, "opportunity": 129, "run_at": "2026-12-30",
      "monid_calls": 140,                           # every Monid request of the run
      "calls": {"searches": 25, "picks": 115},      # sums to monid_calls
      "stop_reason": "targets_met" | "call_cap" | "pool_exhausted",
      "creators": [                                 # every creator searched, also those with
        {"id": 59, "tiktok_handle": "7znahh",       # no video loaded
         "own_videos": 7,                           # own videos the handle search returned
         "documents_before": 0,                     # documents with this creator_id
         "video_ids": ["7..."],                     # new documents loaded (strings, at most 5)
         "documents_after": 3}],
      "documents_added": 57,
      "files": ["2026-12-30_task379_harvest_run2_documents.sql", ...],
      "before": {<DONE>}, "after": {<DONE>},
      "shortfall": {},                              # see below
      "third_batch": "..."                          # only when shortfall is not empty
    }

DONE is the row of ``QUERIES["c4_done_criteria"]`` (all six done criteria of opportunity
129), with ``d4_matched_share`` a number rounded to 4 places. ``before`` equals the committed
baseline (``tests/fixtures/task379/baseline_2026-12-30.json``).

``shortfall`` names each target the ``after`` numbers miss, with how far short it is:
``d4_creators_with_3plus`` = 30 - after (a count), ``d4_matched_share`` = 0.4 - after (4
places), ``d5_distinct_cafes_linked`` = 100 - after (a count). It is ``{}`` when all three
are met, and then ``stop_reason`` must be ``targets_met``. A run that stops short
(``call_cap`` or ``pool_exhausted``) says in ``third_batch`` what a third batch would need.
``call_cap`` means fewer than ``CALL_CAP_SLACK`` calls were left under the cap.

The pool (spec): creators with id > 20, a TikTok handle and fewer than 3 documents, minus
those whose run-1 handle search returned fewer than 3 own videos. No creator row is added.

Monid cap: the spec allows 190 calls, but the day's free limit is 200 and 40 were used on
2026-12-30 by task 377, so this run may spend at most ``MAX_CALLS`` = 150 (10 kept spare).

The criterion 4 ``factory_events`` row has ``data`` =
``{"task": 379, "before": {<DONE>}, "after": {<DONE>}, "shortfall": {...}}``, the same
objects as the manifest. ``QUERIES`` is the read-only SQL for criteria 1 to 5; print it
with ``uv run python -m tests.task379_support``. Queries named ``*_violations`` must return
no rows.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from tests.task378_support import _count, _rows

ROOT = Path(__file__).resolve().parent.parent
LOADS = ROOT / "supabase" / "loads"
PREFIX = "2026-12-30_task379_harvest_run2_"
MANIFEST_NAME = f"{PREFIX}manifest.json"
MANIFEST_GLOB = "*_task379_harvest_run2_manifest.json"
BASELINE: dict[str, Any] = json.loads(
    (ROOT / "tests/fixtures/task379/baseline_2026-12-30.json").read_text(encoding="utf-8")
)
RUN1: dict[str, Any] = json.loads(
    (LOADS / "2026-12-29_task378_harvest_run1_manifest.json").read_text(encoding="utf-8")
)

SPEC_MAX_CALLS = 190
DAILY_LIMIT = 200
DAILY_MARGIN = 10
USED_TODAY = BASELINE["monid_calls_used_today"]
MAX_CALLS = min(SPEC_MAX_CALLS, DAILY_LIMIT - DAILY_MARGIN - USED_TODAY)  # 150
CALL_CAP_SLACK = 10
MIN_DOCS = 3
MAX_VIDEOS = 5
MIN_RUN1_YIELD = 3
TARGET_CREATORS = 30
TARGET_SHARE = 0.4
TARGET_CAFES = 100
STOP_REASONS = ("targets_met", "call_cap", "pool_exhausted")
DONE_KEYS = (
    "d1_creators",
    "d1_duplicate_handles",
    "d2_scored_candidates",
    "d2_routes",
    "d3_unlinked_tiktok_documents",
    "d4_creators_with_3plus",
    "d4_documents",
    "d4_matched_documents",
    "d4_matched_share",
    "d5_distinct_cafes_linked",
    "d6_instagram_only_unlinked",
    "d6_paid_credits",
)
# Numbers a harvest run cannot move: ``after`` must repeat ``before`` (or the fixed value).
UNMOVED = ("d1_creators", "d2_scored_candidates", "d2_routes")
MUST_BE_ZERO = (
    "d1_duplicate_handles",
    "d3_unlinked_tiktok_documents",
    "d6_instagram_only_unlinked",
    "d6_paid_credits",
)

CREATORS: dict[int, dict[str, Any]] = {c["id"]: c for c in BASELINE["creators"]}
RUN1_YIELD: dict[int, int] = {c["id"]: c["own_videos"] for c in RUN1["creators"]}
KNOWN_VIDEOS: frozenset[str] = frozenset(
    d[1] for c in BASELINE["creators"] for d in c["documents"] if d[1]
)


def skip_reason(creator_id: object) -> str | None:
    """Why a creator is outside run 2's pool, or None when it may be searched."""
    c = CREATORS.get(creator_id) if type(creator_id) is int else None
    if c is None:
        return "not a creator this opportunity added"
    if not c["tiktok_handle"]:
        return "has no TikTok handle"
    if len(c["documents"]) >= MIN_DOCS:
        return f"already had {MIN_DOCS} documents"
    if RUN1_YIELD.get(c["id"], MIN_RUN1_YIELD) < MIN_RUN1_YIELD:
        return "run 1 handle search returned fewer than 3 own videos"
    return None


POOL = [c for c in BASELINE["creators"] if skip_reason(c["id"]) is None]

_MAX_DOC = BASELINE["max_document_id"]
_PAIRS = json.dumps(
    {
        **BASELINE["documents_of_creators_1_20"],
        **{str(c["id"]): [d[0] for d in c["documents"]] for c in BASELINE["creators"]},
    },
    separators=(",", ":"),
)
_VIDEO = "substring(url from '/(?:video|photo)/([0-9]+)')"

QUERIES: dict[str, str] = {
    # Every span of the task with its spend, and the total: total <= 150, no other resource.
    "c1_spend": """
select id, stage, status, metadata->'spend' as spend,
       sum((metadata->'spend'->>'monid_calls')::numeric) over () as total_monid_calls
from factory_runs
where project = 'nyc-cafe-finder' and task_id = 379
order by id""",
    "c1_other_resource_violations": """
select r.id, s.key, s.value
from factory_runs r cross join lateral jsonb_each(r.metadata->'spend') s
where r.project = 'nyc-cafe-finder' and r.task_id = 379 and s.key <> 'monid_calls'""",
    # Monid calls by UTC day over every span of the project: no day above 200.
    "c1_daily_limit_violations": """
select (started_at at time zone 'UTC')::date as day,
       sum((metadata->'spend'->>'monid_calls')::numeric) as monid_calls
from factory_runs
where project = 'nyc-cafe-finder' and metadata->'spend' ? 'monid_calls'
group by 1 having sum((metadata->'spend'->>'monid_calls')::numeric) > 200""",
    # The new documents; compare video ids and counts with the manifest.
    "c2_new_documents": f"""
select id, creator_id, account_handle, {_VIDEO} as video_id, processed_at
from documents where id > {_MAX_DOC} order by creator_id, id""",
    "c2_new_document_violations": f"""
select d.id, d.source_name, d.creator_id, d.account_handle, d.processed_at
from documents d left join content_creators c on c.id = d.creator_id
where d.id > {_MAX_DOC}
  and (d.creator_id is null or d.source_name <> 'tiktok'
       or coalesce(btrim(d.account_handle), '') = '' or d.processed_at is null
       or lower(ltrim(d.account_handle, '@')) is distinct from lower(c.tiktok_handle))""",
    # Criteria 2, 3 and 4: the six done criteria. Baseline 150, 0, 622, 3, 0, 16, 59, 27,
    # 0.4576, 75, 0, 0. ``after`` in the manifest and the events row must equal this row.
    "c4_done_criteria": f"""
with norm as (
    select c.id, p.platform, lower(ltrim(btrim(p.handle), '@')) as handle
    from content_creators c
    cross join lateral (values ('tiktok', c.tiktok_handle), ('instagram', c.instagram_handle),
                               ('youtube', c.youtube_handle)) p(platform, handle)
    where coalesce(btrim(p.handle), '') <> ''
), heavy as (
    select c.id from content_creators c join documents d on d.creator_id = c.id
    where c.id > 20 group by c.id having count(*) >= {MIN_DOCS}
), heavy_docs as (
    select d.id, exists (
        select 1 from cafe_mentions m
        where m.document_id = d.id and m.superseded_at is null and m.cafe_id is not null
    ) as matched
    from documents d join heavy h on h.id = d.creator_id
)
select
    (select count(*) from content_creators) as d1_creators,
    (select count(*) from (select 1 from norm group by platform, handle
                           having count(*) > 1) x) as d1_duplicate_handles,
    (select count(*) from creator_candidates where score is not null) as d2_scored_candidates,
    (select count(distinct s) from creator_candidates cc
     cross join lateral unnest(cc.sources) s) as d2_routes,
    (select count(*) from documents d
     where d.source_name = 'tiktok' and d.creator_id is null
       and exists (select 1 from content_creators c
                   where lower(c.tiktok_handle) = lower(ltrim(btrim(d.account_handle), '@'))))
        as d3_unlinked_tiktok_documents,
    (select count(*) from heavy) as d4_creators_with_3plus,
    (select count(*) from heavy_docs) as d4_documents,
    (select count(*) from heavy_docs where matched) as d4_matched_documents,
    (select coalesce(round(avg(matched::int), 4), 0) from heavy_docs) as d4_matched_share,
    (select count(distinct m.cafe_id)
     from cafe_mentions m join documents x on x.id = m.document_id
     where x.creator_id is not null and m.superseded_at is null
       and m.cafe_id is not null) as d5_distinct_cafes_linked,
    (select count(*) from content_creators c
     where c.id > 20 and coalesce(btrim(c.instagram_handle), '') <> ''
       and coalesce(btrim(c.tiktok_handle), '') = ''
       and coalesce(btrim(c.youtube_handle), '') = ''
       and not exists (select 1 from documents d join cafe_mentions m on m.document_id = d.id
                       where d.creator_id = c.id and m.superseded_at is null
                         and m.cafe_id is not null)) as d6_instagram_only_unlinked,
    (select coalesce(sum(amount), 0) from factory_external_spend
     where level = 'opportunity' and opportunity_id = 129
       and resource <> 'monid_calls') as d6_paid_credits""",
    # At least one row; its before/after/shortfall equal the manifest's.
    "c4_event": """
select id, at, message, data->'before' as before, data->'after' as after,
       data->'shortfall' as shortfall
from factory_events
where project = 'nyc-cafe-finder' and data->>'task' = '379'
  and data->'before' is not null and data->'after' is not null
order by id""",
    # Exactly one row, unchanged = true. Times as epochs, so the session time zone is moot.
    "c5_rows_1_20": f"""
select count(*) as row_count, md5(string_agg((
           (to_jsonb(c) - 'created_at' - 'updated_at') || jsonb_build_object(
               'created', extract(epoch from c.created_at),
               'updated', extract(epoch from c.updated_at)))::text, E'\\n' order by c.id))
       = '{BASELINE["rows_1_20_md5"]}' as unchanged
from content_creators c where c.id <= 20""",
    "c5_duplicate_handle_violations": """
select p.platform, lower(ltrim(btrim(p.handle), '@')) as handle, count(*)
from content_creators c
cross join lateral (values ('tiktok', c.tiktok_handle), ('instagram', c.instagram_handle),
                           ('youtube', c.youtube_handle)) p(platform, handle)
where coalesce(btrim(p.handle), '') <> ''
group by 1, 2 having count(*) > 1""",
    "c5_duplicate_document_violations": f"""
select 'url' as kind, url as value, count(*) from documents group by url having count(*) > 1
union all
select 'video', {_VIDEO}, count(*) from documents
where source_name = 'tiktok' group by 2 having count(*) > 1""",
    # A baseline creator-linked document that is gone, or now has another creator (or none).
    "c5_creator_changed_violations": f"""
select v.value::bigint as document_id, b.key::bigint as creator_before,
       d.creator_id as creator_now
from jsonb_each('{_PAIRS}'::jsonb) b
cross join lateral jsonb_array_elements_text(b.value) v
left join documents d on d.id = v.value::bigint
where d.creator_id is distinct from b.key::bigint""",
}


def _share(value: object) -> float | None:
    """A share from 0 to 1 (int or float, never bool or text), else None."""
    if type(value) not in (int, float):
        return None
    assert isinstance(value, int | float)
    return float(value) if 0 <= value <= 1 else None


def done_problems(name: str, value: object) -> list[str]:
    """Shape and self-consistency of one DONE object."""
    if not isinstance(value, dict) or set(value) != set(DONE_KEYS):
        return [f"{name}: needs exactly the keys {DONE_KEYS}"]
    found = [
        f"{name}.{k}: not a count"
        for k in DONE_KEYS
        if k != "d4_matched_share" and _count(value[k]) < 0
    ]
    share = _share(value["d4_matched_share"])
    if share is None:
        found.append(f"{name}.d4_matched_share: not a number from 0 to 1")
    elif not found:
        docs, matched = value["d4_documents"], value["d4_matched_documents"]
        if matched > docs:
            found.append(f"{name}.d4_matched_documents: more than d4_documents")
        elif abs(share - (matched / docs if docs else 0)) > 0.0001:
            found.append(f"{name}.d4_matched_share: is not matched / documents")
    return found


def expected_shortfall(after: Mapping[str, Any]) -> dict[str, float | int]:
    """The shortfall the spec asks for, from a well-formed DONE object."""
    out: dict[str, float | int] = {}
    if after["d4_creators_with_3plus"] < TARGET_CREATORS:
        out["d4_creators_with_3plus"] = TARGET_CREATORS - after["d4_creators_with_3plus"]
    if after["d4_matched_share"] < TARGET_SHARE:
        out["d4_matched_share"] = round(TARGET_SHARE - after["d4_matched_share"], 4)
    if after["d5_distinct_cafes_linked"] < TARGET_CAFES:
        out["d5_distinct_cafes_linked"] = TARGET_CAFES - after["d5_distinct_cafes_linked"]
    return out


def manifest_problems(m: Mapping[str, Any]) -> list[str]:
    """Every way ``m`` breaks criteria 1 to 5 or contradicts itself; [] when it is good."""
    out: list[str] = []

    def need(ok: bool, problem: str) -> None:
        if not ok:
            out.append(problem)

    need(m.get("task") == 379 and m.get("opportunity") == 129, "task/opportunity: wrong ids")
    run_at = m.get("run_at")
    need(
        isinstance(run_at, str) and len(run_at) == 10 and run_at > RUN1["run_at"],
        "run_at: not a later UTC day than run 1",
    )
    reason = m.get("stop_reason")
    need(reason in STOP_REASONS, "stop_reason: unknown value")

    calls = m.get("calls") if isinstance(m.get("calls"), dict) else {}
    assert isinstance(calls, dict)
    total, searches, picks = (
        _count(v) for v in (m.get("monid_calls"), calls.get("searches"), calls.get("picks"))
    )
    need(0 <= total <= MAX_CALLS, f"monid_calls: not a count up to {MAX_CALLS}")
    need(set(calls) == {"searches", "picks"}, "calls: needs exactly searches and picks")
    need(min(searches, picks) >= 0 and searches + picks == total, "calls: do not sum to total")

    creators = _rows(m.get("creators"))
    ids = [c.get("id") for c in creators]
    need(bool(creators) and len(set(map(str, ids))) == len(ids), "creators: empty or repeated")
    need(searches >= len(creators), "calls.searches: fewer than one per creator")
    videos: list[object] = []
    reached = 0
    reached_docs = 0
    for c in creators:
        who = f"creator {c.get('id')}"
        why = skip_reason(c.get("id"))
        if why is not None:
            out.append(f"{who}: {why}")
            continue
        base = CREATORS[c["id"]]
        old = len(base["documents"])
        loaded = c.get("video_ids")
        loaded = loaded if isinstance(loaded, list) else [None]
        videos += loaded
        after = _count(c.get("documents_after"))
        need(c.get("tiktok_handle") == base["tiktok_handle"], f"{who}: handle mismatch")
        need(_count(c.get("documents_before")) == old, f"{who}: documents_before is wrong")
        need(after == old + len(loaded), f"{who}: documents_after is not before + loaded")
        need(len(loaded) <= MAX_VIDEOS, f"{who}: more than {MAX_VIDEOS} videos")
        need(_count(c.get("own_videos")) >= len(loaded), f"{who}: loaded more than were found")
        if after >= MIN_DOCS:
            reached += 1
            reached_docs += after
    strings = [v for v in videos if isinstance(v, str)]
    need(
        len(strings) == len(videos) and all(v.isascii() and v.isdigit() for v in strings),
        "video_ids: must be strings of digits",
    )
    need(len(set(map(str, videos))) == len(videos), "video_ids: repeated")
    need(not KNOWN_VIDEOS & set(strings), "video_ids: a video already in documents")
    need(_count(m.get("documents_added")) == len(videos), "documents_added: not the video count")
    need(picks >= len(videos), "calls.picks: fewer than one per loaded video")

    files = m.get("files")
    names = [f for f in files if isinstance(f, str)] if isinstance(files, list) else []
    need(
        bool(names)
        and len(names) == len(files or [])
        and all(f.startswith(PREFIX) and "/" not in f and (LOADS / f).is_file() for f in names),
        f"files: need committed supabase/loads/{PREFIX}* files",
    )
    if videos:
        need(any(f.endswith("documents.sql") for f in names), "files: no documents.sql")

    before, after_m = m.get("before"), m.get("after")
    shape = done_problems("before", before) + done_problems("after", after_m)
    out += shape
    need(before == BASELINE["done_criteria"], "before: is not the committed baseline")
    shortfall = m.get("shortfall")
    if not shape and isinstance(after_m, dict) and isinstance(before, dict):
        start = BASELINE["done_criteria"]
        for k in UNMOVED:
            need(after_m[k] == start[k], f"after.{k}: a harvest run cannot change it")
        for k in MUST_BE_ZERO:
            need(after_m[k] == 0, f"after.{k}: must be 0")
        need(
            after_m["d4_creators_with_3plus"] == start["d4_creators_with_3plus"] + reached,
            "after.d4_creators_with_3plus: is not baseline + reached",
        )
        need(
            after_m["d4_documents"] == start["d4_documents"] + reached_docs,
            "after.d4_documents: is not baseline + the reached creators' documents",
        )
        want = expected_shortfall(after_m)
        got = shortfall if isinstance(shortfall, dict) else None
        need(
            got is not None
            and set(got) == set(want)
            and all(type(got[k]) in (int, float) and abs(got[k] - want[k]) <= 0.0001 for k in want),
            f"shortfall: must be exactly {want}",
        )
        if want:
            need(reason != "targets_met", "stop_reason: targets_met but a target is short")
            note = m.get("third_batch")
            need(isinstance(note, str) and bool(note.strip()), "third_batch: needs a plan")
        else:
            need(reason == "targets_met", "stop_reason: every target is met")
    if reason == "call_cap":
        need(total > MAX_CALLS - CALL_CAP_SLACK, "stop_reason: call_cap with calls to spare")
    if reason == "pool_exhausted":
        searched = {c.get("id") for c in creators}
        need(all(p["id"] in searched for p in POOL), "stop_reason: pool not exhausted")
    return out


if __name__ == "__main__":
    for name, sql in QUERIES.items():
        print(f"-- {name}{sql};\n")
