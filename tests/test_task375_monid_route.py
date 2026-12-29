"""Task 375, criteria 1 to 6: ``python -m pipeline.creators.monid_route`` (fake client, no
network). Interface as pinned in ``tests/monid_route_support.py``.

Beyond the spec's words, pinned here: a video with a missing or unreadable ``postedAt`` is
kept, undated and last; stored files that are not a usable search run are skipped;
``--max-videos`` below 1 is a usage error; a handle given twice (any case, with or without
'@') is searched once; ``observations`` needs no key.
"""

from __future__ import annotations

import json
import shutil
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import pytest

from tests.creators_support import REPO_ROOT, mod, write_inputs
from tests.monid_route_support import (
    EXIT_LIMIT,
    EXIT_USAGE,
    RUNS_DIR,
    SEARCH,
    cafe_rows,
    files,
    picks,
    route,
    run_route,
    search_reply,
    searches,
    store_run,
    video,
)
from tests.monid_support import (
    API_KEY,
    FakeMonid,
    monid,
    run_harvest,
    run_prepare,
    search_videos,
    summary_line,
)
from tests.task78_support import block_network


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


# Not newest first; two authors that only look like paipaimill.
PAI = [
    video("7000000000000000002", "paipaimill", posted_at="2026-11-02T10:00:00.000Z"),
    video("7000000000000000009", "paipaimill2", posted_at="2026-12-20T10:00:00.000Z"),
    video("7000000000000000004", "PaiPaiMill", posted_at="2026-12-04T10:00:00.000Z"),
    video("7000000000000000001", "paipaimill", posted_at="2025-12-31T10:00:00.000Z"),
    video("7000000000000000008", "paipai.mill", posted_at="2026-12-21T10:00:00.000Z"),
    video("7000000000000000003", "paipaimill", posted_at="2026-12-03T10:00:00.000Z"),
]
PAI_NEWEST = [f"700000000000000000{n}" for n in (4, 3, 2, 1)]
OTHER = [video("7100000000000000001", "nycbestcafes")]


def _fake() -> FakeMonid:
    return FakeMonid(searches({"paipaimill": PAI, "nycbestcafes": OTHER, "nobody": PAI}))


def _handle(fake: FakeMonid, out: Path, *args: str) -> tuple[int, str, str]:
    return run_route(fake, "handle", *args, "--out", out)


# --- criterion 1: observations_from_runs ------------------------------------------------


def _two_runs(runs: Path) -> list[dict[str, Any]]:
    """The recorded search split into two runs that share one video."""
    recorded = search_videos()
    recorded[0]["author"]["handle"] = "NataWho_"
    store_run(runs, "a", "laptop cafe williamsburg", recorded[:6])
    store_run(runs, "b", "wfh cafe brooklyn", recorded[5:])
    return recorded


@pytest.mark.parametrize("given", ["out", "runs"])
def test_criterion_1_shared_video_gives_one_observation_and_handles_are_lowercase(
    tmp_path: Path, given: str
) -> None:
    recorded = _two_runs(tmp_path / RUNS_DIR)
    folder = tmp_path if given == "out" else tmp_path / RUNS_DIR
    seen = route().observations_from_runs(folder, ["Altbau Bakery"])
    assert sorted(o.url for o in seen) == sorted(v["url"] for v in recorded)
    by_url = {o.url: o for o in seen}
    for item in recorded:
        o = by_url[item["url"]]
        assert o.platform == "tiktok"
        assert o.handle == item["author"]["handle"].lower()
        assert o.text == item["text"]
        assert o.posted_at == datetime.fromisoformat(item["postedAt"])
        assert o.source == "monid_search"
        assert o.names_cafe is ("Altbau Bakery" in item["text"])


