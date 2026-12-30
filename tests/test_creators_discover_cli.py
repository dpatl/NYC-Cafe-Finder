"""Acceptance tests for task 374, criterion 7 and the CLI: ``python -m pipeline.creators.discover``.

Offline: the CLI reads files and writes files, nothing else. The SQL it writes is run on a
real Postgres by ``tests/test_task374_creator_candidates_postgres.py``.

Pinned here (the spec leaves them open):

- the summary file is ``<out>/summary.json``, an object with ``routes`` (a mapping keyed by
  route name), ``above_threshold``, ``below_threshold`` (candidate counts) and ``threshold``;
- ``--cafes`` is a JSON array of objects with at least ``name``;
- an ``--observations`` JSONL line holds ``platform``, ``handle``, ``display_name``, ``url``,
  ``text``, ``posted_at`` (ISO or null) and ``source``; ``names_cafe`` / ``nyc_signal`` are
  worked out from ``text`` with the ``--cafes`` names and the NYC rule;
- ``--threshold`` outside 0..1 or not a number is a usage error (exit 2), like ``--out``
  inside the checkout; neither writes anything.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from typing import Any

import pytest

from tests.creators_support import (
    DOCUMENTS,
    REPO_ROOT,
    export_row,
    iso_days_ago,
    run_discover,
    write_inputs,
)

EXIT_USAGE = 2
OUTPUTS = {"candidates.sql", "promote.sql", "summary.json"}
PACKAGE = REPO_ROOT / "pipeline" / "creators"


def _docs() -> list[dict[str, Any]]:
    return [export_row(d) for d in DOCUMENTS]


def _small_docs() -> list[dict[str, Any]]:
    return [
        {
            "account_handle": "@PaiPaiMill",
            "source_name": "tiktok",
            "url": f"https://www.tiktok.com/@paipaimill/video/{i}",
            "published_at": iso_days_ago(10 + i),
            "body": "cafes in nyc",
            "has_active_cafe_mention": i < 2,
        }
        for i in range(4)
    ]


def _ok(result: subprocess.CompletedProcess[str]) -> None:
    assert result.returncode == 0, (result.returncode, result.stdout, result.stderr)


def _entries(folder: Path) -> set[str]:
    return {p.name for p in folder.iterdir()} if folder.is_dir() else set()


# ---------------------------------------------------------------------------
# Criterion 7: --out inside the repository exits 2 before writing.
# ---------------------------------------------------------------------------


def _refused(out: Path | str, inputs: dict[str, Path], watch: Path) -> None:
    # Only folders inside the checkout are watched (and cleaned): never its parent, which
    # other checkouts share.
    watched = {
        d for d in (REPO_ROOT, watch.parent, watch) if d == REPO_ROOT or REPO_ROOT in d.parents
    }
    before = {d: _entries(d) for d in watched}
    existed = watch.exists()
    try:
        result = run_discover(
            "--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", out
        )
    finally:
        created = watch.exists() and not existed
        new = {d: _entries(d) - names for d, names in before.items()}
        for folder, names in new.items():
            for name in names:
                path = folder / name
                if path.is_dir() and not path.is_symlink():
                    shutil.rmtree(path, ignore_errors=True)
                else:
                    path.unlink(missing_ok=True)
    assert result.returncode == EXIT_USAGE, (result.returncode, result.stdout, result.stderr)
    assert not created, f"{watch} was created"
    assert not any(new.values()), f"files were written inside the repository: {new}"
    assert "--out" in result.stdout + result.stderr


def test_task374_criterion_7_new_directory_inside_repo_exits_2(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    target = REPO_ROOT / "t374-discover-out"
    _refused(target, inputs, target)


def test_task374_criterion_7_repo_root_exits_2(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    _refused(REPO_ROOT, inputs, REPO_ROOT)


def test_task374_criterion_7_existing_repo_folder_exits_2_and_is_left_alone(
    tmp_path: Path,
) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    target = REPO_ROOT / "tests" / "fixtures" / "task374"
    before = _entries(target)
    _refused(target, inputs, target)
    assert _entries(target) == before


def test_task374_criterion_7_relative_dot_exits_2(tmp_path: Path) -> None:
    """``--out .`` from the repository root (the CLI's working directory) is the repo."""
    inputs = write_inputs(tmp_path / "in", _small_docs())
    _refused(".", inputs, REPO_ROOT)


def test_task374_criterion_7_dotdot_back_into_repo_exits_2(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    sneaky = REPO_ROOT / "tests" / ".." / "t374-dotdot"
    _refused(sneaky, inputs, REPO_ROOT / "t374-dotdot")


def test_task374_criterion_7_symlink_outside_pointing_inside_exits_2(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    link = tmp_path / "looks-outside"
    target = REPO_ROOT / "t374-via-symlink"
    os.symlink(target, link)
    _refused(link, inputs, target)


def test_task374_criterion_7_outside_repo_writes_the_three_files(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    out = tmp_path / "out"
    _ok(run_discover("--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", out))
    assert OUTPUTS <= _entries(out)


def test_task374_criterion_7_name_that_merely_starts_with_repo_path_is_outside(
    tmp_path: Path,
) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    out = Path(str(REPO_ROOT) + "-t374-sibling")
    try:
        _ok(
            run_discover(
                "--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", out
            )
        )
        assert OUTPUTS <= _entries(out)
    finally:
        shutil.rmtree(out, ignore_errors=True)


# ---------------------------------------------------------------------------
# Threshold flag and summary.
# ---------------------------------------------------------------------------


def _summary(out: Path) -> dict[str, Any]:
    data = json.loads((out / "summary.json").read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def test_task374_spec_summary_counts_routes_and_threshold(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _docs())
    out = tmp_path / "out"
    _ok(run_discover("--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", out))
    summary = _summary(out)
    assert float(summary["threshold"]) == 0.5
    assert isinstance(summary["routes"], dict)
    assert {k for k, v in summary["routes"].items() if v} == {"documents"}
    assert summary["routes"]["documents"]
    assert int(summary["above_threshold"]) + int(summary["below_threshold"]) == 64


def test_task374_spec_threshold_flag_changes_promote_sql_and_summary(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _docs())
    default, strict = tmp_path / "default", tmp_path / "strict"
    _ok(
        run_discover(
            "--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", default
        )
    )
    _ok(
        run_discover(
            "--documents",
            inputs["documents"],
            "--cafes",
            inputs["cafes"],
            "--out",
            strict,
            "--threshold",
            "0.9",
        )
    )
    assert float(_summary(strict)["threshold"]) == 0.9
    assert int(_summary(strict)["above_threshold"]) <= int(_summary(default)["above_threshold"])
    assert (strict / "promote.sql").read_text("utf-8") != (default / "promote.sql").read_text(
        "utf-8"
    )
    assert "0.9" in (strict / "promote.sql").read_text("utf-8")


@pytest.mark.parametrize("value", ["1.5", "-0.1", "abc", "", "nan"])
def test_task374_spec_bad_threshold_is_a_usage_error(tmp_path: Path, value: str) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    out = tmp_path / "out"
    result = run_discover(
        "--documents",
        inputs["documents"],
        "--cafes",
        inputs["cafes"],
        "--out",
        out,
        "--threshold",
        value,
    )
    assert result.returncode == EXIT_USAGE, (result.stdout, result.stderr)
    assert not (out / "candidates.sql").exists()


def test_task374_spec_missing_documents_file_fails_without_writing(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _small_docs())
    out = tmp_path / "out"
    result = run_discover(
        "--documents", tmp_path / "nope.json", "--cafes", inputs["cafes"], "--out", out
    )
    assert result.returncode != 0
    assert not (out / "candidates.sql").exists()


def test_task374_spec_observations_route_is_counted(tmp_path: Path) -> None:
    observations = [
        {
            "platform": "tiktok",
            "handle": "@NewCafeFan",
            "display_name": "New Cafe Fan",
            "url": f"https://www.tiktok.com/@newcafefan/video/{i}",
            "text": "café grumpy in greenpoint, nyc",
            "posted_at": iso_days_ago(5 + i),
            "source": "monid_search",
        }
        for i in range(3)
    ]
    inputs = write_inputs(tmp_path / "in", _small_docs(), observations=observations)
    out = tmp_path / "out"
    _ok(
        run_discover(
            "--documents",
            inputs["documents"],
            "--observations",
            inputs["observations"],
            "--cafes",
            inputs["cafes"],
            "--out",
            out,
        )
    )
    summary = _summary(out)
    assert {k for k, v in summary["routes"].items() if v} == {"documents", "monid_search"}
    assert int(summary["above_threshold"]) + int(summary["below_threshold"]) == 2
    sql = (out / "candidates.sql").read_text("utf-8")
    assert "newcafefan" in sql and "NewCafeFan" not in sql.replace("New Cafe Fan", "")


# ---------------------------------------------------------------------------
# The rendered SQL, read as text.
# ---------------------------------------------------------------------------


def _strip(sql: str) -> str:
    sql = re.sub(r"--[^\n]*", " ", sql)
    sql = re.sub(r"'(?:[^']|'')*'", "''", sql)  # literals may say anything
    return re.sub(r"\s+", " ", sql).lower()


def test_task374_spec_rendered_sql_never_deletes_and_never_updates_a_creator(
    tmp_path: Path,
) -> None:
    inputs = write_inputs(tmp_path / "in", _docs())
    out = tmp_path / "out"
    _ok(run_discover("--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", out))
    candidates = _strip((out / "candidates.sql").read_text("utf-8"))
    promote = _strip((out / "promote.sql").read_text("utf-8"))
    for sql in (candidates, promote):
        assert not re.search(r"\b(delete|truncate|drop|alter|grant|revoke)\b", sql)
        assert not re.search(r"\bupdate (only )?(public\.)?content_creators\b", sql)
    assert "content_creators" not in candidates
    assert re.search(r"on conflict \(platform, ?handle\) do update", candidates)
    assert re.search(r"\binsert into (public\.)?content_creators\b", promote)
    assert "link_creator_documents()" in promote
    # Criterion 8: promotion also needs naming > 0, so promote.sql reads that part.
    raw = (out / "promote.sql").read_text("utf-8")
    assert "naming" in raw, "promote.sql must require score_parts naming > 0"


def test_task374_criterion_4_same_inputs_render_the_same_sql(tmp_path: Path) -> None:
    inputs = write_inputs(tmp_path / "in", _docs())
    first, second = tmp_path / "a", tmp_path / "b"
    for out in (first, second):
        _ok(
            run_discover(
                "--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", out
            )
        )
    for name in ("candidates.sql", "promote.sql"):
        assert (first / name).read_bytes() == (second / name).read_bytes(), name


def test_task374_spec_evidence_urls_at_most_five(tmp_path: Path) -> None:
    """Creator 49's live author has 7 documents; evidence_urls keeps at most 5 of them."""
    docs = [export_row(d) for d in DOCUMENTS if d["account_handle"] == "stampedbyhaby"]
    assert len(docs) == 7
    inputs = write_inputs(tmp_path / "in", docs)
    out = tmp_path / "out"
    _ok(run_discover("--documents", inputs["documents"], "--cafes", inputs["cafes"], "--out", out))
    sql = (out / "candidates.sql").read_text("utf-8")
    urls = {d["url"] for d in docs}
    assert 1 <= sum(u in sql for u in urls) <= 5


# ---------------------------------------------------------------------------
# Out of scope: no network, no step.
# ---------------------------------------------------------------------------

NETWORK_IMPORTS = re.compile(
    r"^\s*(?:import|from)\s+(requests|httpx|urllib\.request|urllib3|http\.client|socket|"
    r"supabase|postgrest|psycopg|pipeline\.harvest\.monid|pipeline\.db)\b",
    re.MULTILINE,
)


def test_task374_spec_package_makes_no_network_call() -> None:
    """Task 375 adds the one exception: ``monid_route.py`` reuses the harvest's Monid client
    (and still brings no HTTP code of its own). Task 376 adds the second: ``youtube.py`` has a
    ``urllib`` default for its injected ``http_get``; every other module stays banned."""
    files = sorted(PACKAGE.glob("*.py"))
    names = {p.name for p in files}
    assert {"candidates.py", "score.py", "documents_route.py", "sql.py", "discover.py"} <= names
    for path in files:
        found = NETWORK_IMPORTS.findall(path.read_text(encoding="utf-8"))
        if path.name == "monid_route.py":
            found = [name for name in found if name != "pipeline.harvest.monid"]
        if path.name == "youtube.py":
            found = [name for name in found if name != "urllib.request"]
        assert not found, f"{path.name} imports {found}"


def test_task374_spec_no_pipeline_step_added() -> None:
    result = subprocess.run(
        [sys.executable, "-m", "pipeline", "list"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    steps = set(result.stdout.split())
    assert steps == {
        "creators_link",
        "dohmh_land",  # task 470
        "healthcheck",
        "osm_refresh",
        "overture_refresh",
        "places_build",
        "places_publish",  # task 473
        "profiles_refresh",
    }, steps


def test_task374_spec_not_in_the_scheduled_workflow() -> None:
    workflow = (REPO_ROOT / ".github" / "workflows" / "pipeline.yml").read_text("utf-8")
    assert "creators.discover" not in workflow
    assert "creator_candidates" not in workflow


def test_task374_spec_codebase_md_documents_the_table_and_cli() -> None:
    text = (REPO_ROOT / "factory" / "CODEBASE.md").read_text("utf-8")
    assert "creator_candidates" in text
    assert "pipeline.creators.discover" in text
