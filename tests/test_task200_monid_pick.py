"""Task 200, criterion 1: ``python -m pipeline.harvest.monid --pick ID ...`` fetches the
transcript and comments for the chosen videos only (fake client, no network).

Raised by task 184: ``--query`` fetches transcript and comments for all 20 results of
every search, so the pilot picked videos by caption and drove ``_Store`` from a scratch
script. Pick mode is that flow as a CLI. Pinned for the implementer:

- ``--pick VALUE`` (repeatable) is a TikTok video id (ASCII digits, surrounding whitespace
  ignored) or a TikTok video url (``https://www.tiktok.com/@<handle>/video/<id>``, any
  query string or fragment ignored; ``tiktok.com``, ``www.tiktok.com`` and
  ``m.tiktok.com``), which counts as its id. Duplicates (the same id given twice, padded,
  or as a url) are fetched once.
- Rejected with ``EXIT_USAGE`` (2) before any request or write, naming nothing secret:
  an empty or whitespace-only value, anything that is not ASCII digits after stripping
  (letters, signs, decimals, commas, fullwidth or superscript digits, a zero-width
  character inside), a url on another host (including look-alike hosts), a url with no
  ``/video/<id>`` (a ``/photo/`` post, a ``vm.tiktok.com`` short link, a profile).
  One bad value rejects the whole command: nothing is fetched for the good ones either.
- ``--pick`` together with ``--query`` is a usage error (pick mode never searches).
  ``--pick`` with ``--video`` is not pinned.
- Pick mode never calls ``/free/tiktok/search``. Per distinct picked id it calls
  ``/free/tiktok/transcript`` once and ``/free/tiktok/comments`` once (limit 1..20), and
  for the caption reuses the video's item from a search run already stored under
  ``<out>/.monid-runs`` (the pilot needed no ``/video`` calls); only when no stored run
  holds the id does it make one ``/free/tiktok/video`` call. Nothing is called for an id
  that was not picked.
- A ``/video`` 404 (unknown, private or deleted id) skips that id: no transcript or
  comments call, no bundle, counted in ``not_found``; the other picks go on, exit 0.
  A transcript or comments 404 leaves ``null`` in the bundle, as before.
- Every answered call goes through the existing store: a second identical run, or a pick
  of an id an earlier ``--video``/``--query`` run already fetched, makes no request and
  leaves the bundles byte-identical. The summary line is the existing one (``requests``,
  ``reused``, ``bundles_written``, ``not_found``, ``stopped_on_limit``, ``skipped``).
- Limits (free tier 50/hour sliding, 200/day): a 429 (``FREE_LOOKUPS_USED`` or
  ``RATE_LIMITED``), a provider 429 or a ``BLOCKED`` run stops at once with
  ``EXIT_LIMIT`` and ``"stopped_on_limit": true``, with no further request and no
  sleeping it out; the same command resumes without repeating an answered call. A
  client-side 50-per-hour window is optional and not pinned; if added it must stop the
  same way (``EXIT_LIMIT``, summary ``stopped_on_limit``), never sleep for the window.
- Writes: bundles are written whole; a network error part-way exits 1, keeps finished
  bundles, leaves no partial file, and a re-run finishes the rest.
"""

from __future__ import annotations

import contextlib
import io
import json
from pathlib import Path
from typing import Any

import pytest

from tests.monid_support import (
    API_KEY,
    DOC34_URL,
    DOC34_VIDEO_ID,
    SEARCH_QUERY,
    TRANSCRIPT_VIDEO_ID,
    FakeMonid,
    Override,
    monid,
    no_sleep,
    read_rows,
    row_for,
    run_prepare,
    search_videos,
    summary_line,
    tree_text,
    video_by_id,
    video_id_of,
)
from tests.task78_support import block_network, requests_file