def test_criterion_1_same_id_under_two_urls_counts_once(tmp_path: Path) -> None:
    again = {**PAI[0], "url": PAI[0]["url"] + "?is_from_webapp=1"}
    store_run(tmp_path, "a", "q one", [PAI[0]])
    store_run(tmp_path, "b", "q two", [again, again])
    assert len(route().observations_from_runs(tmp_path, [])) == 1


def test_criterion_1_only_search_runs_are_read_and_bad_files_are_skipped(tmp_path: Path) -> None:
    store_run(tmp_path, "a", "q one", [PAI[0]])
    store_run(tmp_path, "b", "q", [PAI[1]], endpoint="/free/tiktok/video")
    nothing = {"endpoint": SEARCH, "body": {"query": "q"}, "run": None}
    (tmp_path / "c.json").write_text(json.dumps(nothing), encoding="utf-8")
    failed = {**nothing, "error": "Monid failed"}
    (tmp_path / "d.json").write_text(json.dumps(failed), encoding="utf-8")
    (tmp_path / "e.json").write_text("{half", encoding="utf-8")
    (tmp_path / "f.json").write_text("[1]", encoding="utf-8")
    (tmp_path / ".g.json.part").write_text("{", encoding="utf-8")
    seen = route().observations_from_runs(tmp_path, [])
    assert [o.url for o in seen] == [PAI[0]["url"]]


def test_criterion_1_odd_items_do_not_lose_the_run(tmp_path: Path) -> None:
    no_author = {**video("1", "x"), "author": None}
    blank_author = video("2", "  ")
    undated = [video(str(n), "ok", posted_at=v) for n, v in ((3, None), (4, ""), (5, "soon"))]
    no_text = {**video("6", "ok"), "text": None}
    store_run(tmp_path, "a", "q", [no_author, blank_author, *undated, no_text, "junk", PAI[0]])
    seen = route().observations_from_runs(tmp_path, ["None"])
    kept = {o.url.rsplit("/", 1)[1]: o for o in seen if o.handle}
    assert set(kept) == {"3", "4", "5", "6", PAI[0]["id"]}
    assert [kept[n].posted_at for n in ("3", "4", "5")] == [None] * 3
    assert (kept["6"].text, kept["6"].names_cafe) == ("", False)
    assert all(isinstance(o.handle, str) for o in seen)


# --- criterion 2: the picks file --------------------------------------------------------


def test_criterion_2_picks_hold_the_newest_own_videos_and_the_counts(tmp_path: Path) -> None:
    out, fake = tmp_path / "h", _fake()
    code, stdout, stderr = _handle(fake, out, "--handle", "paipaimill", "--max-videos", "3")
    assert code == 0, (stdout, stderr)
    data = picks(out, "paipaimill")
    assert data["ids"] == PAI_NEWEST[:3]
    assert data["counts"] == {"results": 6, "own_videos": 4}
    assert fake.endpoints() == [SEARCH]
    assert fake.calls[0]["body"]["query"] == "paipaimill"
    summary = summary_line(stdout)
    assert (summary["requests"], summary["stopped_on_limit"]) == (1, False)
    assert API_KEY not in stdout + stderr


def test_criterion_2_default_is_five_videos_and_undated_come_last(tmp_path: Path) -> None:
    odd = [
        video("1", "a.b", posted_at=None),
        video("2", "a.b", posted_at="soon"),
        *(video(str(n), "a.b", posted_at=f"2026-0{n}-01T00:00:00.000Z") for n in (3, 5, 4)),
    ]
    out = tmp_path / "h"
    assert _handle(FakeMonid(searches({"a.b": odd})), out, "--handle", "a.b")[0] == 0
    ids = picks(out, "a.b")["ids"]
    assert ids[:3] == ["5", "4", "3"]
    assert sorted(ids[3:]) == ["1", "2"]
    many = [video(str(n), "a.b", posted_at=f"2026-0{n}-01T00:00:00.000Z") for n in range(1, 8)]
    out = tmp_path / "many"
    assert _handle(FakeMonid(searches({"a.b": many})), out, "--handle", "a.b")[0] == 0
    assert picks(out, "a.b")["ids"] == ["7", "6", "5", "4", "3"]


