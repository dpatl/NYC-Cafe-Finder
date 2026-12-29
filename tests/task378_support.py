"""Shared facts for the task 378 acceptance checks (harvest run 1, an agent data run).

The run commits exactly one manifest, ``supabase/loads/<date>_task378_harvest_run1_manifest.json``::

    {
      "task": 378, "opportunity": 129, "run_at": "2026-12-29",
      "outcome": "completed" | "probe_stopped",
      "monid_calls": 173,                          # every Monid request, probe included
      "calls": {"searches": 15, "picks": 158},     # sums to monid_calls
      "probe": {"passed": true, "creators": [      # exactly 3
        {"id": 42, "tiktok_handle": "...", "own_videos": 7}]},
      "suggested_query": "...",                    # only when outcome is probe_stopped
      "creators": [                                # every creator searched, probe included,
        {"id": 42, "tiktok_handle": "...",         # also those with no video loaded
         "own_videos": 7,                          # own videos the handle search returned
         "documents_before": 2,                    # TikTok documents, creator_id set
         "video_ids": ["7..."],                    # new documents loaded (strings, at most 5)
         "documents_after": 3}],
      "documents_added": 57,
      "before": {<METRICS>}, "after": {<METRICS>}
    }

METRICS are the columns of ``QUERIES["c4_metrics"]``. ``before`` equals the committed baseline.
The criterion 4 ``factory_events`` row has ``data`` = ``{"task": 378, "before": .., "after": ..}``
with the same two objects.

``QUERIES`` is the read-only SQL for criteria 1 to 6; print it with
``uv run python -m tests.task378_support``. Queries named ``*_violations`` must return no rows.
"""

from __future__ import annotations

import json
from collections.abc import Mapping
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parent.parent
LOADS = ROOT / "supabase" / "loads"
MANIFEST_GLOB = "*_task378_harvest_run1_manifest.json"
BASELINE: dict[str, Any] = json.loads(
    (ROOT / "tests/fixtures/task378/baseline_2026-12-29.json").read_text(encoding="utf-8")
)

MAX_CALLS = 190
MIN_CREATORS = 12
MIN_DOCS = 3
MAX_VIDEOS = 5
PROBE_SIZE = 3
PROBE_MIN_PASSING = 2
METRICS = (
    "creators_with_3plus",
    "documents",
    "matched_documents",
    "matched_share",
    "distinct_cafes_linked",
)

_MAX_DOC = BASELINE["max_document_id"]
_PAIRS = json.dumps(BASELINE["document_creators"], separators=(",", ":"))
_BEFORE = json.dumps({str(c["id"]): len(c["video_ids"]) for c in BASELINE["new_creators"]})
_VIDEO = "substring(url from '/(?:video|photo)/([0-9]+)')"

