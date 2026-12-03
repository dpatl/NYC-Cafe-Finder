"""Acceptance tests for task 48: TikTok transcripts from subtitle and text-to-speech fields.

Task criteria:

1. ``from_tiktok`` appends TTS text to the body under the ``Transcript:`` section when
   present (fixture).
2. A documented decision on WebVTT fetching.
3. All checks pass.

The orchestrator also asked for the WebVTT path to be pinned (parse, pick the caption
track, fetch without failing, never download video), so these tests assume the
decision in criterion 2 is "fetch the auto-caption WebVTT, as text only". If the
implementer documents a "do not fetch" decision instead, the ``webvtt`` and
``caption_transcript`` tests are the ones to revisit with the orchestrator.

Interface pinned here (new names; nothing in the spec fixes them):

``pipeline.harvest.tiktok``
    ``tts_text(item) -> str | None``: every non-blank
    ``content_model.standard_biz.tts_voice_info.tts_voice_reuse_params[].text_str``, in
    order; None when there is none.
    ``caption_url(item) -> str | None``: the signed WebVTT url from
    ``video.cla_info.caption_infos[]`` (``url``, else ``url_list[0]``), choosing an
    English track (``language_code`` / ``lang`` ``eng-US``, ``en``, ``en-GB``...), else
    the track in ``cla_info.original_language_info.language_code`` (the default
    language), else the first track with a url.
    ``caption_transcript(item, *, http_get, now) -> result`` with ``.text`` and
    ``.reason``: no caption track, or a track whose ``expire`` (epoch seconds) is not
    after ``now``, is not fetched and gives ``text=None`` with a reason; otherwise the
    chosen url is fetched with ``fetch_caption_text``.
    ``from_tiktok(item, transcript, creator_ids, keep_names=())``: unchanged call shape;
    the TTS text is read from ``item`` and goes under the one ``Transcript:`` section.

``pipeline.harvest.webvtt``
    ``vtt_to_text(text) -> str``: plain text of a WebVTT file; ``""`` for an empty file
    or a body that is not WebVTT (an expired link's XML error page).
    ``fetch_caption_text(url, *, http_get) -> result`` with ``.text: str | None`` and
    ``.reason: str | None``; never raises for HTTP errors, request exceptions or a
    non-WebVTT body, and never fetches a video file.

``http_get(url, headers, timeout) -> (status, body_bytes)``, called by position or
keyword. Fixtures are invented and in the shape of a scrapecreators ``tiktok/video``
response; nothing here touches the network.
"""

from __future__ import annotations

import copy
import json
import socket
import subprocess
import sys
import urllib.error
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

import pytest

from tests.harvest_support import load_json, load_text, module, sha256_hex
from tests.load_prep_support import all_literals

REPO_ROOT = Path(__file__).resolve().parent.parent
CREATORS = {"wheretoworknyc": 11}

TTS_1 = "This Greenpoint spot has outlets along the back wall."
TTS_2 = "Wifi is fast and nobody rushes you."

EN_URL = (
    "https://v16-webapp.tiktok.com/invented48/en.vtt?x-expires=1792007200&x-signature=ENSIGINVENTED"
)
ZH_URL = (
    "https://v16-webapp.tiktok.com/invented48/zh.vtt?x-expires=1792007200&x-signature=ZHSIGINVENTED"
)
EXPIRE = 1792007200
FRESH_NOW = 1792000100.0
EXPIRED_NOW = 1792010000.0

EXPECTED_EN_TEXT = (
    "this Greenpoint spot has outlets along the back wall "
    "wifi is fast & nobody rushes you it's so good lattes are six dollars it's so good"
)

EXPIRED_XML = (
    b'<?xml version="1.0" encoding="UTF-8"?>\n<Error><Code>AccessDenied</Code>'
    b"<Message>Request has expired</Message></Error>"
)


# --- helpers ---------------------------------------------------------------------------


def tiktok() -> Any:
    return module("pipeline.harvest.tiktok")


def webvtt() -> Any:
    return module("pipeline.harvest.webvtt")


def _response() -> Any:
    return load_json("tiktok_video_captions.json")


def _item() -> Any:
    return _response()["aweme_detail"]


def _no_tts_item() -> Any:
    item = _item()
    del item["content_model"]
    return item


def _vtt() -> str:
    return load_text("tiktok_captions_en.vtt")


