"""Task 376: YouTube search route (``pipeline.creators.youtube``). Offline.

The fixture is a results page recorded on 2026-12-29 and trimmed; its ad and its
``playlistRenderer`` are written by hand (see the comment in the file). The pinned interface
is described in ``tests/youtube_support.py``.
"""

from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import urllib.error
import urllib.request
from collections import Counter
from collections.abc import Callable
from datetime import date, timedelta
from email.message import Message
from pathlib import Path
from typing import Any

import pytest

from pipeline.creators.score import search_names, search_signals
from tests.creators_support import run_discover
from tests.monid_route_support import CHAINS, COINED, LIVE_WORDS, SPEC_WORDS, cafe_rows
from tests.osm_support import block_network
from tests.youtube_support import (
    PAGE,
    REPO_ROOT,
    TODAY,
    FakeGet,
    data,
    files,
    lines,
    observe,
    ok,
    page,
    run,
    script_page,
    video,
    write_cafes,
    youtube,
)

TITLE = "Best laptop cafes in Williamsburg: Devocion and Partners"
EXPECTED = [
    ("i8_X77znqxg", "The Best Coffee Shops in NYC You Must Try", "brettconti", "Brett Conti"),
    ("WCvYzVmKCqM", "10 NYC Coffee Shops | solo café hopping vlog", "vannpelt", "van Pelt"),
    ("_h0kIyf7x6I", "The Top 15 Coffee Shops of New York City", "thelifeofdon.", "Life of Don"),
    (
        "46FHVAi_M80",
        "New York Autumn Jazz ☕ Empire State Rooftop Café Ambience & Relaxing Jazz"
        " for Work & Study",
        "sweetjazzmusic888",
        "Sweet Jazz Music",
    ),
    ("j51HAj-QFjY", "13 Japan coffee shops you should visit", "hausbyg", "Georgene Loh"),
]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """Criterion 7: no test makes a network call."""
    block_network(monkeypatch)


def _parse(html: str) -> list[tuple[str, str, str, str]]:
    return [
        (v.video_id, v.title, v.handle, v.channel_name) for v in youtube().parse_search_page(html)
    ]


def _ids(html: str) -> list[str]:
    return [v[0] for v in _parse(html)]


# --- criterion 1: parsing -------------------------------------------------------------------


def test_criterion_1_fixture_gives_the_expected_videos() -> None:
    assert _parse(PAGE) == EXPECTED


def test_criterion_1_ad_playlist_and_items_without_a_handle_are_skipped() -> None:
    """The skipped items really are in the page, so the test above means something."""
    skipped = {
        "AdInvented1": "ad",
        "PlInvented1": "playlist",
        "eFVF_SOfX5g": "mix (lockupViewModel)",
        "4guXh_aZecI": "channel url without a handle",
        "vri6U4jlmWE": "collaboration of two channels, no single channel url",
        "DmbOZJ6kPV4": "Shorts shelf item, which names no channel",
    }
    found = _ids(PAGE)
    for vid, why in skipped.items():
        # The mix names its first video only in its title.
        assert vid in PAGE or why.startswith("mix"), vid
        assert vid not in found, why
    assert "InventedAdvertiser" in PAGE and "InventedPlaylistOwner" in PAGE


def test_criterion_1_an_ad_holding_a_plain_video_renderer_is_skipped() -> None:
    layout = {"inFeedAdLayoutRenderer": {"renderingContent": video("AAAAAAAAAAA", "An ad")}}
    ad = {"adSlotRenderer": {"fulfillmentContent": {"fulfilledLayout": layout}}}
    promoted = {"searchPyvRenderer": {"ads": [video("BBBBBBBBBBB", "Another ad")]}}
    assert _ids(page(ad, promoted, video("CCCCCCCCCCC"))) == ["CCCCCCCCCCC"]


