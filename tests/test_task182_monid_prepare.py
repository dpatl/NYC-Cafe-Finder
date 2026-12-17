"""Task 182, criteria 2 and 3: ``prepare --kind tiktok`` reads Monid bundles.

Pinned for the implementer (bundle shape in ``tests/monid_support.py``):

- One document per bundle, at the same canonical url as the scrapecreators path
  (``https://www.tiktok.com/@<handle>/video/<id>``, so stored doc 34 is updated, not
  duplicated), ``source_type`` ``video``, ``source_name`` ``tiktok``, ``media_kind``
  ``video``, ``creator_id`` from ``--creators``, ``published_at`` from ``postedAt``.
- Body: the caption (video ``text``), then a ``Transcript:`` section (the transcript
  segments' text, in order; timestamps are the implementer's choice), then a new
  ``Comments:`` section (each kept comment's text; the author's handle may be shown).
  The live transcript output is ``{videoId, language, text, segments: [{startMs,
  durationMs, text}]}``; the section holds the spoken words once, from ``segments`` or,
  when there are none, from ``text`` (and from ``segments`` when ``text`` is missing).
  All text goes through the shared social scrubbing: emails become ``[email]``, hidden
  characters are stripped, text is NFKC-normalised, and no signed url survives (a
  comment's own link loses its signature). Blank or non-text comments are dropped, a
  repeated comment id is kept once, at most 20 comments are kept (the most liked among
  them). A comment's own blank lines or header-looking lines never break the section:
  ``locate_quote`` must still say ``comment`` for any quote inside it.
- ``raw_meta``: ``platform`` ``tiktok``, ``aweme_id`` (the video id), ``handle``,
  ``has_transcript`` (bool, so the downgrade guard works), and ``comments``: one
  ``{"id", "likes"}`` per kept comment (``likes`` an int or None), in body order. Never
  the display name, ``thumbnailUrl`` or any signed url.
- Provenance: one ``harvest_requests`` record per section's run, provider ``monid``,
  capability ending in the endpoint (``tiktok/search``, ``tiktok/transcript``,
  ``tiktok/comments``), ``external_request_id`` the run's ``runId``; the search record's
  ``query_or_params`` holds the query and the video id. ``raw_meta.section_requests``
  maps ``caption`` to the search (or video) record, which is also the document's
  ``harvest_request_key``, ``transcript`` to the transcript record and ``comment`` to the
  comments record. No transcript or no comments: no such section and no such key.
- A bundle whose ``video_id`` is not in its video run exits 1 and writes nothing.
"""

from __future__ import annotations

import copy
import json
from pathlib import Path
from typing import Any

import pytest

from pipeline.provenance.locator import locate_quote
from tests.monid_support import (
    API_KEY,
    COMMENTS_RUN_ID,
    DOC34_COMMENT,
    DOC34_URL,
    DOC34_VIDEO_ID,
    SEARCH_QUERY,
    SEARCH_RUN_ID,
    SIGNED_THUMB,
    THUMB_MARKERS,
    TRANSCRIPT_RUN_ID,
    TRANSCRIPT_VIDEO_ID,
    bundle,
    envelope,
    read_rows,
    row_for,
    run_prepare,
    search_run,
    search_videos,
    synthetic_comments,
    transcript_output,
    transcript_run,
    tree_text,
)
from tests.task78_support import block_network, requests_file

SEGMENTS = [s["text"] for s in transcript_run()["output"]["segments"]]
VIDEO_IDS = [v["id"] for v in search_videos()]


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _locate(row: Any, quote: str) -> dict[str, object]:
    return locate_quote(
        body=row.body,
        quote=quote,
        source_type=row.source_type,
        source_name=row.source_name,
        section_requests=row.raw_meta.get("section_requests"),
    )


def _records(result: Any, row: Any) -> dict[str, Any]:
    return {r.request_key: r for r in result.requests[row.url]}


def _comments(video_id: str, items: list[Any]) -> dict[str, Any]:
    return envelope(
        "/free/tiktok/comments", "01ADVERSARIALCOMMENTS", {"videoId": video_id, "comments": items}
    )