def test_criterion_2_no_own_videos_writes_an_empty_picks_file(tmp_path: Path) -> None:
    out = tmp_path / "h"
    code, _, _ = _handle(_fake(), out, "--handle", "nobody")
    assert code == 0
    assert picks(out, "nobody")["ids"] == []
    assert picks(out, "nobody")["counts"] == {"results": 6, "own_videos": 0}


def test_criterion_2_at_sign_and_case_are_the_same_handle(tmp_path: Path) -> None:
    out, fake = tmp_path / "h", _fake()
    code, _, stderr = _handle(
        fake, out, "--handle", "@PaiPaiMill", "--handle", "paipaimill", "--max-videos", "3"
    )
    assert code == 0, stderr
    assert len(fake.calls) == 1
    assert fake.calls[0]["body"]["query"].lower() == "paipaimill"
    (path,) = out.glob("picks-*.json")
    assert path.name.lower() == "picks-paipaimill.json"
    assert json.loads(path.read_text(encoding="utf-8"))["ids"] == PAI_NEWEST[:3]


@pytest.mark.parametrize("value", ["0", "-1", "x", "1.5", ""])
def test_criterion_2_bad_max_videos_is_a_usage_error(tmp_path: Path, value: str) -> None:
    fake = _fake()
    code, _, _ = _handle(fake, tmp_path / "h", "--handle", "paipaimill", f"--max-videos={value}")
    assert (code, fake.calls) == (EXIT_USAGE, [])


def test_criterion_2_picks_feed_pick_mode_without_a_video_call(tmp_path: Path) -> None:
    out = tmp_path / "h"
    assert _handle(_fake(), out, "--handle", "paipaimill", "--max-videos", "2")[0] == 0
    fake = FakeMonid()
    args = [a for vid in picks(out, "paipaimill")["ids"] for a in ("--pick", vid)]
    code, stdout, _ = run_harvest(out, fake, *args)
    assert code == 0, stdout
    assert set(fake.endpoints()) == {"/free/tiktok/transcript", "/free/tiktok/comments"}
    code, prepared = run_prepare(tmp_path / "p", raw=out)  # the picks file is not a bundle
    assert code == 0
    assert json.loads((prepared / "stats.json").read_text("utf-8"))["documents"] == 2


# --- criterion 3: a rerun makes no call -------------------------------------------------


def test_criterion_3_second_run_makes_no_call_and_changes_nothing(tmp_path: Path) -> None:
    out = tmp_path / "h"
    args = ("--handle", "paipaimill", "--handle", "nycbestcafes")
    assert _handle(_fake(), out, *args)[0] == 0
    before, again = files(out), _fake()
    code, stdout, _ = _handle(again, out, *args)
    assert (code, again.calls) == (0, [])
    assert summary_line(stdout)["requests"] == 0
    assert files(out) == before
    assert _handle(again, out, "--handle", "paipaimill", "--max-videos", "1")[0] == 0
    assert again.calls == []
    assert picks(out, "paipaimill")["ids"] == PAI_NEWEST[:1]


# --- criterion 4: the limit -------------------------------------------------------------