def test_criterion_1_a_channel_item_is_skipped() -> None:
    channel = {
        "channelRenderer": {
            "channelId": "UCx",
            "title": {"simpleText": "A Channel"},
            "navigationEndpoint": {"browseEndpoint": {"canonicalBaseUrl": "/@achannel"}},
        }
    }
    assert _ids(page(channel, video("CCCCCCCCCCC"))) == ["CCCCCCCCCCC"]


def test_spec_a_short_with_a_channel_handle_counts() -> None:
    assert _ids(page(video("SSSSSSSSSSS", path="/shorts/SSSSSSSSSSS"))) == ["SSSSSSSSSSS"]


@pytest.mark.parametrize(
    "base_url", [None, "", "/", "/@", "/channel/UC2utQmYluWGlhV-W0rTA2wg", "/c/Name", "/user/Name"]
)
def test_spec_items_without_a_handle_are_skipped(base_url: str | None) -> None:
    html = page(video("NNNNNNNNNNN", base_url=base_url), video("CCCCCCCCCCC"))
    assert _ids(html) == ["CCCCCCCCCCC"]


@pytest.mark.parametrize(
    ("base_url", "handle"),
    [
        ("/@LuisGustoNYC", "luisgustonyc"),
        ("/@thelifeofdon.", "thelifeofdon."),
        ("/@justinlassiter_", "justinlassiter_"),
        ("/@CafeJazzVibes-b2n", "cafejazzvibes-b2n"),
        ("/@CaféNYC", "cafényc"),
    ],
)
def test_criterion_1_handle_spellings(base_url: str, handle: str) -> None:
    assert [v[2] for v in _parse(page(video("CCCCCCCCCCC", base_url=base_url)))] == [handle]


@pytest.mark.parametrize(
    "title",
    [
        'He said "best"}; var x = {};',
        "Curly }}}; and {{{ braces",
        "</script><script>alert(1)</script>",
        "Backslash \\ and \\u0041",
        "Zero\u200bwidth, cafe\u0301, \u2028 separator, 🍂☕",
        "&amp; stays as typed",
    ],
)
def test_criterion_1_awkward_titles_survive(title: str) -> None:
    assert _parse(page(video("CCCCCCCCCCC", title)))[0][1] == title


def test_criterion_1_title_in_several_runs_is_joined() -> None:
    item = video("CCCCCCCCCCC")
    item["videoRenderer"]["title"] = {"runs": [{"text": "Best "}, {"text": "cafes", "bold": True}]}
    assert _parse(page(item))[0][1] == "Best cafes"


def test_criterion_1_other_mentions_and_code_around_the_data_do_not_confuse() -> None:
    """The live page mentions ``ytInitialData`` a second time, in code."""
    payload = json.dumps(data([video("CCCCCCCCCCC")]))
    script = (
        "if (window.ytInitialData) { go({}); }</script><script>"
        f'var ytInitialData = {payload};window.other = {{"a": {{}}}};'
        "load(a.ytInitialData,a.ytInitialPlayerResponse);"
    )
    assert _ids(script_page(script)) == ["CCCCCCCCCCC"]


@pytest.mark.parametrize(
    "broken",
    [
        None,
        7,
        "text",
        [],
        {},
        {"videoRenderer": None},
        {"videoRenderer": []},
        {"videoRenderer": {}},
        {"videoRenderer": {"videoId": "XXXXXXXXXXX"}},
        {"videoRenderer": {**video("XXXXXXXXXXX")["videoRenderer"], "ownerText": None}}
        | {"note": "byline may still give the handle"},
        {"videoRenderer": {**video("")["videoRenderer"]}},
        {"videoRenderer": {**video("x")["videoRenderer"], "videoId": None}},
    ],
)
def test_criterion_1_one_malformed_item_does_not_lose_the_others(broken: Any) -> None:
    found = _ids(page(video("AAAAAAAAAAA"), broken, video("CCCCCCCCCCC")))
    assert [v for v in found if v != "XXXXXXXXXXX"] == ["AAAAAAAAAAA", "CCCCCCCCCCC"]