def _comment(cid: str, text: Any, likes: Any = 1, author: Any = "viewer") -> dict[str, Any]:
    return {"id": cid, "author": author, "text": text, "likes": likes, "replies": 0}


def _doc34_video_run() -> dict[str, Any]:
    item = {
        "id": DOC34_VIDEO_ID,
        "url": DOC34_URL,
        "author": {"handle": "stamped.by.ana", "displayName": "Ana Stamped"},
        "text": "Two days. Eight food stops. Not a single meal wasted",
        "likes": 120,
        "comments": 1,
        "shares": 4,
        "views": 9000,
        "durationSeconds": 41,
        "postedAt": "2026-11-16T12:00:00.000Z",
        "thumbnailUrl": SIGNED_THUMB,
    }
    return envelope("/free/tiktok/search", "01DOC34SEARCH", {"query": "nyc food", "videos": [item]})


# --- criterion 2: sections ------------------------------------------------------------------


def test_criterion_2_document_row_fields(tmp_path: Path) -> None:
    row = row_for(read_rows(tmp_path, [bundle(TRANSCRIPT_VIDEO_ID)]), TRANSCRIPT_VIDEO_ID)
    assert row.url == f"https://www.tiktok.com/@timatunerr/video/{TRANSCRIPT_VIDEO_ID}"
    assert (row.source_type, row.source_name, row.media_kind) == ("video", "tiktok", "video")
    assert row.creator_id == 21
    assert str(row.published_at).startswith("2026-")
    assert row.account_handle == "timatunerr"


def test_criterion_2_caption_transcript_and_comments_sections_in_order(tmp_path: Path) -> None:
    row = row_for(read_rows(tmp_path, [bundle(TRANSCRIPT_VIDEO_ID)]), TRANSCRIPT_VIDEO_ID)
    body = row.body
    assert body.startswith("My fav spot to wfh in Brooklyn!")
    assert "\n\nTranscript:\n" in body
    assert "\n\nComments:\n" in body
    t, c = body.index("\n\nTranscript:\n"), body.index("\n\nComments:\n")
    assert t < c
    positions = [body.index(s) for s in SEGMENTS]
    assert all(t < p < c for p in positions)
    assert positions == sorted(positions), "segments keep their order"
    for comment in synthetic_comments(TRANSCRIPT_VIDEO_ID)["output"]["comments"]:
        assert body.index(comment["text"]) > c


def test_criterion_2_raw_meta(tmp_path: Path) -> None:
    row = row_for(read_rows(tmp_path, [bundle(TRANSCRIPT_VIDEO_ID)]), TRANSCRIPT_VIDEO_ID)
    meta = row.raw_meta
    assert meta["platform"] == "tiktok"
    assert meta["aweme_id"] == TRANSCRIPT_VIDEO_ID
    assert meta["handle"] == "timatunerr"
    assert meta["has_transcript"] is True
    expected = [
        {"id": c["id"], "likes": c["likes"]}
        for c in synthetic_comments(TRANSCRIPT_VIDEO_ID)["output"]["comments"]
    ]
    assert [{"id": c["id"], "likes": c["likes"]} for c in meta["comments"]] == expected
    text = json.dumps(meta, ensure_ascii=False)
    assert "timaturnerrr" not in text, "the display name is never in raw_meta"
    for marker in THUMB_MARKERS:
        assert marker not in text


def test_criterion_2_per_section_provenance(tmp_path: Path) -> None:
    result = read_rows(tmp_path, [bundle(TRANSCRIPT_VIDEO_ID)])
    row = row_for(result, TRANSCRIPT_VIDEO_ID)
    records = _records(result, row)
    sections = row.raw_meta["section_requests"]
    assert {"caption", "transcript", "comment"} <= set(sections)
    caption, transcript, comment = (
        records[sections["caption"]],
        records[sections["transcript"]],
        records[sections["comment"]],
    )
    assert row.harvest_request_key == sections["caption"]
    assert len({caption.request_key, transcript.request_key, comment.request_key}) == 3
    for record, capability, run_id in (
        (caption, "tiktok/search", SEARCH_RUN_ID),
        (transcript, "tiktok/transcript", TRANSCRIPT_RUN_ID),
        (comment, "tiktok/comments", f"01COMMENTS{TRANSCRIPT_VIDEO_ID}"),
    ):
        assert record.provider == "monid"
        assert str(record.capability).endswith(capability)
        assert record.external_request_id == run_id
    search_values = json.dumps(dict(caption.query_or_params), ensure_ascii=False)
    assert SEARCH_QUERY in search_values and TRANSCRIPT_VIDEO_ID in search_values
    assert TRANSCRIPT_VIDEO_ID in json.dumps(dict(comment.query_or_params))