def _flat(text: str) -> str:
    return " ".join(text.split())


def _track(code: str, url: str) -> dict[str, Any]:
    return {"caption_format": "webvtt", "language_code": code, "lang": code, "url": url}


def _with_tracks(tracks: list[dict[str, Any]], original: str | None = None) -> Any:
    item = _item()
    cla = item["video"]["cla_info"]
    cla["caption_infos"] = tracks
    if original is None:
        cla.pop("original_language_info", None)
    else:
        cla["original_language_info"] = {"language_code": original, "lang": original}
    return item


def _video_urls(item: Any) -> list[str]:
    video = item["video"]
    urls = list(video["play_addr"]["url_list"]) + list(video["download_addr"]["url_list"])
    for rate in video["bit_rate"]:
        urls += rate["play_addr"]["url_list"]
    urls += video["cover"]["url_list"]
    return urls


class FakeGet:
    """Scripted ``http_get``; records every url it is asked for."""

    def __init__(self, responses: list[Any]) -> None:
        self.responses = list(responses)
        self.urls: list[str] = []

    def __call__(self, *args: Any, **kwargs: Any) -> tuple[int, bytes]:
        url = args[0] if args else kwargs["url"]
        self.urls.append(str(url))
        if not self.responses:
            raise AssertionError(f"unexpected extra request to {url}")
        nxt = self.responses.pop(0)
        if isinstance(nxt, BaseException):
            raise nxt
        status, body = nxt
        return int(status), bytes(body)


def _block_network(monkeypatch: pytest.MonkeyPatch) -> None:
    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket.socket, "connect_ex", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    monkeypatch.setattr(socket, "getaddrinfo", _blocked)
    monkeypatch.setattr(urllib.request, "urlopen", _blocked)


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    _block_network(monkeypatch)


def _from_tiktok(item: Any, transcript: str | None = None) -> Any:
    return tiktok().from_tiktok(item, transcript, CREATORS)


# --- criterion 1: TTS text under the Transcript section --------------------------------


def test_task48_criterion_1_tts_text_appended_under_transcript_section() -> None:
    # Task 78 (follow-up (d)): sticker (TTS) text has its own ``On-screen text:`` section,
    # and a sticker-only post has no ``Transcript:`` block. The name is kept for history.
    row = _from_tiktok(_item())
    body = row.body
    assert "Transcript:" not in body
    assert "On-screen text:" in body
    caption = "Quiet laptop cafe in Greenpoint with big tables"
    assert body.index(caption) < body.index("On-screen text:")
    assert body.index("On-screen text:") < body.index(TTS_1) < body.index(TTS_2)


def test_task48_criterion_1_tts_counts_as_transcript_in_raw_meta() -> None:
    assert _from_tiktok(_item()).raw_meta["has_transcript"] is True
    assert _from_tiktok(_no_tts_item()).raw_meta["has_transcript"] is False


def test_task48_criterion_1_no_tts_and_no_transcript_gives_no_section() -> None:
    row = _from_tiktok(_no_tts_item())
    assert "Transcript:" not in row.body
    assert row.body == "Quiet laptop cafe in Greenpoint with big tables #nyccafes"


def test_task48_criterion_1_user_videos_items_without_tts_are_unchanged() -> None:
    # Items from the task 32 fixture carry no content_model: their bodies must not move.
    for item in load_json("tiktok_user_videos.json")["aweme_list"]:
        row = tiktok().from_tiktok(item, None, CREATORS)
        assert "Transcript:" not in row.body


def test_task48_criterion_1_given_transcript_and_tts_share_one_section() -> None:
    spoken = "first stop has outlets under every table"
    body = _from_tiktok(_item(), spoken).body
    assert body.count("Transcript:") == 1
    start = body.index("Transcript:")
    assert start < body.index(spoken)
    assert start < body.index(TTS_1)
    assert start < body.index(TTS_2)


def test_task48_criterion_1_tts_already_in_transcript_is_not_repeated() -> None:
    # Auto-captions of a TTS voice transcribe the same words; keep them once.
    body = _from_tiktok(_item(), f"{TTS_1}\n{TTS_2}").body
    assert body.count(TTS_1) == 1
    assert body.count(TTS_2) == 1