SEARCH = "/free/tiktok/search"
VIDEO = "/free/tiktok/video"
TRANSCRIPT = "/free/tiktok/transcript"
COMMENTS = "/free/tiktok/comments"
EXIT_USAGE = 2
EXIT_LIMIT = 3
SEARCH_IDS = [v["id"] for v in search_videos()]
A, B, C = SEARCH_IDS[0], SEARCH_IDS[1], SEARCH_IDS[2]
UNKNOWN = "7000000000000000001"  # well formed, answered 404 by the fake


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def run_harvest(out: Path, fake: FakeMonid, *args: str) -> tuple[int, str, str]:
    """``monid.main`` in process; an argparse usage error (``SystemExit``) is its code."""
    module = monid()
    stdout, stderr = io.StringIO(), io.StringIO()
    _, sleep = no_sleep()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(stderr):
        try:
            code = module.main(
                [*args, "--out", str(out)],
                env={"MONID_API_KEY": API_KEY},
                http_post=fake,
                sleep=sleep,
            )
        except SystemExit as exc:
            code = exc.code if isinstance(exc.code, int) else 1
    return int(code), stdout.getvalue(), stderr.getvalue()


def _picks(*values: str) -> list[str]:
    out: list[str] = []
    for value in values:
        out += ["--pick", value]
    return out


def _ids(fake: FakeMonid, endpoint: str) -> list[str]:
    return [video_id_of(c["body"]["video"]) for c in fake.calls if c["endpoint"] == endpoint]


def _usage(code: int, stderr: str) -> None:
    """A deliberate pick-mode rejection, not argparse refusing an unknown ``--pick``."""
    assert code == EXIT_USAGE, stderr
    assert "unrecognized arguments" not in stderr, "--pick is not an option yet"


def _bundle_files(out: Path) -> dict[str, dict[str, Any]]:
    found: dict[str, dict[str, Any]] = {}
    for path in sorted(out.glob("*.json")) if out.is_dir() else []:
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "monid" in data:
            found[str(data["monid"]["video_id"])] = data
    return found


def _snapshot(out: Path) -> dict[str, bytes]:
    return {p.name: p.read_bytes() for p in sorted(out.glob("*.json"))}


def _seed_search(out: Path, query: str = SEARCH_QUERY) -> FakeMonid:
    """Store one search run under ``<out>/.monid-runs`` the way the task 184 pilot did
    (the existing ``_Store``), without fetching any transcript or comments."""
    module = monid()
    fake = FakeMonid()
    out.mkdir(parents=True, exist_ok=True)
    _, sleep = no_sleep()
    store = module._Store(out, module.MonidClient(API_KEY, http_post=fake, sleep=sleep))
    store.call(module.SEARCH, {"query": query, "limit": module.MAX_LIMIT})
    assert fake.endpoints() == [SEARCH]
    return fake


def _not_found_for(*ids: str) -> Override:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if endpoint == VIDEO and video_id_of(body.get("video")) in ids:
            return 404, {"error": "not found"}
        return None

    return override


# --- criterion 1: exactly the picked ids, never a search ---------------------------------


def test_criterion_1_pick_fetches_transcript_and_comments_for_exactly_the_given_ids(
    tmp_path: Path,
) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, stdout, stderr = run_harvest(out, fake, *_picks(A, B))
    assert code == 0, (stdout, stderr)
    assert SEARCH not in fake.endpoints(), "pick mode must never search"
    assert sorted(_ids(fake, TRANSCRIPT)) == sorted([A, B])
    assert sorted(_ids(fake, COMMENTS)) == sorted([A, B])
    assert sorted(_ids(fake, VIDEO)) == sorted([A, B]), "one /video lookup per uncached pick"
    assert set(fake.endpoints()) <= {VIDEO, TRANSCRIPT, COMMENTS}
    for call in fake.calls:
        if call["endpoint"] == COMMENTS:
            assert 1 <= int(call["body"]["limit"]) <= 20
    assert sorted(_bundle_files(out)) == sorted([A, B])
    summary = summary_line(stdout)
    assert summary["bundles_written"] == 2
    assert summary["requests"] == len(fake.calls) == 6
    assert summary["stopped_on_limit"] is False