QUERIES: dict[str, str] = {
    # Every span of the task with its spend, and the total: total <= 190, no other resource.
    "c1_spend": """
select id, stage, status, metadata->'spend' as spend,
       sum((metadata->'spend'->>'monid_calls')::numeric) over () as total_monid_calls
from factory_runs
where project = 'nyc-cafe-finder' and task_id = 378
order by id""",
    "c1_other_resource_violations": """
select r.id, s.key, s.value
from factory_runs r cross join lateral jsonb_each(r.metadata->'spend') s
where r.project = 'nyc-cafe-finder' and r.task_id = 378 and s.key <> 'monid_calls'""",
    # Creators that gained documents: at least 12 rows with reached = true, unless the probe
    # stopped the run (then no rows, and c2_task_status shows blocked with the counts).
    "c2_creators": f"""
select c.id, c.tiktok_handle, (b.value)::int as documents_before,
       count(d.id) as documents_now,
       count(d.id) filter (where d.id > {_MAX_DOC}) as documents_added,
       (b.value)::int < {MIN_DOCS} and count(d.id) >= {MIN_DOCS} as reached
from jsonb_each_text('{_BEFORE}'::jsonb) b
join content_creators c on c.id = b.key::bigint
join documents d on d.creator_id = c.id and d.source_name = 'tiktok'
group by c.id, c.tiktok_handle, b.value
having count(d.id) filter (where d.id > {_MAX_DOC}) > 0
order by c.id""",
    "c2_task_status": """
select t.status, t.blocked_reason from factory_tasks t
where t.project = 'nyc-cafe-finder' and t.id = 378""",
    # The new documents; compare video ids with the manifest.
    "c3_new_documents": f"""
select id, creator_id, account_handle, {_VIDEO} as video_id, processed_at
from documents where id > {_MAX_DOC} order by creator_id, id""",
    "c3_violations": f"""
select d.id, d.source_name, d.creator_id, d.account_handle, d.processed_at
from documents d left join content_creators c on c.id = d.creator_id
where d.id > {_MAX_DOC}
  and (d.creator_id is null or coalesce(btrim(d.account_handle), '') = ''
       or d.processed_at is null
       or lower(ltrim(d.account_handle, '@')) is distinct from lower(c.tiktok_handle))""",
    # Baseline values: 4, 51, 42, 0.8235, 72.
    "c4_metrics": f"""
with d as (
    select d.id, d.creator_id, exists (
        select 1 from cafe_mentions m
        where m.document_id = d.id and m.superseded_at is null and m.cafe_id is not null
    ) as matched
    from documents d where d.creator_id > 20 and d.source_name = 'tiktok'
)
select (select count(*) from (select 1 from d group by creator_id
                              having count(*) >= {MIN_DOCS}) x) as creators_with_3plus,
       (select count(*) from d) as documents,
       (select count(*) from d where matched) as matched_documents,
       (select round(avg(matched::int), 4) from d) as matched_share,
       (select count(distinct m.cafe_id)
        from cafe_mentions m join documents x on x.id = m.document_id
        where x.creator_id is not null and m.superseded_at is null
          and m.cafe_id is not null) as distinct_cafes_linked""",
    # At least one row, its numbers equal to the manifest's.
    "c4_event": """
select id, at, message, data->'before' as before, data->'after' as after
from factory_events
where project = 'nyc-cafe-finder' and data->>'task' = '378'
  and data->'before' is not null and data->'after' is not null
order by id""",
    "c5_duplicate_violations": f"""
select 'url' as kind, url as value, count(*) from documents group by url having count(*) > 1
union all
select 'video', {_VIDEO}, count(*) from documents
where source_name = 'tiktok' group by 2 having count(*) > 1""",
    # A baseline document that is gone, or now has another creator (or none).
    "c5_creator_changed_violations": f"""
select v.value::bigint as document_id, b.key::bigint as creator_before,
       d.creator_id as creator_now
from jsonb_each('{_PAIRS}'::jsonb) b
cross join lateral jsonb_array_elements_text(b.value) v
left join documents d on d.id = v.value::bigint
where d.creator_id is distinct from b.key::bigint""",
    # Exactly one row, unchanged = true. Times as epochs, so the session time zone is moot.
    "c6_rows_1_20": f"""
select count(*) as row_count, md5(string_agg((
           (to_jsonb(c) - 'created_at' - 'updated_at') || jsonb_build_object(
               'created', extract(epoch from c.created_at),
               'updated', extract(epoch from c.updated_at)))::text, E'\\n' order by c.id))
       = '{BASELINE["rows_1_20_md5"]}' as unchanged
from content_creators c where c.id <= 20""",
}


def _count(value: object) -> int:
    """A non-negative whole number, else -1 (bool, float, text and missing are not counts)."""
    return value if type(value) is int and value >= 0 else -1


def _rows(value: object) -> list[Mapping[str, Any]]:
    return [r for r in value if isinstance(r, dict)] if isinstance(value, list) else []


def _metrics_problems(name: str, value: object) -> list[str]:
    if not isinstance(value, dict) or set(value) != set(METRICS):
        return [f"{name}: needs exactly the keys {METRICS}"]
    counts = [k for k in METRICS if k != "matched_share"]
    found = [f"{name}.{k}: not a count" for k in counts if _count(value[k]) < 0]
    share = value["matched_share"]
    if type(share) not in (int, float) or not 0 <= share <= 1:
        found.append(f"{name}.matched_share: not a number from 0 to 1")
    elif not found and value["documents"]:
        if abs(share - value["matched_documents"] / value["documents"]) > 0.001:
            found.append(f"{name}.matched_share: is not matched_documents / documents")
    return found