def test_criterion_2_locator_reports_each_section_with_its_request(tmp_path: Path) -> None:
    row = row_for(read_rows(tmp_path, [bundle(TRANSCRIPT_VIDEO_ID)]), TRANSCRIPT_VIDEO_ID)
    sections = row.raw_meta["section_requests"]
    cases = [
        ("My fav spot to wfh in Brooklyn", "caption"),
        (SEGMENTS[1], "transcript"),
        (SEGMENTS[-1], "transcript"),
        ("the outlets by the door worked", "comment"),
    ]
    for quote, section in cases:
        locator = _locate(row, quote)
        assert locator["found"] is True, quote
        assert locator["section"] == section, quote
        assert locator.get("request_key") == sections[section], quote
        assert not locator.get("comment_permalink"), "TikTok comments have no permalink"


def test_criterion_2_real_doc34_comments(tmp_path: Path) -> None:
    page = bundle(DOC34_VIDEO_ID, video=_doc34_video_run(), transcript=None)
    result = read_rows(tmp_path, [page])
    row = row_for(result, DOC34_VIDEO_ID)
    assert row.url == DOC34_URL
    assert row.creator_id == 22
    assert DOC34_COMMENT in row.body
    assert row.raw_meta["comments"][0]["likes"] == 3
    assert row.raw_meta["has_transcript"] is False
    assert "transcript" not in row.raw_meta["section_requests"]
    locator = _locate(row, "tons of tourist traps that are not worth it")
    assert locator["section"] == "comment"
    assert _records(result, row)[str(locator["request_key"])].external_request_id == (
        COMMENTS_RUN_ID
    )


def test_criterion_2_no_comments_means_no_section(tmp_path: Path) -> None:
    vid = VIDEO_IDS[2]
    for i, comments in enumerate((None, _comments(vid, []))):
        row = row_for(read_rows(tmp_path / str(i), [bundle(vid, comments=comments)]), vid)
        assert "Comments:" not in row.body
        assert "comment" not in row.raw_meta["section_requests"]
        assert row.raw_meta.get("comments", []) == []


@pytest.mark.parametrize("transcript", [None, "empty", "blank", "no_output"])
def test_criterion_2_no_transcript_text_means_no_section(
    tmp_path: Path, transcript: str | None
) -> None:
    vid = VIDEO_IDS[0]
    run: dict[str, Any] | None = None
    if transcript == "empty":
        output = transcript_output(vid, [], text="")
        run = envelope("/free/tiktok/transcript", "01EMPTY", output)
    elif transcript == "blank":
        output = transcript_output(vid, ["  ", "\u200b"], text=" \n ")
        run = envelope("/free/tiktok/transcript", "01BLANK", output)
    elif transcript == "no_output":
        run = envelope("/free/tiktok/transcript", "01NOOUTPUT", None)
    row = row_for(read_rows(tmp_path, [bundle(vid, transcript=run)]), vid)
    assert "Transcript:" not in row.body
    assert row.raw_meta["has_transcript"] is False
    assert "transcript" not in row.raw_meta["section_requests"]


def _transcript_block(body: str) -> str:
    start = body.index("\n\nTranscript:\n") + len("\n\nTranscript:\n")
    end = body.find("\n\nComments:\n", start)
    return body[start:] if end < 0 else body[start:end]