def test_criterion_1_pick_reuses_a_stored_search_item_and_makes_no_video_call(
    tmp_path: Path,
) -> None:
    out = tmp_path / "h"
    _seed_search(out)
    fake = FakeMonid()
    code, stdout, _ = run_harvest(out, fake, *_picks(A, TRANSCRIPT_VIDEO_ID))
    assert code == 0, stdout
    assert SEARCH not in fake.endpoints(), "the stored search is read, not run again"
    assert VIDEO not in fake.endpoints(), "the caption comes from the stored search item"
    assert sorted(_ids(fake, TRANSCRIPT)) == sorted([A, TRANSCRIPT_VIDEO_ID])
    assert sorted(_ids(fake, COMMENTS)) == sorted([A, TRANSCRIPT_VIDEO_ID])
    bundles = _bundle_files(out)
    assert sorted(bundles) == sorted([A, TRANSCRIPT_VIDEO_ID])
    for vid, data in bundles.items():
        run = data["monid"]["video"]
        items = run["output"]["videos"] if "videos" in run["output"] else [run["output"]]
        assert vid in [str(i.get("id")) for i in items]


def test_criterion_1_pick_of_an_id_outside_the_stored_search_makes_one_video_call(
    tmp_path: Path,
) -> None:
    out = tmp_path / "h"
    _seed_search(out)
    fake = FakeMonid()
    assert DOC34_VIDEO_ID not in SEARCH_IDS
    code, _, _ = run_harvest(out, fake, *_picks(A, DOC34_VIDEO_ID))
    assert code == 0
    assert _ids(fake, VIDEO) == [DOC34_VIDEO_ID]
    assert sorted(_ids(fake, TRANSCRIPT)) == sorted([A, DOC34_VIDEO_ID])


def test_criterion_1_pick_output_feeds_prepare(tmp_path: Path) -> None:
    out = tmp_path / "h"
    _seed_search(out)
    code, _, _ = run_harvest(out, FakeMonid(), *_picks(TRANSCRIPT_VIDEO_ID, DOC34_VIDEO_ID))
    assert code == 0
    code, prepared = run_prepare(tmp_path / "p", raw=out)
    assert code == 0
    stats = json.loads((prepared / "stats.json").read_text(encoding="utf-8"))
    assert stats["documents"] == 2
    pages = [json.loads(p.read_text(encoding="utf-8")) for p in sorted(out.glob("*.json"))]
    result = read_rows(tmp_path / "r", pages)
    row = row_for(result, TRANSCRIPT_VIDEO_ID)
    caption = str(video_by_id(TRANSCRIPT_VIDEO_ID)["text"]).strip()
    assert caption.split()[0] in row.body, "caption from the stored search item"
    assert "Transcript:" in row.body
    assert "Comments:" in row.body
    doc34 = row_for(result, DOC34_VIDEO_ID)
    assert doc34.url == DOC34_URL, "same url as the scrapecreators path (doc 34 updates)"


def test_criterion_1_pick_with_query_is_a_usage_error_before_any_request(
    tmp_path: Path,
) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, _, stderr = run_harvest(out, fake, "--query", SEARCH_QUERY, *_picks(A))
    _usage(code, stderr)
    assert fake.calls == []
    assert API_KEY not in stderr


# --- duplicates, unknown, empty --------------------------------------------------------


def test_criterion_1_duplicate_picks_are_fetched_once(tmp_path: Path) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    url = f"https://www.tiktok.com/@someone/video/{A}?is_from_webapp=1&sender_device=pc"
    code, stdout, _ = run_harvest(out, fake, *_picks(A, A, f"  {A}\t", url, B, A))
    assert code == 0, stdout
    assert sorted(_ids(fake, TRANSCRIPT)) == sorted([A, B])
    assert sorted(_ids(fake, COMMENTS)) == sorted([A, B])
    assert len(fake.keys()) == len(set(fake.keys())), "a request was repeated"
    assert sorted(_bundle_files(out)) == sorted([A, B])


def test_criterion_1_unknown_id_is_skipped_and_the_rest_go_on(tmp_path: Path) -> None:
    out = tmp_path / "h"
    fake = FakeMonid(_not_found_for(UNKNOWN))
    code, stdout, _ = run_harvest(out, fake, *_picks(UNKNOWN, A))
    assert code == 0, stdout
    assert UNKNOWN not in _ids(fake, TRANSCRIPT), "no parts for a video that is not there"
    assert UNKNOWN not in _ids(fake, COMMENTS)
    assert _ids(fake, TRANSCRIPT) == [A]
    assert sorted(_bundle_files(out)) == [A]
    summary = summary_line(stdout)
    assert summary["not_found"] == 1
    assert summary["bundles_written"] == 1