def manifest_problems(m: Mapping[str, Any]) -> list[str]:
    """Every way ``m`` breaks criteria 1 and 2 or contradicts itself; [] when it is good."""
    out: list[str] = []

    def need(ok: bool, problem: str) -> None:
        if not ok:
            out.append(problem)

    known = {c["id"]: c for c in BASELINE["new_creators"]}
    stopped = m.get("outcome") == "probe_stopped"
    need(m.get("task") == 378 and m.get("opportunity") == 129, "task/opportunity: wrong ids")
    need(m.get("outcome") in ("completed", "probe_stopped"), "outcome: unknown value")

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
    need(bool(creators) and len(set(ids)) == len(ids), "creators: empty or repeated")
    need(searches >= len(creators), "calls.searches: fewer than one per creator")
    videos: list[object] = []
    reached = 0
    for c in creators:
        who = f"creator {c.get('id')}"
        base = known.get(c.get("id"))
        if base is None:
            out.append(f"{who}: not a creator this opportunity added")
            continue
        old = base["video_ids"]
        loaded = c.get("video_ids")
        loaded = loaded if isinstance(loaded, list) else [None]
        videos += loaded
        after = _count(c.get("documents_after"))
        need(c.get("tiktok_handle") == base["tiktok_handle"], f"{who}: handle mismatch")
        need(len(old) < MIN_DOCS, f"{who}: already had {MIN_DOCS} documents")
        need(_count(c.get("documents_before")) == len(old), f"{who}: documents_before is wrong")
        need(after == len(old) + len(loaded), f"{who}: documents_after is not before + loaded")
        need(len(loaded) <= MAX_VIDEOS, f"{who}: more than {MAX_VIDEOS} videos")
        need(_count(c.get("own_videos")) >= len(loaded), f"{who}: loaded more than were found")
        need(not set(old) & {v for v in loaded if isinstance(v, str)}, f"{who}: old video loaded")
        reached += after >= MIN_DOCS
    need(
        all(isinstance(v, str) and v.isascii() and v.isdigit() for v in videos),
        "video_ids: must be strings of digits",
    )
    need(len(set(map(str, videos))) == len(videos), "video_ids: repeated")
    need(_count(m.get("documents_added")) == len(videos), "documents_added: not the video count")
    need(picks >= len(videos), "calls.picks: fewer than one per loaded video")

    probe = m.get("probe") if isinstance(m.get("probe"), dict) else {}
    assert isinstance(probe, dict)
    probed = _rows(probe.get("creators"))
    passing = sum(_count(p.get("own_videos")) >= MIN_DOCS for p in probed)
    need(len({p.get("id") for p in probed}) == len(probed) == PROBE_SIZE, "probe: not 3 creators")
    need(all(_count(p.get("own_videos")) >= 0 for p in probed), "probe: own_videos not a count")
    found = {(c.get("id"), c.get("tiktok_handle"), c.get("own_videos")) for c in creators}
    need(
        all((p.get("id"), p.get("tiktok_handle"), p.get("own_videos")) in found for p in probed),
        "probe: differs from the creators list",
    )
    need(probe.get("passed") is (passing >= PROBE_MIN_PASSING), "probe.passed: not the rule")
    need(stopped is not (passing >= PROBE_MIN_PASSING), "outcome: contradicts the probe")

    before, after_m = m.get("before"), m.get("after")
    shape = _metrics_problems("before", before) + _metrics_problems("after", after_m)
    out += shape
    need(before == BASELINE["metrics"], "before: is not the committed baseline")
    if not shape and isinstance(after_m, dict):
        start = BASELINE["metrics"]
        need(
            after_m["documents"] == start["documents"] + len(videos),
            "after.documents: is not baseline + loaded",
        )
        need(
            after_m["creators_with_3plus"] == start["creators_with_3plus"] + reached,
            "after.creators_with_3plus: is not baseline + reached",
        )

    if stopped:
        need(len(creators) == PROBE_SIZE and picks == 0 and not videos, "stopped: spent past probe")
        query = m.get("suggested_query")
        need(isinstance(query, str) and bool(query.strip()), "stopped: needs suggested_query")
    else:
        need(reached >= MIN_CREATORS, f"creators: only {reached} have {MIN_DOCS}+ documents")
    return out


if __name__ == "__main__":
    for name, sql in QUERIES.items():
        print(f"-- {name}{sql};\n")