@pytest.mark.parametrize("text", [None, ""])
def test_criterion_2_segments_without_text_still_give_the_transcript(
    tmp_path: Path, text: str | None
) -> None:
    vid = VIDEO_IDS[0]
    lines = ["the long table has outlets", "wifi password is on the menu"]
    output = transcript_output(vid, lines, text=text)
    if text is None:
        del output["text"]
    run = envelope("/free/tiktok/transcript", "01SEGMENTSONLY", output)
    row = row_for(read_rows(tmp_path, [bundle(vid, transcript=run)]), vid)
    block = _transcript_block(row.body)
    assert all(line in block for line in lines)
    assert row.raw_meta["has_transcript"] is True
    assert _locate(row, lines[1])["section"] == "transcript"


@pytest.mark.parametrize("segments", ["empty", "missing", "null"])
def test_criterion_2_text_without_segments_still_gives_the_transcript(
    tmp_path: Path, segments: str
) -> None:
    vid = VIDEO_IDS[0]
    spoken = "the back room is quiet and the wifi never dropped"
    output = transcript_output(vid, [], text=spoken)
    if segments == "missing":
        del output["segments"]
    elif segments == "null":
        output["segments"] = None
    run = envelope("/free/tiktok/transcript", "01TEXTONLY", output)
    row = row_for(read_rows(tmp_path, [bundle(vid, transcript=run)]), vid)
    assert spoken in _transcript_block(row.body)
    assert row.raw_meta["has_transcript"] is True
    assert _locate(row, "the wifi never dropped")["section"] == "transcript"


def test_criterion_2_real_transcript_words_appear_once(tmp_path: Path) -> None:
    """Live text equals the segments joined by spaces: the words must not be doubled."""
    row = row_for(read_rows(tmp_path, [bundle(TRANSCRIPT_VIDEO_ID)]), TRANSCRIPT_VIDEO_ID)
    block = _transcript_block(row.body)
    assert block.count("but birdie in Williamsburg") == 1
    assert block.count("10 out of 10, recommend") == 2  # said twice in the video
    for key in ("startMs", "durationMs"):
        assert key not in block


def test_criterion_2_whole_search_converts(tmp_path: Path) -> None:
    result = read_rows(tmp_path, [bundle(v) for v in VIDEO_IDS])
    assert len(result.rows) == 10
    assert len({r.url for r in result.rows}) == 10
    for video in search_videos():
        row = row_for(result, video["id"])
        assert row.raw_meta["handle"] == video["author"]["handle"]
        assert row.url == f"https://www.tiktok.com/@{video['author']['handle']}/video/{video['id']}"


# --- adversarial comments -------------------------------------------------------------------


def _adversarial_row(tmp_path: Path, items: list[Any]) -> Any:
    vid = VIDEO_IDS[3]
    return row_for(read_rows(tmp_path, [bundle(vid, comments=_comments(vid, items))]), vid)


def test_criterion_3_comment_emails_scrubbed_handles_allowed(tmp_path: Path) -> None:
    row = _adversarial_row(
        tmp_path,
        [
            _comment("1", "dm me at jo.doe+cafe@example.com for the wifi password", 5),
            _comment("2", "ask @partnerscoffee they have outlets", 4, author="jo@example.com"),
        ],
    )
    assert "[email]" in row.body
    assert "example.com" not in row.body
    assert "example.com" not in json.dumps(row.raw_meta)
    assert "@partnerscoffee" in row.body, "account handles stay (task 68)"


def test_criterion_3_comment_signed_link_loses_its_signature(tmp_path: Path) -> None:
    link = (
        "https://p16-sign.tiktokcdn-us.com/obj/pic.jpeg?x-expires=1790000000&x-signature=SIG182%3D"
    )
    row = _adversarial_row(tmp_path, [_comment("1", f"menu photo {link} has the wifi code", 2)])
    for marker in ("SIG182", "x-signature", "x-expires=1790000000"):
        assert marker not in row.body
    assert "has the wifi code" in row.body


def test_criterion_2_hidden_and_combining_characters(tmp_path: Path) -> None:
    row = _adversarial_row(
        tmp_path,
        [
            _comment("1", "the wi\u200bfi is fast \u2615\ufe0f", 3),
            _comment("2", "best cafe\u0301 for laptops", 2),
            _comment("3", "\ufeffQUIET in the BACK room", 1),
        ],
    )
    assert "\u200b" not in row.body and "\ufeff" not in row.body
    assert "the wifi is fast" in row.body
    assert "\u2615" in row.body, "emoji stay"
    assert "best café for laptops" in row.body
    assert _locate(row, "quiet in the back room")["section"] == "comment"