def test_task48_criterion_1_tts_text_goes_through_social_scrubber() -> None:
    item = _item()
    params = item["content_model"]["standard_biz"]["tts_voice_info"]["tts_voice_reuse_params"]
    params[0]["text_str"] = "Book a table via hello.owner@example.com  ask @latte_loop"
    body = _from_tiktok(item).body
    assert "hello.owner@example.com" not in body
    assert "[email]" in body
    assert "" not in body  # private-use character stripped
    assert "@latte_loop" in body  # accounts stay visible since task 68


def test_task48_criterion_1_tts_body_hash_is_stable_and_tracks_tts() -> None:
    a = _from_tiktok(_item())
    b = _from_tiktok(_item())
    assert a == b
    assert a.content_hash == sha256_hex(a.body)
    item = _item()
    params = item["content_model"]["standard_biz"]["tts_voice_info"]["tts_voice_reuse_params"]
    params[1]["text_str"] = "Wifi is slow on weekends."
    assert _from_tiktok(item).content_hash != a.content_hash


def test_task48_criterion_1_prepare_reads_tts_from_a_tiktok_video_response(
    tmp_path: Path,
) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    (raw / "video.json").write_text(json.dumps(_response()), encoding="utf-8")
    creators = tmp_path / "creators.json"
    creators.write_text(
        json.dumps([{"id": 11, "tiktok_handle": "wheretoworknyc", "instagram_handle": None}]),
        encoding="utf-8",
    )
    cafes = tmp_path / "cafes.json"
    cafes.write_text("null", encoding="utf-8")
    out = tmp_path / "out"
    args = ["--kind", "tiktok", "--raw", str(raw), "--creators", str(creators)]
    args += ["--out", str(out), "--cafes", str(cafes)]
    result = subprocess.run(
        [sys.executable, "-m", "pipeline.harvest.prepare", *args],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )
    assert result.returncode == 0, result.stderr
    sql = [f.read_text(encoding="utf-8") for f in sorted(out.glob("*.sql"))]
    # Task 78: sticker-only text lands under ``On-screen text:``, with no ``Transcript:``.
    bodies = [lit for lit in all_literals(sql) if "On-screen text:" in lit]
    assert len(bodies) == 1
    assert "Transcript:" not in bodies[0]
    assert TTS_1 in bodies[0] and TTS_2 in bodies[0]
    assert "x-signature" not in "\n".join(sql)


# --- field extraction: TTS text and caption track -------------------------------------


def test_task48_extraction_tts_text_joins_reuse_params_in_order() -> None:
    text = tiktok().tts_text(_item())
    assert isinstance(text, str)
    assert TTS_1 in text and TTS_2 in text
    assert text.index(TTS_1) < text.index(TTS_2)


def test_task48_extraction_tts_text_skips_blank_entries() -> None:
    item = _item()
    params = item["content_model"]["standard_biz"]["tts_voice_info"]["tts_voice_reuse_params"]
    params.insert(0, {"text_str": "   "})
    params.append({"voice_type": "en_us_001"})
    params.append({"text_str": None})
    assert _flat(tiktok().tts_text(item)) == f"{TTS_1} {TTS_2}"


@pytest.mark.parametrize(
    "mutate",
    [
        lambda i: i.pop("content_model"),
        lambda i: i["content_model"].pop("standard_biz"),
        lambda i: i["content_model"]["standard_biz"].update({"tts_voice_info": None}),
        lambda i: i["content_model"]["standard_biz"]["tts_voice_info"].update(
            {"tts_voice_reuse_params": []}
        ),
        lambda i: i["content_model"]["standard_biz"]["tts_voice_info"].update(
            {"tts_voice_reuse_params": [{"text_str": ""}]}
        ),
        lambda i: i.update({"content_model": "not a mapping"}),
    ],
    ids=["no_content_model", "no_standard_biz", "null_info", "empty_params", "blank", "bad"],
)
def test_task48_extraction_tts_text_is_none_when_absent(mutate: Callable[[Any], Any]) -> None:
    item = _item()
    mutate(item)
    assert tiktok().tts_text(item) is None


def test_task48_extraction_caption_url_prefers_english_track() -> None:
    assert tiktok().caption_url(_item()) == EN_URL


@pytest.mark.parametrize("code", ["eng-US", "en", "en-GB", "eng-GB"])
def test_task48_extraction_caption_url_recognises_english_codes(code: str) -> None:
    item = _with_tracks(
        [
            _track("spa-ES", "https://cdn.invalid/es.vtt"),
            _track(code, "https://cdn.invalid/en.vtt"),
        ],
        original="spa-ES",
    )
    assert tiktok().caption_url(item) == "https://cdn.invalid/en.vtt"