def test_criterion_1_only_unknown_ids_writes_nothing_and_does_not_crash(tmp_path: Path) -> None:
    out = tmp_path / "h"
    fake = FakeMonid(_not_found_for(UNKNOWN))
    code, stdout, _ = run_harvest(out, fake, *_picks(UNKNOWN))
    assert code in (0, 1), stdout
    assert _bundle_files(out) == {}
    assert summary_line(stdout)["not_found"] == 1
    assert set(fake.endpoints()) == {VIDEO}


def test_criterion_1_transcript_404_on_a_pick_keeps_the_bundle_with_null(tmp_path: Path) -> None:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if endpoint == TRANSCRIPT and video_id_of(body.get("video")) == A:
            return 404, {"error": "not found"}
        return None

    out = tmp_path / "h"
    code, _, _ = run_harvest(out, FakeMonid(override), *_picks(A))
    assert code == 0
    bundle = _bundle_files(out)[A]["monid"]
    assert bundle["transcript"] is None
    assert bundle["comments"] is not None


def test_criterion_1_pick_without_a_value_is_a_usage_error(tmp_path: Path) -> None:
    fake = FakeMonid()
    code, _, stderr = run_harvest(tmp_path / "h", fake, "--pick")
    assert code == EXIT_USAGE
    assert "--pick" in stderr and "unrecognized arguments" not in stderr
    assert fake.calls == []


@pytest.mark.parametrize("value", ["", "   ", "\t\n", "\u200b", "\u00a0"])
def test_criterion_1_blank_pick_is_a_usage_error_before_any_request(
    tmp_path: Path, value: str
) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, _, stderr = run_harvest(out, fake, *_picks(value))
    _usage(code, stderr)
    assert fake.calls == []
    assert _bundle_files(out) == {}


# --- adversarial values -----------------------------------------------------------------

MALFORMED = [
    "abc",
    f"{A}abc",
    f"-{A}",
    f"+{A}",
    f"{A}.0",
    f"{A},{B}",
    f"{A} {B}",
    "@stamped.by.ana",
    "\uff17\uff17\uff10\uff18\uff18\uff16\uff12\uff14\uff10\uff18\uff18\uff11\uff14\uff14"
    "\uff19\uff17\uff10\uff13\uff18",  # fullwidth digits
    "\u00b2\u00b3\u00b9",  # superscript digits (str.isdigit() is True)
    "\u0667\u0667\u0660\u0668",  # Arabic-Indic digits
    A[:8] + "\u200b" + A[8:],  # zero-width space inside
    A[:8] + "\u0301" + A[8:],  # combining accent inside
]


@pytest.mark.parametrize("value", MALFORMED)
def test_criterion_1_malformed_pick_is_rejected_before_any_request(
    tmp_path: Path, value: str
) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, stdout, stderr = run_harvest(out, fake, *_picks(value))
    _usage(code, stderr)
    assert fake.calls == []
    assert _bundle_files(out) == {}
    assert API_KEY not in stdout + stderr


def test_criterion_1_one_bad_pick_rejects_the_whole_command(tmp_path: Path) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, _, stderr = run_harvest(out, fake, *_picks(A, "not-an-id", B))
    _usage(code, stderr)
    assert fake.calls == [], "nothing is fetched for the good picks either"
    assert _bundle_files(out) == {}


ACCEPTED_URLS = [
    f"https://www.tiktok.com/@stamped.by.ana/video/{DOC34_VIDEO_ID}",
    f"https://www.tiktok.com/@stamped.by.ana/video/{DOC34_VIDEO_ID}?is_from_webapp=1&sender_device=pc",
    f"https://tiktok.com/@stamped.by.ana/video/{DOC34_VIDEO_ID}#comments",
    f"https://m.tiktok.com/@stamped.by.ana/video/{DOC34_VIDEO_ID}",
    f"  https://www.tiktok.com/@stamped.by.ana/video/{DOC34_VIDEO_ID}  ",
    f"https://WWW.TikTok.com/@stamped.by.ana/video/{DOC34_VIDEO_ID}",
]