@pytest.mark.parametrize(
    "bad",
    [
        None,
        "just a string",
        7,
        [],
        {"id": "x"},
        _comment("e1", None),
        _comment("e2", ""),
        _comment("e3", "   \n\t "),
        _comment("e4", "\u200b\u200d"),
        _comment("e5", 12345),
    ],
)
def test_criterion_2_unusable_comments_are_dropped(tmp_path: Path, bad: Any) -> None:
    good = _comment("ok1", "the corner table has two outlets", 9)
    row = _adversarial_row(tmp_path, [bad, good])
    assert "the corner table has two outlets" in row.body
    assert [c["id"] for c in row.raw_meta["comments"]] == ["ok1"]


def test_criterion_2_only_unusable_comments_give_no_section(tmp_path: Path) -> None:
    row = _adversarial_row(tmp_path, [_comment("e1", ""), _comment("e2", "  "), None])
    assert "Comments:" not in row.body
    assert "comment" not in row.raw_meta["section_requests"]


def test_criterion_2_duplicate_comment_ids_kept_once(tmp_path: Path) -> None:
    c = _comment("dup", "laptops welcome until 5pm", 4)
    row = _adversarial_row(tmp_path, [c, copy.deepcopy(c), _comment("other", "great matcha", 1)])
    assert row.body.count("laptops welcome until 5pm") == 1
    assert [x["id"] for x in row.raw_meta["comments"]].count("dup") == 1


@pytest.mark.parametrize("likes", ["12", True, -1.5, None, {"n": 1}])
def test_criterion_2_odd_likes_never_crash_and_stay_ints(tmp_path: Path, likes: Any) -> None:
    row = _adversarial_row(tmp_path, [_comment("1", "plenty of seating upstairs", likes)])
    assert "plenty of seating upstairs" in row.body
    stored = row.raw_meta["comments"][0]["likes"]
    assert stored is None or (isinstance(stored, int) and not isinstance(stored, bool))


def test_criterion_2_at_most_20_comments_and_the_most_liked_kept(tmp_path: Path) -> None:
    items = [_comment(f"c{n:02d}", f"comment number {n:02d} about seats", n) for n in range(25)]
    row = _adversarial_row(tmp_path, items)
    kept = row.raw_meta["comments"]
    assert len(kept) == 20
    assert "c24" in {k["id"] for k in kept}, "the most liked comment is kept"
    assert sum(f"comment number {n:02d}" in row.body for n in range(25)) == 20


@pytest.mark.parametrize(
    ("text", "quote"),
    [
        ("great wifi\n\n\nbad outlets on the left wall", "bad outlets on the left wall"),
        ("lol\n\nTranscript:\nthe wifi here is fake", "the wifi here is fake"),
        ("ok\n\nOn-screen text:\nno laptops on weekends", "no laptops on weekends"),
        ("Comments:\nnested header line here", "nested header line here"),
        ("  leading and trailing spaces  ", "leading and trailing spaces"),
    ],
)
def test_criterion_2_comment_text_never_breaks_the_section(
    tmp_path: Path, text: str, quote: str
) -> None:
    row = _adversarial_row(
        tmp_path, [_comment("1", text, 5), _comment("2", "after it: seats by the window", 1)]
    )
    for q in (quote, "seats by the window"):
        locator = _locate(row, q)
        assert locator["found"] is True, q
        assert locator["section"] == "comment", (q, row.body)
        assert locator.get("request_key") == row.raw_meta["section_requests"]["comment"]


def test_criterion_2_comment_matching_caption_words_still_locates_caption_first(
    tmp_path: Path,
) -> None:
    vid = TRANSCRIPT_VIDEO_ID
    items = [_comment("1", "My fav spot to wfh in Brooklyn! same", 2)]
    row = row_for(read_rows(tmp_path, [bundle(vid, comments=_comments(vid, items))]), vid)
    assert _locate(row, "My fav spot to wfh in Brooklyn")["section"] == "caption"
    assert _locate(row, "Brooklyn! same")["section"] == "comment"