def test_task48_extraction_caption_url_falls_back_to_default_language() -> None:
    item = _with_tracks(
        [
            _track("spa-ES", "https://cdn.invalid/es.vtt"),
            _track("fra-FR", "https://cdn.invalid/fr.vtt"),
        ],
        original="fra-FR",
    )
    assert tiktok().caption_url(item) == "https://cdn.invalid/fr.vtt"


def test_task48_extraction_caption_url_takes_first_track_without_english_or_default() -> None:
    item = _with_tracks(
        [
            _track("spa-ES", "https://cdn.invalid/es.vtt"),
            _track("fra-FR", "https://cdn.invalid/fr.vtt"),
        ]
    )
    assert tiktok().caption_url(item) == "https://cdn.invalid/es.vtt"


def test_task48_extraction_caption_url_uses_url_list_when_url_is_blank() -> None:
    track = _track("eng-US", "")
    track["url_list"] = ["https://cdn.invalid/en-list.vtt"]
    item = _with_tracks([track])
    assert tiktok().caption_url(item) == "https://cdn.invalid/en-list.vtt"


@pytest.mark.parametrize(
    "mutate",
    [
        lambda i: i["video"].pop("cla_info"),
        lambda i: i["video"]["cla_info"].update({"caption_infos": []}),
        lambda i: i["video"]["cla_info"].update({"caption_infos": None}),
        lambda i: i["video"]["cla_info"].update(
            {"caption_infos": [{"language_code": "eng-US", "url": "", "url_list": []}]}
        ),
        lambda i: i.pop("video"),
    ],
    ids=["no_cla_info", "empty", "null", "no_url", "no_video"],
)
def test_task48_extraction_caption_url_is_none_without_a_track(
    mutate: Callable[[Any], Any],
) -> None:
    item = _item()
    mutate(item)
    assert tiktok().caption_url(item) is None


def test_task48_extraction_photo_post_has_no_tts_or_caption() -> None:
    photo = load_json("tiktok_user_videos.json")["aweme_list"][0]
    assert tiktok().tts_text(photo) is None
    assert tiktok().caption_url(photo) is None


def test_task48_signed_urls_never_reach_the_document() -> None:
    item = _item()
    row = _from_tiktok(item, webvtt().vtt_to_text(_vtt()))
    stored = row.body + json.dumps(row.raw_meta) + (row.title or "")
    for url in [EN_URL, ZH_URL, *_video_urls(item)]:
        assert url not in stored
    for marker in ("x-signature", "SIGINVENTED", "tiktokcdn", ".vtt", ".mp4"):
        assert marker not in stored


# --- WebVTT parsing to plain text ------------------------------------------------------


def test_task48_webvtt_fixture_parses_to_spoken_text() -> None:
    assert _flat(webvtt().vtt_to_text(_vtt())) == EXPECTED_EN_TEXT


def test_task48_webvtt_strips_header_timestamps_cue_ids_and_blocks() -> None:
    text = webvtt().vtt_to_text(_vtt())
    for leftover in ("WEBVTT", "-->", "00:00", "align:", "position:", "Kind:", "Language:"):
        assert leftover not in text
    for leftover in ("NOTE", "invented auto-caption", "STYLE", "::cue", "intro-cue"):
        assert leftover not in text
    assert not any(line.strip().isdigit() for line in text.splitlines())


def test_task48_webvtt_strips_tags_and_decodes_entities() -> None:
    text = webvtt().vtt_to_text(_vtt())
    for tag in ("<", ">", "c.colorE5E5E5", "Narrator", "</b>"):
        assert tag not in text
    assert "&amp;" not in text
    assert "fast & nobody" in text


def test_task48_webvtt_dedupes_rolling_captions() -> None:
    text = _flat(webvtt().vtt_to_text(_vtt()))
    assert text.count("this Greenpoint spot") == 1
    assert text.count("has outlets along the back wall") == 1
    assert text.count("wifi is fast & nobody rushes you") == 1


def test_task48_webvtt_keeps_a_phrase_repeated_later() -> None:
    # Only overlap with the cue just before is rolling; a later repeat was said twice.
    assert _flat(webvtt().vtt_to_text(_vtt())).count("it's so good") == 2