def test_criterion_1_missing_optional_fields_are_tolerated() -> None:
    [seen] = observe(page(video("CCCCCCCCCCC", "Only a title", published=None, snippet=None)))
    assert seen.posted_at is None
    assert seen.text.strip() == "Only a title"


# --- criterion 2: dates ---------------------------------------------------------------------


def _posted(published: str | None, today: date = TODAY) -> date | None:
    [seen] = observe(page(video("CCCCCCCCCCC", published=published)), today=today)
    if seen.posted_at is None:
        return None
    assert seen.posted_at.tzinfo is not None, "posted_at must be aware"
    assert seen.posted_at.utcoffset() == timedelta(0)
    result = seen.posted_at.date()
    assert isinstance(result, date)
    return result


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("2 days ago", date(2026, 12, 27)),
        ("1 year ago", date(2025, 12, 29)),
        ("Streamed 3 weeks ago", date(2026, 12, 8)),
        ("3 weeks ago", date(2026, 12, 8)),
        ("1 day ago", date(2026, 12, 28)),
        ("1 week ago", date(2026, 12, 22)),
        ("Premiered 2 days ago", date(2026, 12, 27)),
        ("5 hours ago", TODAY),
        ("1 minute ago", TODAY),
        ("30 seconds ago", TODAY),
        # The short forms the live page used on 2026-12-29 ("1y ago", "11mo ago", ...).
        ("1y ago", date(2025, 12, 29)),
        ("3w ago", date(2026, 12, 8)),
        ("2d ago", date(2026, 12, 27)),
        ("5h ago", TODAY),
        ("Streamed 1y ago", date(2025, 12, 29)),
    ],
)
def test_criterion_2_relative_dates(text: str, expected: date) -> None:
    assert _posted(text) == expected


@pytest.mark.parametrize(
    ("text", "days"),
    [
        ("1 month ago", 30),
        ("11 months ago", 335),
        ("6 years ago", 2191),
        ("1mo ago", 30),
        ("11mo ago", 335),
        ("Streamed 5mo ago", 152),
        ("6y ago", 2191),
    ],
)
def test_criterion_2_months_and_years_are_approximate(text: str, days: int) -> None:
    """Months may be 30 days or calendar months; 'mo' must never be read as minutes."""
    posted = _posted(text)
    assert posted is not None
    assert abs((TODAY - posted).days - days) <= 6


@pytest.mark.parametrize(
    "text",
    [
        None,
        "",
        "   ",
        "garbage",
        "ago",
        "days ago",
        "two days ago",
        "2 fortnights ago",
        "2x ago",
        "3 weeks",
        "Premieres 12/30/26, 5:00 PM",
        "Scheduled for 1/2/27",
        "99999999 years ago",
        "999999999999999999999d ago",
    ],
)
def test_criterion_2_garbage_gives_no_date(text: str | None) -> None:
    assert _posted(text) is None


@pytest.mark.parametrize("today", [date(2028, 2, 29), date(2027, 3, 31), date(2027, 1, 1)])
def test_criterion_2_awkward_todays_do_not_crash(today: date) -> None:
    for text in ("1 year ago", "1 month ago", "1y ago", "1mo ago"):
        posted = _posted(text, today)
        assert posted is not None and posted < today


def test_criterion_2_every_recorded_date_is_read() -> None:
    ages = [(TODAY - o.posted_at.date()).days for o in observe(PAGE)]
    for age, expected in zip(ages, [1095, 182, 730, 152, 730], strict=True):
        assert abs(age - expected) <= 6


# --- criterion 3: pages that cannot be read -------------------------------------------------