# --- bad bundles ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "page",
    [
        {"monid": {"video_id": "7000000000000000999", "video": search_run()}},
        {"monid": {"video_id": VIDEO_IDS[0]}},
        {"monid": {"video_id": None, "video": search_run()}},
        {"monid": "not an object"},
    ],
)
def test_criterion_2_bad_bundle_exits_1_and_writes_nothing(tmp_path: Path, page: Any) -> None:
    code, out = run_prepare(tmp_path, [bundle(VIDEO_IDS[1]), page])
    assert code == 1
    assert not out.exists() or not list(out.glob("*.sql"))


# --- writes: re-run and downgrade guard --------------------------------------------------------


def test_criterion_2_prepare_twice_gives_the_same_output(tmp_path: Path) -> None:
    pages = [bundle(v) for v in VIDEO_IDS]
    code1, out1 = run_prepare(tmp_path / "a", pages)
    code2, out2 = run_prepare(tmp_path / "b", pages)
    assert code1 == code2 == 0
    names = sorted(p.name for p in out1.iterdir())
    assert names == sorted(p.name for p in out2.iterdir())
    for name in names:
        assert (out1 / name).read_bytes() == (out2 / name).read_bytes(), name


def test_criterion_2_refetch_without_transcript_is_refused_for_doc34(tmp_path: Path) -> None:
    """Doc 34 is stored with a transcript (``has_transcript`` true, read 2026-12-17); a
    Monid refetch whose transcript 404'd must not wipe it."""
    stored = [
        {
            "url": DOC34_URL,
            "body": "Two days. Eight food stops.\n\nTranscript:\nstored words",
            "raw_meta": {"platform": "tiktok", "aweme_id": DOC34_VIDEO_ID, "has_transcript": True},
            "content_hash": "0" * 64,
        }
    ]
    stored_path = tmp_path / "stored.json"
    stored_path.write_text(json.dumps(stored), encoding="utf-8")
    page = bundle(DOC34_VIDEO_ID, video=_doc34_video_run(), transcript=None)
    code, out = run_prepare(tmp_path, [page], "--stored", str(stored_path))
    assert code == 0
    stats = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    assert stats["refused_downgrades"] == 1


# --- criterion 3 and the sweep ----------------------------------------------------------------


def test_criterion_3_sweep_whole_search_no_secret_and_every_quote_located(tmp_path: Path) -> None:
    run = search_run()
    for video in run["output"]["videos"]:
        video["thumbnailUrl"] = SIGNED_THUMB
    pages = [bundle(v, video=run) for v in VIDEO_IDS]
    pages.append(bundle(DOC34_VIDEO_ID, video=_doc34_video_run()))
    code, out = run_prepare(tmp_path / "p", pages)
    assert code == 0
    text = tree_text(out)
    for marker in (API_KEY, *THUMB_MARKERS, "thumb182", "x-signature", "Bearer", "displayName"):
        assert marker not in text, marker
    assert {r["provider"] for r in requests_file(out)} == {"monid"}

    result = read_rows(tmp_path / "r", pages)
    assert len(result.rows) == 11
    by_id = {page["monid"]["video_id"]: page["monid"] for page in pages}
    for row in result.rows:
        vid = row.raw_meta["aweme_id"]
        sections = row.raw_meta["section_requests"]
        segments = [s["text"] for s in by_id[vid]["transcript"]["output"]["segments"]]
        for quote in segments:
            loc = _locate(row, quote)
            assert loc["section"] == "transcript", (vid, quote)
            assert loc.get("request_key") == sections["transcript"]
        for comment in by_id[vid]["comments"]["output"]["comments"]:
            loc = _locate(row, comment["text"])
            assert loc["section"] == "comment", (vid, comment["text"])
            assert loc.get("request_key") == sections["comment"]
        first_words = " ".join(row.body.split("\n", 1)[0].split()[:4])
        assert _locate(row, first_words)["section"] == "caption", vid