def test_task48_webvtt_handles_bom_and_crlf() -> None:
    raw = "﻿" + _vtt().replace("\n", "\r\n")
    assert _flat(webvtt().vtt_to_text(raw)) == EXPECTED_EN_TEXT


def test_task48_webvtt_simple_cues_without_ids() -> None:
    vtt = (
        "WEBVTT\n\n00:01.000 --> 00:02.500\nbest cold brew\n\n"
        "00:02.500 --> 00:04.000\nin Bushwick\n"
    )
    assert _flat(webvtt().vtt_to_text(vtt)) == "best cold brew in Bushwick"


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   \n",
        "WEBVTT\n",
        "WEBVTT\n\nNOTE nothing said\n",
        "WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n\n",
        EXPIRED_XML.decode("utf-8"),
        "<html><body><h1>403 Forbidden</h1></body></html>",
    ],
    ids=["empty", "blank", "header_only", "note_only", "empty_cue", "expired_xml", "html_403"],
)
def test_task48_webvtt_empty_or_expired_response_gives_empty_text(raw: str) -> None:
    assert webvtt().vtt_to_text(raw) == ""


# --- failure handling: fetch never fatal, records why ----------------------------------


def test_task48_fetch_ok_returns_text_and_no_reason() -> None:
    get = FakeGet([(200, _vtt().encode("utf-8"))])
    result = webvtt().fetch_caption_text(EN_URL, http_get=get)
    assert _flat(result.text) == EXPECTED_EN_TEXT
    assert result.reason is None
    assert get.urls == [EN_URL]


@pytest.mark.parametrize("status", [403, 404, 410, 500])
def test_task48_fetch_http_error_is_not_fatal_and_names_status(status: int) -> None:
    get = FakeGet([(status, b"<Error>AccessDenied SECRETBODY</Error>")])
    result = webvtt().fetch_caption_text(EN_URL, http_get=get)
    assert result.text is None
    assert isinstance(result.reason, str) and str(status) in result.reason
    assert "SECRETBODY" not in result.reason


def test_task48_fetch_expired_link_body_is_not_fatal() -> None:
    # Some CDNs answer an expired signature with 200 and an XML error page.
    result = webvtt().fetch_caption_text(EN_URL, http_get=FakeGet([(200, EXPIRED_XML)]))
    assert result.text is None
    assert isinstance(result.reason, str) and result.reason


@pytest.mark.parametrize("body", [b"", b"WEBVTT\n\n"], ids=["empty", "header_only"])
def test_task48_fetch_empty_captions_is_not_fatal(body: bytes) -> None:
    result = webvtt().fetch_caption_text(EN_URL, http_get=FakeGet([(200, body)]))
    assert result.text is None
    assert isinstance(result.reason, str) and result.reason


@pytest.mark.parametrize(
    "error",
    [urllib.error.URLError("refused"), TimeoutError("timed out"), ConnectionResetError()],
    ids=["URLError", "TimeoutError", "ConnectionResetError"],
)
def test_task48_fetch_request_exception_is_not_fatal_and_names_type(error: Exception) -> None:
    result = webvtt().fetch_caption_text(EN_URL, http_get=FakeGet([error]))
    assert result.text is None
    assert isinstance(result.reason, str) and type(error).__name__ in result.reason


def test_task48_fetch_reason_never_holds_the_signed_url() -> None:
    for response in [(403, b""), (200, EXPIRED_XML), urllib.error.URLError(EN_URL)]:
        result = webvtt().fetch_caption_text(EN_URL, http_get=FakeGet([response]))
        assert "ENSIGINVENTED" not in (result.reason or "")
        assert "x-signature" not in (result.reason or "")


def test_task48_caption_transcript_fetches_english_track_when_fresh() -> None:
    get = FakeGet([(200, _vtt().encode("utf-8"))])
    result = tiktok().caption_transcript(_item(), http_get=get, now=FRESH_NOW)
    assert get.urls == [EN_URL]
    assert _flat(result.text) == EXPECTED_EN_TEXT
    assert result.reason is None


def test_task48_caption_transcript_skips_expired_link_without_fetching() -> None:
    get = FakeGet([])
    result = tiktok().caption_transcript(_item(), http_get=get, now=EXPIRED_NOW)
    assert get.urls == []
    assert result.text is None
    assert isinstance(result.reason, str) and "expire" in result.reason.lower()


