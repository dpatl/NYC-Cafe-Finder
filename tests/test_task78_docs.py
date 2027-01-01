"""Acceptance tests for task 78, criterion 4 (docs), follow-up (e) and the schema rule.

- ``factory/CODEBASE.md`` and ``README.md`` each have a "How to audit a datapoint"
  heading whose section names the ``python -m pipeline trace`` command (with ``--cafe``,
  ``--attr`` and ``--json``) and the provenance chain it walks (``harvest_requests``,
  the locator, ``request_key``).
- Follow-up (e): a committed manifest says that a Reddit document's ``account_handle`` is
  its subreddit because author names are scrubbed (the task 77 manifest, or a task 78
  manifest under ``supabase/loads``).
- Task 78 needs no schema change as pinned (locators and ``raw_meta`` are jsonb). If the
  implementer adds one anyway, it is ``supabase/migrations/<version>_provenance_forward.sql``
  and is the last entry of the task 54 ``SCHEMA_MIGRATIONS`` list.
"""

from __future__ import annotations

import json
import re
from pathlib import Path

import pytest

from tests.test_task54_postgres import SCHEMA_MIGRATIONS

ROOT = Path(__file__).resolve().parent.parent
HEADING = re.compile(r"^(#{1,6})\s+How to audit a datapoint\s*$", re.IGNORECASE | re.MULTILINE)


def audit_section(path: Path) -> str:
    text = path.read_text(encoding="utf-8")
    match = HEADING.search(text)
    assert match, f"{path.name} has no 'How to audit a datapoint' heading"
    level = len(match.group(1))
    rest = text[match.end() :]
    end = re.search(rf"^#{{1,{level}}}\s", rest, re.MULTILINE)
    return rest[: end.start()] if end else rest


@pytest.mark.parametrize("name", ["factory/CODEBASE.md", "README.md"])
def test_criterion_4_docs_explain_how_to_audit_a_datapoint(name: str) -> None:
    section = audit_section(ROOT / name)
    assert "python -m pipeline trace" in section
    for flag in ("--cafe", "--attr", "--json"):
        assert flag in section, flag
    for term in ("harvest_requests", "locator", "request_key"):
        assert term in section, term


def test_criterion_e_manifest_notes_reddit_account_handle_is_the_subreddit() -> None:
    loads = ROOT / "supabase" / "loads"
    manifests = [loads / "2026-12-03_task77_manifest.json"]
    manifests += sorted(loads.glob("*task78*manifest.json"))
    for path in manifests:
        if not path.is_file():
            continue
        data = json.loads(path.read_text(encoding="utf-8"))
        for text in _strings(data):
            low = text.lower()
            if "account_handle" in low and "subreddit" in low and "scrub" in low:
                return
    pytest.fail("no manifest notes that Reddit account_handle is the subreddit (authors scrubbed)")


def _strings(value: object) -> list[str]:
    if isinstance(value, str):
        return [value]
    if isinstance(value, dict):
        return [s for k, v in value.items() for s in [*_strings(k), *_strings(v)]] + [
            json.dumps(value)
        ]
    if isinstance(value, list):
        return [s for v in value for s in _strings(v)]
    return []


def test_schema_change_if_any_is_the_provenance_forward_migration() -> None:
    migrations = ROOT / "supabase" / "migrations"
    forward = sorted(p.name for p in migrations.glob("*_provenance_forward.sql"))
    assert len(forward) <= 1
    if forward:
        assert re.fullmatch(r"\d{14}_provenance_forward\.sql", forward[0])
        assert SCHEMA_MIGRATIONS[-1] == forward[0]
    newer = [
        p.name
        for p in migrations.glob("*.sql")
        if p.name > "20261203021503_provenance_schema.sql"
        and p.name not in forward
        # Task 83 adds the section request view after task 78.
        and not p.name.endswith("_section_request_view.sql")
        # Task 182 adds provider 'monid' to the harvest_requests check.
        and not p.name.endswith("_harvest_requests_provider_monid.sql")
        # Task 204 adds the cafe_profiles table and refresh_cafe_profiles().
        and not p.name.endswith("_cafe_profiles.sql")
        # Task 205 adds work_friendly columns to cafe_profiles and extends the refresh.
        and not p.name.endswith("_cafe_profiles_work_friendly.sql")
        # Task 272 adds the viewer select policies and revokes client writes.
        and not p.name.endswith("_viewer_select_policies.sql")
        # Task 275 revokes default, view and trace_cafe client privileges.
        and not p.name.endswith("_default_privileges.sql")
        # Task 372 adds creator handle indexes and link_creator_documents().
        and not p.name.endswith("_creator_handles_unique.sql")
        # Task 374 adds the service-only creator_candidates table.
        and not p.name.endswith("_creator_candidates.sql")
        # Task 467 adds the service-only places landing, state and shadow tables.
        and not p.name.endswith("_places_build_tables.sql")
        # Task 473 adds the service-only places_publish() function.
        and not p.name.endswith("_places_publish.sql")
        # Task 511 adds the service-only cafe_match_holds table.
        and not p.name.endswith("_cafe_match_holds.sql")
        # Task 476 adds the service-only places_cutover_* snapshot tables.
        and not p.name.endswith("_places_cutover_snapshot.sql")
        # Factory-state migrations (factory_* tables) are not pipeline schema.
        and "_factory_" not in p.name
    ]
    assert newer == [], f"unexpected new migrations: {newer}"
