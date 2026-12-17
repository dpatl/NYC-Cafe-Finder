"""Task 183, criterion 3: ``python -m pipeline.harvest.monid`` refuses an ``--out`` inside
the git repository (the checkout holding ``pipeline/``), so raw Monid runs can never be
committed by accident.

Pinned: the path is judged after resolving it (relative to the working directory, ``..``
and symlinks followed); a path inside the repository, the repository root included, makes
``main`` exit non-zero before any request and write nothing (no directory created, no
run store, no bundle). A path outside it, even one whose name merely starts with the
repository's path, still works. The test checkout may be a ``git worktree`` (``.git`` is a
file, not a directory); that is still a repository.
"""

from __future__ import annotations

import os
import shutil
from pathlib import Path

import pytest

from tests.monid_support import SEARCH_QUERY, FakeMonid, run_harvest
from tests.task78_support import block_network

REPO_ROOT = Path(__file__).resolve().parents[1]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _entries(folder: Path) -> set[str]:
    return {p.name for p in folder.iterdir()} if folder.is_dir() else set()


def _refused(out: Path | str, created: Path) -> None:
    """Run the harvest with ``out``; ``created`` is where an unguarded run would write.
    Whatever a failing (unguarded) run writes is removed again, so the checkout stays
    clean either way."""
    watched = {REPO_ROOT, created.parent, created}
    before = {d: _entries(d) for d in watched}
    existed = created.exists()
    fake = FakeMonid()
    try:
        code, stdout, stderr = run_harvest(Path(out), fake, "--query", SEARCH_QUERY)
    finally:
        new = {d: _entries(d) - names for d, names in before.items()}
        for folder, names in new.items():
            for name in names:
                path = folder / name
                if path.is_dir() and not path.is_symlink():
                    shutil.rmtree(path, ignore_errors=True)
                else:
                    path.unlink(missing_ok=True)
    assert code != 0, stdout
    assert fake.calls == [], "a request was made before the --out check"
    assert existed or not new.get(created.parent), f"{created} was created"
    assert not any(new.values()), f"files were written inside the repository: {new}"
    assert "--out" in stdout + stderr


def test_criterion_3_new_directory_inside_repo_is_refused() -> None:
    target = REPO_ROOT / "t183-harvest-out"
    _refused(target, target)


def test_criterion_3_repo_root_itself_is_refused() -> None:
    _refused(REPO_ROOT, REPO_ROOT)


def test_criterion_3_nested_existing_directory_inside_repo_is_refused() -> None:
    parent = REPO_ROOT / "tests" / "fixtures" / "monid"
    before = {p.name for p in parent.iterdir()}
    target = parent / "t183-nested"
    _refused(target, target)
    assert {p.name for p in parent.iterdir()} == before


def test_criterion_3_existing_repo_directory_is_refused_and_left_alone() -> None:
    target = REPO_ROOT / "tests" / "fixtures" / "monid"
    before = {p.name: p.read_bytes() for p in target.rglob("*") if p.is_file()}
    _refused(target, target)
    assert {p.name: p.read_bytes() for p in target.rglob("*") if p.is_file()} == before


def test_criterion_3_dot_dot_path_resolving_inside_repo_is_refused(tmp_path: Path) -> None:
    target = REPO_ROOT / "pipeline" / ".." / "t183-dotdot"
    _refused(target, REPO_ROOT / "t183-dotdot")


def test_criterion_3_relative_path_inside_repo_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.chdir(REPO_ROOT)
    _refused("t183-relative", REPO_ROOT / "t183-relative")


def test_criterion_3_symlink_into_repo_is_refused(tmp_path: Path) -> None:
    link = tmp_path / "looks-outside"
    link.symlink_to(REPO_ROOT, target_is_directory=True)
    _refused(link / "t183-symlinked", REPO_ROOT / "t183-symlinked")


def test_criterion_3_outside_repo_still_works(tmp_path: Path) -> None:
    code, stdout, _ = run_harvest(tmp_path / "h", FakeMonid(), "--query", SEARCH_QUERY)
    assert code == 0, stdout
    assert (tmp_path / "h").is_dir()


def test_criterion_3_sibling_with_repo_path_as_name_prefix_still_works() -> None:
    """``<repo>-t183-sibling`` shares the repository path as a string prefix only."""
    sibling = Path(str(REPO_ROOT) + "-t183-sibling")
    if not os.access(REPO_ROOT.parent, os.W_OK) or sibling.exists():
        pytest.skip("cannot create a sibling of the checkout here")
    try:
        code, stdout, _ = run_harvest(sibling, FakeMonid(), "--video", "7708862408814497038")
        assert code == 0, stdout
        assert any(sibling.glob("*.json"))
    finally:
        shutil.rmtree(sibling, ignore_errors=True)