def test_task48_caption_transcript_expiry_boundary_counts_as_expired() -> None:
    get = FakeGet([])
    result = tiktok().caption_transcript(_item(), http_get=get, now=float(EXPIRE))
    assert get.urls == []
    assert result.text is None


def test_task48_caption_transcript_403_is_recorded_not_raised() -> None:
    get = FakeGet([(403, b"")])
    result = tiktok().caption_transcript(_item(), http_get=get, now=FRESH_NOW)
    assert result.text is None
    assert "403" in result.reason


def test_task48_caption_transcript_without_track_records_why() -> None:
    item = _item()
    item["video"].pop("cla_info")
    get = FakeGet([])
    result = tiktok().caption_transcript(item, http_get=get, now=FRESH_NOW)
    assert get.urls == []
    assert result.text is None
    assert isinstance(result.reason, str) and result.reason


def test_task48_failed_caption_fetch_still_yields_a_document_with_tts() -> None:
    item = _item()
    result = tiktok().caption_transcript(item, http_get=FakeGet([(403, b"")]), now=FRESH_NOW)
    row = _from_tiktok(item, result.text)
    assert row.url == "https://www.tiktok.com/@wheretoworknyc/video/7714000000000000048"
    assert TTS_1 in row.body
    assert row.raw_meta["has_transcript"] is True


def test_task48_parsed_captions_join_the_transcript_section_scrubbed() -> None:
    vtt = _vtt().replace("lattes are six dollars", "email crew@example.org for events")
    spoken = webvtt().vtt_to_text(vtt)
    body = _from_tiktok(_no_tts_item(), spoken).body
    assert body.count("Transcript:") == 1
    assert body.index("Transcript:") < body.index("has outlets along the back wall")
    assert "crew@example.org" not in body and "[email]" in body


# --- no video download -----------------------------------------------------------------


def test_task48_no_video_download_caption_transcript_fetches_only_the_caption() -> None:
    item = _item()
    get = FakeGet([(200, _vtt().encode("utf-8"))])
    tiktok().caption_transcript(item, http_get=get, now=FRESH_NOW)
    assert get.urls == [EN_URL]
    for url in _video_urls(item):
        assert url not in get.urls


@pytest.mark.parametrize(
    "url",
    [
        "https://v16-webapp-prime.us.tiktok.com/video/tos/invented48/play.mp4?x-signature=A",
        "https://v19.tiktokcdn-us.com/invented48/download.MP4",
        "https://cdn.invalid/clip.mov",
        "https://cdn.invalid/clip.webm?x=1",
        "https://cdn.invalid/clip.m4v",
    ],
)
def test_task48_no_video_download_fetch_refuses_video_urls(url: str) -> None:
    get = FakeGet([])
    result = webvtt().fetch_caption_text(url, http_get=get)
    assert get.urls == []
    assert result.text is None
    assert isinstance(result.reason, str) and result.reason


def test_task48_no_video_download_mp4_bytes_are_not_kept_as_text() -> None:
    mp4 = b"\x00\x00\x00\x20ftypisom\x00\x00\x02\x00isomiso2avc1mp41" + b"\x00" * 64
    result = webvtt().fetch_caption_text(EN_URL, http_get=FakeGet([(200, mp4)]))
    assert result.text is None
    assert isinstance(result.reason, str) and result.reason


def test_task48_no_video_download_conversion_and_extraction_are_offline() -> None:
    # The autouse fixture makes any socket or urlopen call fail the test.
    item = _item()
    before = copy.deepcopy(item)
    tiktok().tts_text(item)
    tiktok().caption_url(item)
    _from_tiktok(item)
    assert item == before


def test_task48_no_video_download_harvest_code_never_reads_video_addresses() -> None:
    harvest = REPO_ROOT / "pipeline" / "harvest"
    for path in sorted(harvest.glob("*.py")):
        source = path.read_text(encoding="utf-8")
        for key in ("play_addr", "download_addr", "bit_rate", "yt-dlp", "yt_dlp"):
            assert key not in source, f"{path.name} mentions {key}"


# --- criterion 2: documented decision --------------------------------------------------


def test_task48_criterion_2_tiktok_module_documents_tts_and_webvtt_decision() -> None:
    doc = (tiktok().__doc__ or "").lower()
    assert "tts" in doc or "text-to-speech" in doc
    assert "webvtt" in doc
    assert "webvtt" in (webvtt().__doc__ or "").lower()
