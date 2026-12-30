"""Scan cases of ``pipeline.lineage.table_calls`` beyond the task 472 acceptance tests."""

from __future__ import annotations

from pathlib import Path

import pytest

from pipeline.lineage import table_calls


def _module(tmp_path: Path, source: str) -> Path:
    path = tmp_path / "fixture_step.py"
    path.write_text(source, encoding="utf-8")
    return path


def test_only_the_imported_helpers_are_followed(tmp_path: Path) -> None:
    # The same module also holds the heal passes, which read the live tables.
    path = _module(
        tmp_path,
        "from pipeline.steps._places_refresh import fetch_all\n"
        'T = "landed"\n'
        "def run(client):\n"
        "    return fetch_all(client, T, 'id')\n",
    )
    assert table_calls(path) == ({"landed"}, set())


def test_name_passed_through_a_local_helper(tmp_path: Path) -> None:
    path = _module(
        tmp_path,
        "def _clear(client, table):\n"
        "    client.table(table).delete().execute()\n"
        "def run(client):\n"
        "    _clear(client, table='shadow')\n",
    )
    assert table_calls(path) == (set(), {"shadow"})


@pytest.mark.parametrize(
    "body",
    [
        "    for t in ('a', 'b'):\n        client.table(t).select('*')\n",
        "    query = client.table('a')\n",
    ],
    ids=["computed-name", "no-verb"],
)
def test_what_cannot_be_told_raises(tmp_path: Path, body: str) -> None:
    with pytest.raises(ValueError):
        table_calls(_module(tmp_path, "def run(client):\n" + body))