@pytest.mark.parametrize("url", ACCEPTED_URLS)
def test_criterion_1_tiktok_video_url_is_accepted_as_its_id(tmp_path: Path, url: str) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, stdout, _ = run_harvest(out, fake, *_picks(url))
    assert code == 0, stdout
    assert _ids(fake, TRANSCRIPT) == [DOC34_VIDEO_ID]
    assert _ids(fake, COMMENTS) == [DOC34_VIDEO_ID]
    assert sorted(_bundle_files(out)) == [DOC34_VIDEO_ID]
    sent = json.dumps([c["body"] for c in fake.calls])
    assert "sender_device" not in sent and "is_from_webapp" not in sent, (
        "tracking parameters from a pasted url must not be sent on"
    )


REJECTED_URLS = [
    f"https://evil.example/@x/video/{A}",
    f"https://www.tiktok.com.evil.example/@x/video/{A}",
    f"https://nottiktok.com/@x/video/{A}",
    f"https://www.tiktok.com/@nicolekotlo/photo/{A}",
    "https://vm.tiktok.com/ZMabcdEFG/",
    "https://www.tiktok.com/@stamped.by.ana",
    f"ftp://www.tiktok.com/@x/video/{A}",
    f"javascript:alert(1)//www.tiktok.com/@x/video/{A}",
]


@pytest.mark.parametrize("url", REJECTED_URLS)
def test_criterion_1_other_urls_are_rejected_before_any_request(tmp_path: Path, url: str) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, _, stderr = run_harvest(out, fake, *_picks(url))
    _usage(code, stderr)
    assert fake.calls == []
    assert _bundle_files(out) == {}


# --- idempotence: ids already fetched ---------------------------------------------------


def test_criterion_1_same_pick_run_twice_makes_no_new_request(tmp_path: Path) -> None:
    out = tmp_path / "h"
    first = FakeMonid()
    assert run_harvest(out, first, *_picks(A, B))[0] == 0
    before = _snapshot(out)
    second = FakeMonid()
    code, stdout, _ = run_harvest(out, second, *_picks(B, A))
    assert code == 0
    assert second.calls == [], "an id already fetched is skipped"
    assert _snapshot(out) == before, "bundles unchanged by a re-run"
    summary = summary_line(stdout)
    assert summary["requests"] == 0
    assert summary["reused"] >= 4


def test_criterion_1_pick_after_a_video_run_reuses_its_calls(tmp_path: Path) -> None:
    out = tmp_path / "h"
    assert run_harvest(out, FakeMonid(), "--video", DOC34_URL)[0] == 0
    fake = FakeMonid()
    code, _, _ = run_harvest(out, fake, *_picks(DOC34_VIDEO_ID))
    assert code == 0
    assert fake.calls == []


def test_criterion_1_adding_a_pick_fetches_only_the_new_id(tmp_path: Path) -> None:
    out = tmp_path / "h"
    assert run_harvest(out, FakeMonid(), *_picks(A))[0] == 0
    fake = FakeMonid()
    code, _, _ = run_harvest(out, fake, *_picks(A, C))
    assert code == 0
    assert {video_id_of(c["body"]["video"]) for c in fake.calls} == {C}
    assert sorted(_bundle_files(out)) == sorted([A, C])


# --- request accounting: one harvest_requests row per call -----------------------------


def test_criterion_1_one_harvest_request_per_answered_call(tmp_path: Path) -> None:
    out = tmp_path / "h"
    fake = FakeMonid()
    code, _, _ = run_harvest(out, fake, *_picks(A, B, DOC34_VIDEO_ID))
    assert code == 0
    code, prepared = run_prepare(tmp_path / "p", raw=out)
    assert code == 0
    records = requests_file(prepared)
    assert {r["provider"] for r in records} == {"monid"}
    keys = [r["request_key"] for r in records]
    assert len(keys) == len(set(keys))
    assert len(records) == len(fake.calls) == 9, "caption (video), transcript, comments x3"
    by_capability: dict[str, int] = {}
    for r in records:
        by_capability[str(r["capability"])] = by_capability.get(str(r["capability"]), 0) + 1
    assert by_capability == {VIDEO: 3, TRANSCRIPT: 3, COMMENTS: 3}
    run_ids = [r["external_request_id"] for r in records]
    assert all(run_ids) and len(run_ids) == len(set(run_ids)), "each row names its own run"


