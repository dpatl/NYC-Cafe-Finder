"""Task 48 implementation tests: the live ``tiktok/video`` shapes seen in the
2026-12-02 probe and the ``pipeline.harvest.captions`` wiring. Offline; values invented."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from pipeline.harvest import captions, tiktok
from tests.harvest_support import load_json, load_text

CREATORS = {"wheretoworknyc": 11}
FRESH_NOW = 1792000100.0


def _response() -> Any:
    return load_json("tiktok_video_captions.json")


def _live_shape() -> Any:
    """Probe shape: one track, ``language_code`` ``en`` with ``lang`` ``eng-US``, an
    extension-less url mentioning ``video_mp4``, TTS params sent as an empty string."""
    page = _response()
    item = page["aweme_detail"]
    track = item["video"]["cla_info"]["caption_infos"][1]
    track["language_code"] = "en"
    track["url"] = "https://v16-cla.cdn.invalid/abc/video/tos/x/?mime_type=video_mp4&l=1"
    track["url_list"] = [track["url"]]
    item["video"]["cla_info"]["caption_infos"] = [track]
    item["video"]["cla_info"]["original_language_info"] = {"language_code": "en"}
    tts = item["content_model"]["standard_biz"]["tts_voice_info"]
    tts["tts_voice_reuse_params"] = ""
    tts["tts_voice_attr"] = "[]"
    return page


class Get:
    def __init__(self, status: int, body: bytes) -> None:
        self.status, self.body, self.urls = status, body, list[str]()

    def __call__(self, url: str, headers: Any, timeout: float) -> tuple[int, bytes]:
        self.urls.append(url)
        return self.status, self.body


def test_empty_string_tts_params_mean_no_tts() -> None:
    assert tiktok.tts_text(_live_shape()["aweme_detail"]) is None


def test_json_string_tts_params_are_read() -> None:
    item = _response()["aweme_detail"]
    tts = item["content_model"]["standard_biz"]["tts_voice_info"]
    tts["tts_voice_reuse_params"] = json.dumps([{"text_str": "Outlets by the window."}])
    assert tiktok.tts_text(item) == "Outlets by the window."
    tts["tts_voice_reuse_params"] = "{not json"
    assert tiktok.tts_text(item) is None


def test_live_caption_url_without_extension_is_fetched() -> None:
    item = _live_shape()["aweme_detail"]
    get = Get(200, load_text("tiktok_captions_en.vtt").encode())
    result = tiktok.caption_transcript(item, http_get=get, now=FRESH_NOW)
    assert get.urls == [tiktok.caption_url(item)]
    assert result.text and "has outlets along the back wall" in result.text


def test_captions_from_tts_voice_are_not_repeated() -> None:
    body = tiktok.from_tiktok(
        _response()["aweme_detail"],
        "this Greenpoint spot has outlets along the back wall\nwifi is fast and nobody rushes you",
        CREATORS,
    ).body
    assert "This Greenpoint spot" not in body
    assert "Wifi is fast and nobody rushes you." not in body


def test_add_caption_transcripts_writes_text_and_keeps_existing() -> None:
    page = _response()
    get = Get(200, load_text("tiktok_captions_en.vtt").encode())
    outcome = tiktok.add_caption_transcripts(page, http_get=get, now=FRESH_NOW)
    assert outcome == {"7714000000000000048": "ok"}
    assert "back wall" in page["transcripts"]["7714000000000000048"]
    again = tiktok.add_caption_transcripts(page, http_get=Get(500, b""), now=FRESH_NOW)
    assert again == {"7714000000000000048": "already has a transcript"}


def test_add_caption_transcripts_records_failure_without_url() -> None:
    page = _response()
    outcome = tiktok.add_caption_transcripts(page, http_get=Get(403, b""), now=FRESH_NOW)
    assert outcome == {"7714000000000000048": "http 403"}
    assert "transcripts" not in page


def test_cli_adds_transcripts_to_the_file(tmp_path: Path, capsys: Any) -> None:
    path = tmp_path / "video.json"
    path.write_text(json.dumps(_response()), encoding="utf-8")
    get = Get(200, load_text("tiktok_captions_en.vtt").encode())
    assert captions.main([str(path)], http_get=get, clock=lambda: FRESH_NOW) == 0
    summary = json.loads(capsys.readouterr().out)
    assert summary == {"fetched": 1, "files": 1, "not_fetched": {}, "posts": 1}
    saved = json.loads(path.read_text(encoding="utf-8"))
    row = tiktok.from_tiktok(
        saved["aweme_detail"], saved["transcripts"]["7714000000000000048"], CREATORS
    )
    assert "wifi is fast & nobody rushes you" in row.body
    assert "x-signature" not in row.body + json.dumps(row.raw_meta)


def test_cli_usage_and_invalid_input(tmp_path: Path) -> None:
    assert captions.main([]) == 2
    assert captions.main([str(tmp_path / "missing.json")]) == 2
    bad = tmp_path / "bad.json"
    bad.write_text("[1]", encoding="utf-8")
    assert captions.main([str(bad)]) == 1