NO_DATA_PAGES = {
    "empty": "",
    "consent": "<html><body>Before you continue to YouTube</body></html>",
    "only mentioned": script_page("load(a.ytInitialData,a.ytInitialPlayerResponse);"),
    "truncated": PAGE[: len(PAGE) // 2],
    "null": script_page("var ytInitialData = null;"),
    "not json": script_page("var ytInitialData = {oops: };"),
}


@pytest.mark.parametrize("html", NO_DATA_PAGES.values(), ids=NO_DATA_PAGES.keys())
def test_criterion_3_a_page_without_data_raises_parse_error(html: str) -> None:
    module = youtube()
    with pytest.raises(module.ParseError):
        module.parse_search_page(html)


def test_criterion_3_a_page_with_no_results_is_not_an_error() -> None:
    assert _parse(page()) == []


@pytest.mark.parametrize("html", NO_DATA_PAGES.values(), ids=NO_DATA_PAGES.keys())
def test_criterion_3_cli_lists_the_only_query_and_exits_1(tmp_path: Path, html: str) -> None:
    fake = FakeGet(default=ok(html))
    code, summary, _ = run(fake, write_cafes(tmp_path), tmp_path / "out", "nyc cafes")
    assert code == 1
    assert [s["query"] for s in summary["skipped"]] == ["nyc cafes"]


@pytest.mark.parametrize("status", [404, 429, 503])
def test_criterion_3_a_non_200_is_skipped_with_its_status(tmp_path: Path, status: int) -> None:
    """Even when the error page holds readable data."""
    fake = FakeGet({"bad": (status, PAGE.encode())}, default=ok(PAGE))
    code, summary, _ = run(fake, write_cafes(tmp_path), tmp_path / "out", "bad", "good")
    assert code == 0, "exit 1 only when every query failed"
    [skipped] = summary["skipped"]
    assert skipped["query"] == "bad"
    assert str(status) in str(skipped["status"])
    assert len(lines(tmp_path / "out")) == len(EXPECTED)


@pytest.mark.parametrize("error", [TimeoutError("slow"), urllib.error.URLError("no route")])
def test_criterion_3_a_network_error_is_skipped_not_a_crash(
    tmp_path: Path, error: Exception
) -> None:
    fake = FakeGet({"bad": error}, default=ok(PAGE))
    cafes = write_cafes(tmp_path)
    code, summary, _ = run(fake, cafes, tmp_path / "a", "bad", "good")
    assert code == 0
    assert [s["query"] for s in summary["skipped"]] == ["bad"]
    code, summary, _ = run(fake, cafes, tmp_path / "b", "bad")
    assert code == 1


def test_criterion_3_all_of_several_failing_exits_1(tmp_path: Path) -> None:
    fake = FakeGet({"a": (500, b""), "b": ok("<html></html>")})
    code, summary, _ = run(fake, write_cafes(tmp_path), tmp_path / "out", "a", "b")
    assert code == 1
    assert [s["query"] for s in summary["skipped"]] == ["a", "b"]


def test_criterion_3_a_failed_query_is_tried_again(tmp_path: Path) -> None:
    cafes, out = write_cafes(tmp_path), tmp_path / "out"
    assert run(FakeGet(default=(429, b"")), cafes, out, "q")[0] == 1
    fake = FakeGet(default=ok(PAGE))
    code, summary, _ = run(fake, cafes, out, "q")
    assert (code, summary["skipped"], len(fake.calls)) == (0, [], 1)
    assert len(lines(out)) == len(EXPECTED)


# --- criterion 4: saved queries -------------------------------------------------------------


def test_criterion_4_a_second_run_makes_no_request_and_changes_nothing(tmp_path: Path) -> None:
    cafes, out = write_cafes(tmp_path), tmp_path / "out"
    first = FakeGet(default=ok(PAGE))
    code, summary, _ = run(first, cafes, out, "nyc cafes")
    assert (code, summary["skipped"], first.queries) == (0, [], ["nyc cafes"])
    before = files(out)
    second = FakeGet()
    code, summary, _ = run(second, cafes, out, "nyc cafes")
    assert (code, summary["skipped"], second.calls) == (0, [], [])
    assert files(out) == before


def test_criterion_4_a_later_run_keeps_the_dates_of_the_day_it_searched(tmp_path: Path) -> None:
    """'2 days ago' is relative to the search, not to the day a saved query is read again."""
    cafes, out = write_cafes(tmp_path), tmp_path / "out"
    html = page(video("CCCCCCCCCCC", published="2 days ago"))
    run(FakeGet(default=ok(html)), cafes, out, "q")
    run(FakeGet(), cafes, out, "q", today=TODAY + timedelta(days=60))
    [line] = lines(out)
    assert line["posted_at"].startswith("2026-12-27")


def test_criterion_4_only_the_new_query_is_requested(tmp_path: Path) -> None:
    cafes, out = write_cafes(tmp_path), tmp_path / "out"
    run(FakeGet(default=ok(page(video("AAAAAAAAAAA")))), cafes, out, "one")
    fake = FakeGet({"two": ok(page(video("BBBBBBBBBBB")))})
    assert run(fake, cafes, out, "one", "two")[0] == 0
    assert fake.queries == ["two"]
    assert {x["url"][-11:] for x in lines(out)} == {"AAAAAAAAAAA", "BBBBBBBBBBB"}


def test_criterion_4_a_repeated_query_is_requested_once(tmp_path: Path) -> None:
    fake = FakeGet(default=ok(PAGE))
    assert run(fake, write_cafes(tmp_path), tmp_path / "out", "q", "q")[0] == 0
    assert len(fake.calls) == 1


def test_criterion_4_different_queries_never_share_a_saved_file(tmp_path: Path) -> None:
    queries = [
        "cafe nyc",
        "café nyc",
        "cafe/nyc",
        "cafe-nyc",
        "cafe_nyc",
        "cafe nyc?",
        "../escape",
        "/etc/cafe",
        "咖啡 nyc",
        "茶 nyc",
        "observations",
        "a" * 300,
        "a" * 299 + "b",
    ]
    answers = {q: ok(page(video(f"V{i:010}"))) for i, q in enumerate(queries)}
    cafes, out = write_cafes(tmp_path), tmp_path / "work" / "out"
    fake = FakeGet(answers)
    code, summary, _ = run(fake, cafes, out, *queries)
    assert (code, summary["skipped"], fake.queries) == (0, [], queries)
    assert {x["url"][-11:] for x in lines(out)} == {f"V{i:010}" for i in range(len(queries))}
    assert set(files(tmp_path)) == {"cafes.json", *(f"work/out/{f}" for f in files(out))}
    again = FakeGet()
    assert run(again, cafes, out, *queries)[0] == 0
    assert again.calls == []


def test_writes_an_interrupted_run_keeps_whole_files_and_resumes(tmp_path: Path) -> None:
    cafes, out = write_cafes(tmp_path), tmp_path / "out"
    fake = FakeGet({"one": ok(PAGE), "two": KeyboardInterrupt()})
    with pytest.raises(KeyboardInterrupt):
        run(fake, cafes, out, "one", "two")
    for name, content in files(out).items():
        for line in content.decode().split("\n") if name.endswith(".jsonl") else [content]:
            assert not line or json.loads(line) is not None
    resumed = FakeGet({"two": ok(page(video("BBBBBBBBBBB")))})
    assert run(resumed, cafes, out, "one", "two")[0] == 0
    assert resumed.queries == ["two"]
    assert len(lines(out)) == len(EXPECTED) + 1


def test_writes_a_damaged_saved_file_is_not_a_crash(tmp_path: Path) -> None:
    cafes, out = write_cafes(tmp_path), tmp_path / "out"
    run(FakeGet(default=ok(PAGE)), cafes, out, "q")
    saved = [p for p in out.rglob("*.json")]
    assert saved, "no saved query"
    for path in saved:
        path.write_text('{"vid', encoding="utf-8")
    code, _, stderr = run(FakeGet(default=ok(PAGE)), cafes, out, "q")
    if code == 0:
        assert len(lines(out)) == len(EXPECTED)
    else:
        assert code == 1 and stderr.strip()


# --- criterion 5: observations --------------------------------------------------------------


def test_criterion_5_example_title_names_a_cafe_and_nyc() -> None:
    [seen] = observe(page(video("CCCCCCCCCCC", TITLE)), ["Devocion", "Partners"])
    assert (seen.names_cafe, seen.nyc_signal) == (True, True)


def test_criterion_5_with_live_row_counts_the_chain_name_does_not_count() -> None:
    """Task 375's rule wins with real rows: Devocion has 6 (a chain) and no row is 'Partners'
    (it is 'Partners Coffee', 4 rows)."""
    [seen] = observe(page(video("CCCCCCCCCCC", TITLE)), cafe_rows())
    assert (seen.names_cafe, seen.nyc_signal) == (False, True)


def test_criterion_5_a_name_without_an_nyc_signal_does_not_count() -> None:
    [seen] = observe(page(video("CCCCCCCCCCC", "Devocion in Bogota")), ["Devocion"])
    assert (seen.names_cafe, seen.nyc_signal) == (False, False)


def test_criterion_5_the_snippet_counts_as_text() -> None:
    item = video("CCCCCCCCCCC", "My favourite places", snippet="Abraco in the East Village")
    [seen] = observe(page(item), ["Abraco"])
    assert (seen.names_cafe, seen.nyc_signal) == (True, True)
    assert "My favourite places" in seen.text and "Abraco in the East Village" in seen.text


def test_criterion_5_title_and_snippet_do_not_run_together() -> None:
    item = video("CCCCCCCCCCC", "Coffee at Abraco", snippet="NYC guide")
    [seen] = observe(page(item), ["Abraco"])
    assert (seen.names_cafe, seen.nyc_signal) == (True, True)


def test_spec_observation_fields() -> None:
    first = observe(PAGE)[0]
    assert first.platform == "youtube"
    assert first.source == "youtube_search"
    assert first.handle == "brettconti"
    assert first.display_name == "Brett Conti"
    assert first.url == "https://www.youtube.com/watch?v=i8_X77znqxg"
    assert "The Best Coffee Shops in NYC You Must Try" in first.text
    assert "My favorite coffee shops in New York City Get a free bag" in first.text


def test_sweep_recorded_items_follow_the_search_rules() -> None:
    names = cafe_rows()
    seen = observe(PAGE, names)
    assert len(seen) == len(EXPECTED)
    usable = search_names(names)
    for item in seen:
        assert (item.names_cafe, item.nyc_signal) == search_signals(item.text, usable), item.text
    assert [o.nyc_signal for o in seen] == [True, True, True, True, False]


def test_sweep_live_names_no_chain_ordinary_word_or_far_away_video_counts() -> None:
    names = cafe_rows()
    # A name with its own NYC signal ("Brooklyn Kolache") is no far-away case.
    distinct = [n for n in sorted(set(names)) if not search_signals(n, [])[1]]
    assert len(distinct) >= len(set(names)) - 2
    here = [video(f"H{i:010}", f"{n} in Williamsburg") for i, n in enumerate(distinct)]
    away = [video(f"A{i:010}", f"{n} in Tokyo") for i, n in enumerate(distinct)]
    seen = observe(page(*here, *away), names)
    assert len(seen) == 2 * len(distinct)
    naming = {n for n, o in zip(distinct, seen, strict=False) if o.names_cafe}
    assert not any(o.names_cafe for o in seen[len(distinct) :])
    assert not naming & {*CHAINS, *SPEC_WORDS, *LIVE_WORDS}
    assert set(COINED) <= naming


def test_spec_observations_file_feeds_discover(tmp_path: Path) -> None:
    items = [
        video("AAAAAAAAAAA", TITLE, base_url="/@CafeFan", published="2d ago", snippet="a\u2028b"),
        video("BBBBBBBBBBB", TITLE + " again", base_url="/@cafefan", published=None),
    ]
    cafes, out = write_cafes(tmp_path), tmp_path / "out"
    assert run(FakeGet(default=ok(page(*items))), cafes, out, "q")[0] == 0
    written = lines(out)
    keys = {"platform", "handle", "display_name", "url", "text", "posted_at", "source"}
    assert all(keys <= set(line) for line in written)
    documents = tmp_path / "documents.json"
    documents.write_text("[]", encoding="utf-8")
    scored = tmp_path / "scored"
    result = run_discover(
        *("--documents", documents, "--observations", out / "observations.jsonl"),
        *("--cafes", cafes, "--out", scored),
    )
    assert result.returncode == 0, result.stderr
    summary = json.loads((scored / "summary.json").read_text("utf-8"))
    assert summary["routes"] == {"youtube_search": {"observations": 2, "candidates": 1}}
    assert summary["above_threshold_and_naming"] == 1


def test_spec_a_video_found_by_two_queries_is_written_once(tmp_path: Path) -> None:
    fake = FakeGet(default=ok(PAGE))
    out = tmp_path / "out"
    assert run(fake, write_cafes(tmp_path), out, "one", "two")[0] == 0
    urls = Counter(line["url"] for line in lines(out))
    assert urls == Counter({f"https://www.youtube.com/watch?v={v[0]}": 1 for v in EXPECTED})


# --- criterion 6: --out ---------------------------------------------------------------------


@pytest.mark.parametrize("where", ["root", "new", "dotted", "symlink"])
def test_criterion_6_out_inside_the_repo_exits_2(tmp_path: Path, where: str) -> None:
    target = REPO_ROOT / "t376-must-not-exist"
    link = tmp_path / "link"
    link.symlink_to(REPO_ROOT, target_is_directory=True)
    out = {
        "root": REPO_ROOT,
        "new": target,
        "dotted": REPO_ROOT / "tests" / ".." / target.name,
        "symlink": link / target.name,
    }[where]
    fake = FakeGet(default=ok(PAGE))
    code, _, stderr = run(fake, write_cafes(tmp_path), out, "q")
    assert code == 2
    assert stderr.strip()
    assert fake.calls == []
    assert not target.exists() and not (REPO_ROOT / "observations.jsonl").exists()


def test_criterion_6_module_runs_from_the_command_line(tmp_path: Path) -> None:
    """A dead proxy keeps this offline whatever the implementation does."""
    dead = {k: "http://127.0.0.1:9" for k in ("HTTPS_PROXY", "https_proxy", "HTTP_PROXY")}
    target = REPO_ROOT / "t376-must-not-exist"
    result = subprocess.run(
        [sys.executable, "-m", "pipeline.creators.youtube", "--query", "q"]
        + ["--cafes", str(write_cafes(tmp_path)), "--out", str(target)],
        cwd=REPO_ROOT,
        env={**os.environ, **dead},
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert result.returncode == 2, result.stderr
    assert "No module named" not in result.stderr
    assert not target.exists()


def test_criterion_6_no_raw_page_is_written(tmp_path: Path) -> None:
    marker = "RAW-PAGE-ONLY-MARKER"
    raw = PAGE.replace('"responseContext": {}', f'"responseContext": {{"x": "{marker}"}}')
    assert marker in raw
    bad = script_page(f"var {marker} = 1;")
    fake = FakeGet({"good": ok(raw), "bad": ok(bad), "err": (500, bad.encode())})
    out = tmp_path / "out"
    assert run(fake, write_cafes(tmp_path), out, "good", "bad", "err")[0] == 0
    written = files(out)
    assert "observations.jsonl" in written and len(written) >= 2
    for name, content in written.items():
        assert name.endswith((".json", ".jsonl")), name
        for part in (marker, "<script", "<!DOCTYPE", "ytInitialData", "videoRenderer"):
            assert part.encode() not in content, f"{part} in {name}"


@pytest.mark.parametrize("content", [None, "not json", '{"name": "x"}', "[1]"])
def test_spec_unreadable_cafes_exit_1_before_any_request(
    tmp_path: Path, content: str | None
) -> None:
    cafes = tmp_path / "cafes.json"
    if content is not None:
        cafes.write_text(content, encoding="utf-8")
    fake = FakeGet(default=ok(PAGE))
    code, _, stderr = run(fake, cafes, tmp_path / "out", "q")
    assert (code, fake.calls) == (1, [])
    assert stderr.strip()


@pytest.mark.parametrize("queries", [(), ("",), ("  ",), ("good", " ")])
def test_spec_no_or_blank_query_is_a_usage_error(tmp_path: Path, queries: tuple[str, ...]) -> None:
    fake = FakeGet(default=ok(PAGE))
    code, _, _ = run(fake, write_cafes(tmp_path), tmp_path / "out", *queries)
    assert (code, fake.calls) == (2, [])


# --- the request ----------------------------------------------------------------------------


@pytest.mark.parametrize("query", ["best cafes nyc", "café & tea #1 + 100%?", "咖啡 nyc", "a=b&c"])
def test_spec_one_plain_request_per_query(query: str) -> None:
    fake = FakeGet(default=ok(PAGE))
    youtube().fetch_search(query, fake)
    [(url, headers, timeout)] = fake.calls
    assert url.startswith("https://www.youtube.com/results?search_query=")
    assert url.isascii() and " " not in url
    assert fake.queries == [query]
    assert timeout == 20
    lowered = {k.lower(): v for k, v in headers.items()}
    assert lowered["user-agent"].strip()
    assert "@" not in lowered["user-agent"] and "dpatl" not in lowered["user-agent"].lower()
    assert not {"cookie", "authorization", "x-goog-api-key"} & set(lowered)


class _Response(io.BytesIO):
    status = 200


def _urlopen(reply: Callable[[], Any]) -> tuple[list[Any], Callable[..., Any]]:
    seen: list[Any] = []

    def fake(request: Any, *_args: Any, **kwargs: Any) -> Any:
        seen.append((request, kwargs.get("timeout")))
        return reply()

    return seen, fake


def test_spec_default_http_get_reads_a_whole_live_sized_page(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Live pages were 1.5 to 1.7 MB, over the 1 MB cap of the caption fetcher."""
    body = b"x" * 3_000_000
    seen, fake = _urlopen(lambda: _Response(body))
    monkeypatch.setattr(urllib.request, "urlopen", fake)
    status, got = youtube().default_http_get("https://example.invalid/", {"User-Agent": "t"}, 20)
    assert (status, len(got)) == (200, len(body))
    [(request, timeout)] = seen
    assert request.get_method() == "GET" and timeout == 20
    assert request.get_header("User-agent") == "t"


def test_spec_default_http_get_returns_an_error_status(monkeypatch: pytest.MonkeyPatch) -> None:
    def refuse() -> Any:
        raise urllib.error.HTTPError("u", 429, "slow down", Message(), io.BytesIO(b"no"))

    _, fake = _urlopen(refuse)
    monkeypatch.setattr(urllib.request, "urlopen", fake)
    assert youtube().default_http_get("https://example.invalid/", {}, 20)[0] == 429


# --- docs -----------------------------------------------------------------------------------


def test_spec_codebase_md_documents_the_route() -> None:
    text = (REPO_ROOT / "factory" / "CODEBASE.md").read_text("utf-8")
    assert "pipeline.creators.youtube" in text
    assert any(line.startswith("| YouTube") for line in text.split("\n")), "source table row"