def test_criterion_1_reused_search_caption_counts_as_the_search_row(tmp_path: Path) -> None:
    out = tmp_path / "h"
    _seed_search(out)
    fake = FakeMonid()
    assert run_harvest(out, fake, *_picks(A))[0] == 0
    code, prepared = run_prepare(tmp_path / "p", raw=out)
    assert code == 0
    records = requests_file(prepared)
    caps = sorted(str(r["capability"]) for r in records)
    assert caps == sorted([SEARCH, TRANSCRIPT, COMMENTS])
    (search,) = [r for r in records if r["capability"] == SEARCH]
    assert search["query_or_params"].get("query") == SEARCH_QUERY
    assert search["query_or_params"].get("post_id") == A
    assert len(fake.calls) == 2, "only the two part calls were made in pick mode"


def test_criterion_1_prepare_twice_on_pick_output_gives_the_same_rows(tmp_path: Path) -> None:
    out = tmp_path / "h"
    assert run_harvest(out, FakeMonid(), *_picks(A, B))[0] == 0
    code_a, first = run_prepare(tmp_path / "p1", raw=out)
    code_b, second = run_prepare(tmp_path / "p2", raw=out)
    assert code_a == code_b == 0
    assert requests_file(first) == requests_file(second)
    sql_a = sorted(p.read_text(encoding="utf-8") for p in first.glob("[0-9]*.sql"))
    sql_b = sorted(p.read_text(encoding="utf-8") for p in second.glob("[0-9]*.sql"))
    assert sql_a == sql_b


# --- the free limits ----------------------------------------------------------------------


def _limit_at(n_limit: int, payload: Any) -> Override:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        return (429, payload) if n == n_limit else None

    return override


@pytest.mark.parametrize(
    "payload",
    [
        {"code": 429, "message": "free lookups used", "errorCode": "FREE_LOOKUPS_USED"},
        {"code": 429, "message": "rate limited", "errorCode": "RATE_LIMITED"},
    ],
    ids=["daily-200", "hourly-50"],
)
def test_criterion_1_limit_stops_pick_mode_cleanly_and_resumes(
    tmp_path: Path, payload: dict[str, Any]
) -> None:
    out = tmp_path / "h"
    first = FakeMonid(_limit_at(4, payload))
    module = monid()
    slept, sleep = no_sleep()
    stdout = io.StringIO()
    with contextlib.redirect_stdout(stdout), contextlib.redirect_stderr(io.StringIO()):
        code = module.main(
            [*_picks(A, B, C), "--out", str(out)],
            env={"MONID_API_KEY": API_KEY},
            http_post=first,
            sleep=sleep,
        )
    assert code == EXIT_LIMIT == module.EXIT_LIMIT
    assert len(first.calls) == 5, "no request after the 429"
    assert slept == [], "a limit stops the run; it never sleeps the window out"
    summary = summary_line(stdout.getvalue())
    assert summary["stopped_on_limit"] is True
    for data in _bundle_files(out).values():
        assert data["monid"]["transcript"] and data["monid"]["comments"], "no half bundle"
    assert not list(out.rglob("*.part")), "no partial file is left"

    second = FakeMonid()
    code, _, _ = run_harvest(out, second, *_picks(A, B, C))
    assert code == 0
    answered = first.keys()[:4]
    assert not set(second.keys()) & set(answered), "an answered call was repeated"
    assert sorted(_bundle_files(out)) == sorted([A, B, C])
    assert SEARCH not in first.endpoints() + second.endpoints()


def test_criterion_1_blocked_run_or_provider_429_also_stops_pick_mode(tmp_path: Path) -> None:
    for i, reply in enumerate(
        [
            {"status": "BLOCKED", "output": None, "providerResponse": {"httpStatus": 200}},
            {"status": "FAILED", "output": None, "providerResponse": {"httpStatus": 429}},
        ]
    ):
        out = tmp_path / f"h{i}"

        def override(
            endpoint: str, body: dict[str, Any], n: int, r: Any = reply
        ) -> tuple[int, Any] | None:
            return (200, r) if n == 1 else None

        fake = FakeMonid(override)
        code, stdout, _ = run_harvest(out, fake, *_picks(A, B))
        assert code == EXIT_LIMIT
        assert len(fake.calls) == 2
        assert summary_line(stdout)["stopped_on_limit"] is True