@pytest.mark.parametrize("how", ["http_429", "blocked"])
def test_criterion_4_limit_on_the_second_handle_keeps_the_first_and_resumes(
    tmp_path: Path, how: str
) -> None:
    answers = searches({"paipaimill": PAI, "nycbestcafes": OTHER})

    def limited(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if n == 0:
            return answers(endpoint, body, n)
        if how == "http_429":
            return 429, {"error": "FREE_LOOKUPS_USED"}
        return 200, {**search_reply("q", []), "status": "BLOCKED"}

    out, fake = tmp_path / "h", FakeMonid(limited)
    args = ("--handle", "paipaimill", "--handle", "nycbestcafes")
    code, stdout, _ = _handle(fake, out, *args)
    assert code == EXIT_LIMIT
    assert len(fake.calls) == 2
    assert summary_line(stdout)["stopped_on_limit"] is True
    first = picks(out, "paipaimill")
    assert first["ids"] == PAI_NEWEST
    assert [p.name for p in out.glob("picks-*")] == ["picks-paipaimill.json"]
    resumed = _fake()
    assert _handle(resumed, out, *args)[0] == 0
    assert [c["body"]["query"] for c in resumed.calls] == ["nycbestcafes"]
    assert picks(out, "paipaimill") == first
    assert picks(out, "nycbestcafes")["ids"] == ["7100000000000000001"]


@pytest.mark.parametrize("how", ["network", "http_400"])
def test_criterion_4_another_failure_exits_1_and_leaves_nothing_half_written(
    tmp_path: Path, how: str
) -> None:
    answers = searches({"paipaimill": PAI})

    def broken(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if n == 0:
            return answers(endpoint, body, n)
        if how == "network":
            raise monid().MonidNetworkError("Monid request failed: network error")
        return 400, {"error": "bad request"}

    out = tmp_path / "h"
    args = ("--handle", "paipaimill", "--handle", "nycbestcafes")
    code, stdout, _ = _handle(FakeMonid(broken), out, *args)
    assert code == 1
    assert summary_line(stdout)["stopped_on_limit"] is False
    assert [p.name for p in out.glob("*picks*")] == ["picks-paipaimill.json"]
    assert len(files(out)) == 2, "one stored run and one picks file"
    resumed = _fake()
    assert _handle(resumed, out, *args)[0] == 0
    assert len(resumed.calls) == 1


# --- criterion 5: usage errors before any call ------------------------------------------


def _refused_in_repo(target: Path, given: Path, *args: str | Path) -> None:
    assert not target.exists()
    fake = _fake()
    try:
        code, stdout, stderr = run_route(fake, *args, "--out", given)
        created = target.exists()
    finally:
        if target.is_dir():
            shutil.rmtree(target)
        target.unlink(missing_ok=True)
    assert (code, fake.calls, created) == (EXIT_USAGE, [], False), (stdout, stderr)
    assert "--out" in stdout + stderr


def test_criterion_5_out_inside_the_checkout_exits_2(tmp_path: Path) -> None:
    target = REPO_ROOT / "t375-out"
    link = tmp_path / "looks-outside"
    link.symlink_to(REPO_ROOT, target_is_directory=True)
    for given in (target, REPO_ROOT / "tests" / ".." / "t375-out", link / "t375-out"):
        _refused_in_repo(target, given, "handle", "--handle", "paipaimill")


def test_criterion_5_observations_out_inside_the_checkout_exits_2(tmp_path: Path) -> None:
    store_run(tmp_path / RUNS_DIR, "a", "q", PAI)
    cafes = write_inputs(tmp_path / "in", [])["cafes"]
    target = REPO_ROOT / "t375-observations.jsonl"
    _refused_in_repo(target, target, "observations", "--runs", tmp_path, "--cafes", cafes)


@pytest.mark.parametrize(
    "bad",
    [
        "",
        "   ",
        "@",
        "pai pai",
        "pai/mill",
        "../paipaimill",
        "pai-mill",
        "pai@mill",
        "paipaimill\n",
        "pai\u200bmill",
        "paipaim\u00edll",
        "\uff50aipaimill",  # fullwidth p
        "\u212aafe",  # Kelvin sign: case-folds to k
        "paipaimill☕",
        "https://www.tiktok.com/@paipaimill",
    ],
)
def test_criterion_5_bad_handle_exits_2_before_any_call(tmp_path: Path, bad: str) -> None:
    """One bad handle refuses the whole command, the good one before it included."""
    out, fake = tmp_path / "h", _fake()
    code, _, _ = _handle(fake, out, "--handle", "paipaimill", f"--handle={bad}")
    assert (code, fake.calls, files(tmp_path)) == (EXIT_USAGE, [], {})


def test_criterion_5_no_handle_or_no_key_exits_2(tmp_path: Path) -> None:
    fake, out = _fake(), tmp_path / "h"
    assert _handle(fake, out)[0] == EXIT_USAGE
    for env in ({}, {"MONID_API_KEY": "  "}):
        code, _, _ = run_route(fake, "handle", "--handle", "paipaimill", "--out", out, env=env)
        assert code == EXIT_USAGE
    assert (fake.calls, files(tmp_path)) == ([], {})


# --- criterion 6: the observations file -------------------------------------------------


def test_criterion_6_observations_round_trip_through_discover(tmp_path: Path) -> None:
    runs = tmp_path / RUNS_DIR
    recorded = _two_runs(runs)
    odd = [
        video("9001", "odd.one", 'line one\nline two\u2028three \u0085 "quoted" ☕ in nyc'),
        video("9002", "odd.one", "Sipsteria in Brooklyn", posted_at=None),
        video("9003", "odd.one", "Starbucks and toast in nyc"),  # a chain and a plain word
    ]
    store_run(runs, "c", "odd ones", odd)
    names = [*cafe_rows(), "Altbau Bakery"]
    inputs = write_inputs(tmp_path / "in", [], cafes=names)
    lines, fake = tmp_path / "observations.jsonl", FakeMonid()
    argv = ("observations", "--runs", tmp_path, "--cafes", inputs["cafes"], "--out", lines)
    code, stdout, stderr = run_route(fake, *argv, env={})  # reads files only: no key
    assert (code, fake.calls) == (0, []), (stdout, stderr)
    first = lines.read_bytes()

    out = tmp_path / "out"
    discover = mod("discover")
    args = ["--documents", inputs["documents"], "--observations", lines]
    args += ["--cafes", inputs["cafes"], "--out", out]
    assert discover.main([str(a) for a in args]) == 0
    summary = json.loads((out / "summary.json").read_text(encoding="utf-8"))
    total, handles = len(recorded) + 3, {v["author"]["handle"].lower() for v in recorded}
    assert summary["routes"]["monid_search"] == {
        "observations": total,
        "candidates": len(handles) + 1,
    }
    # Scored from the file or straight from the runs, the candidates are the same.
    direct = mod("candidates").aggregate(route().observations_from_runs(runs, names))
    today = datetime.now(UTC).date()
    assert (out / "candidates.sql").read_text(encoding="utf-8") == mod("sql").render_candidates_sql(
        direct, today
    )
    parts = {c.handle: mod("score").score(c, today).parts for c in direct}
    assert parts["odd.one"]["naming"] == pytest.approx(1 / 3)
    assert parts["odd.one"]["nyc_focus"] == 1

    assert run_route(fake, *argv, env={})[0] == 0
    assert lines.read_bytes() == first


@pytest.mark.parametrize("missing", ["runs", "cafes"])
def test_criterion_6_missing_input_fails_and_writes_nothing(tmp_path: Path, missing: str) -> None:
    paths = {"runs": tmp_path / "runs", "cafes": write_inputs(tmp_path / "in", [])["cafes"]}
    store_run(paths["runs"], "a", "q", PAI)
    paths[missing] = tmp_path / "nope"
    lines = tmp_path / "observations.jsonl"
    code, _, _ = run_route(
        FakeMonid(),
        "observations",
        "--runs",
        paths["runs"],
        "--cafes",
        paths["cafes"],
        "--out",
        lines,
    )
    assert code in (1, 2)
    assert not lines.exists()


def test_spec_codebase_md_documents_the_route() -> None:
    text = (REPO_ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    assert "pipeline.creators.monid_route" in text