def test_criterion_1_a_full_day_of_picks_never_exceeds_the_calls_it_needs(tmp_path: Path) -> None:
    """66 picks x 3 calls = 198 <= 200: the run must not spend calls beyond what the picks
    need (no search, no repeat, no extra lookups), so a day's batch fits the free tier."""
    out = tmp_path / "h"
    ids = [str(7_600_000_000_000_000_000 + n) for n in range(66)]
    fake = FakeMonid()
    code, _, _ = run_harvest(out, fake, *_picks(*ids))
    assert code == 0
    assert len(fake.calls) == 198 <= 200
    assert len(set(fake.keys())) == 198


# --- writes -------------------------------------------------------------------------------


def test_criterion_1_network_error_part_way_leaves_nothing_half_written(tmp_path: Path) -> None:
    module = monid()

    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if endpoint == COMMENTS and video_id_of(body.get("video")) == B:
            raise module.MonidNetworkError("Monid request failed: network error")
        return None

    out = tmp_path / "h"
    code, _, _ = run_harvest(out, FakeMonid(override), *_picks(A, B))
    assert code == 1
    assert sorted(_bundle_files(out)) == [A], "only the finished bundle exists"
    assert not list(out.rglob("*.part"))
    for path in out.rglob("*.json"):
        json.loads(path.read_text(encoding="utf-8"))  # every file is whole JSON

    fake = FakeMonid()
    assert run_harvest(out, fake, *_picks(A, B))[0] == 0
    assert _ids(fake, COMMENTS) == [B], "the resume retries only the unanswered call"
    assert sorted(_bundle_files(out)) == sorted([A, B])


def test_criterion_1_failed_part_is_skipped_and_other_picks_go_on(tmp_path: Path) -> None:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if endpoint == COMMENTS and video_id_of(body.get("video")) == A:
            return 500, {"error": "boom"}
        return None

    out = tmp_path / "h"
    code, stdout, _ = run_harvest(out, FakeMonid(override), *_picks(A, B))
    assert code == 0
    skipped = summary_line(stdout)["skipped"]
    assert [(s["video_id"], s["part"]) for s in skipped] == [(A, "comments")]
    bundles = _bundle_files(out)
    assert bundles[A]["monid"]["comments"] is None
    assert bundles[B]["monid"]["comments"] is not None


def test_criterion_1_no_key_or_thumbnail_in_pick_output(tmp_path: Path) -> None:
    out = tmp_path / "h"
    _seed_search(out)
    code, stdout, stderr = run_harvest(out, FakeMonid(), *_picks(A, DOC34_VIDEO_ID))
    assert code == 0
    text = tree_text(out) + stdout + stderr
    assert API_KEY not in text
    assert "thumbnailUrl" not in text


# --- sweep --------------------------------------------------------------------------------


def test_criterion_1_sweep_calls_only_ever_touch_picked_ids(tmp_path: Path) -> None:
    """Every id the fixtures and real data shape suggest, with duplicates, urls, unknown
    ids and a stored search: no search call, every call is for a picked id, transcript
    and comments exactly once per found pick, a bundle exactly per found pick."""
    out = tmp_path / "h"
    _seed_search(out)
    unknown = ["7000000000000000002", "7000000000000000003"]
    picks = SEARCH_IDS[::2] + [DOC34_VIDEO_ID] + unknown
    values = (
        picks
        + [f" {p} " for p in picks[:3]]
        + [f"https://www.tiktok.com/@h/video/{p}?lang=en" for p in picks[2:5]]
    )
    fake = FakeMonid(_not_found_for(*unknown))
    code, stdout, _ = run_harvest(out, fake, *_picks(*values))
    assert code == 0, stdout
    found = [p for p in picks if p not in unknown]
    assert SEARCH not in fake.endpoints()
    assert {video_id_of(c["body"]["video"]) for c in fake.calls} <= set(picks)
    assert sorted(_ids(fake, TRANSCRIPT)) == sorted(found)
    assert sorted(_ids(fake, COMMENTS)) == sorted(found)
    assert sorted(_ids(fake, VIDEO)) == sorted([DOC34_VIDEO_ID, *unknown])
    assert sorted(_bundle_files(out)) == sorted(found)
    assert len(fake.keys()) == len(set(fake.keys()))
    assert summary_line(stdout)["not_found"] == len(unknown)
