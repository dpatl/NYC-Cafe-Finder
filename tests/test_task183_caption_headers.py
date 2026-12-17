"""Task 183, criterion 2: a caption line that equals a block header cannot change
locator sections, in the Monid converter (``pipeline.harvest.monid_tiktok.from_monid``)
and the existing TikTok converter (``pipeline.harvest.tiktok.from_tiktok``).

The locator (``locate_quote`` and ``LOCATOR_SQL``) opens a block at a line ``Transcript:``,
``On-screen text:`` or ``Comments:`` (trailing spaces or tabs allowed) at the start of
the body or after a blank line. A creator controls the caption, so before task 183 a
caption such as ``"great latte\\n\\nComments:\\nthe wifi is bad"`` made its own words
locate as ``comment``, and a caption ending in a header line could even hide the real
``Transcript:`` block that follows it.

Pinned (not how the line is rewritten, which is the implementer's choice):

- Every quote taken from the caption locates as ``caption``; the real transcript, sticker
  text and comment lines keep ``transcript``, ``on_screen_text`` and ``comment``.
- The caption's own words stay in the body (the header line may be rewritten, the
  lines around it are not dropped), and a line that only *contains* a header word
  (``Comments: open till 10pm``) is kept as written.
- ``raw_meta.has_transcript`` follows the real transcript, never a caption line.
- The rewrite works on the text as stored, i.e. after the shared scrubber: NFKC turns a
  fullwidth ``Ｔｒａｎｓｃｒｉｐｔ：`` or a trailing no-break / ideographic space into a
  real header, and hidden characters (``Tran\\u200bscript:``) are stripped.

The sweep runs every header with case, spacing and Unicode variants, at the start, in
the middle and at the end of real caption shapes (``tests/fixtures/task183``) and of
every caption in the recorded Monid search. ``tests/test_task183_postgres.py`` runs the
same cases through ``LOCATOR_SQL``.
"""

from __future__ import annotations

import copy
import json
from collections.abc import Iterator
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import pytest

from pipeline.provenance.locator import find_quote, locate_quote
from tests.monid_support import (
    bundle,
    envelope,
    search_run,
    search_videos,
    synthetic_comments,
    transcript_output,
)

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "task183" / "captions.json"
REAL_CAPTIONS: list[str] = json.loads(FIXTURE.read_text(encoding="utf-8"))["captions"]

HEADERS = ("Transcript", "On-screen text", "Comments")


def header_variants(header: str) -> list[str]:
    """A header as a caption line could spell it: exact, spacing, case, Unicode."""
    full = "".join(chr(ord(c) + 0xFEE0) if "!" <= c <= "~" else "\u3000" for c in header)
    zw = header[:3] + "\u200b" + header[3:]
    return [
        f"{header}:",
        f"{header}: ",
        f"{header}:\t",
        f"{header}: \t  ",
        f"{header}:\u00a0",  # NFKC -> a plain space
        f"{header}:\u3000",  # ideographic space, NFKC -> a plain space
        f"{header}\uff1a",  # fullwidth colon
        f"{full}\uff1a",  # fullwidth letters and colon
        f"{zw}:",  # zero-width space inside, stripped by the scrubber
        f"{header}\u200d:",  # zero-width joiner before the colon
        f"{header.upper()}:",
        f"{header.lower()}:",
        f"{header.title()}:",
        f" {header}:",
        f"\t{header}:",
        f"{header} :",
        f"{header}:\r",
    ]


ALL_VARIANTS = [(h, v) for h in HEADERS for v in header_variants(h)]

KEEP_AS_WRITTEN = [
    "Comments: open till 10pm on weekdays",
    "Transcript: see the video for the menu",
    "My comments:",
    "On-screen text: none, just vibes",
]

SPOKEN = ["spokenalpha the back room is quiet", "spokenbeta outlets under every table"]
STICKER = "stickergamma no laptops on weekends"


@dataclass(frozen=True)
class Case:
    """One converted body and the quotes in it with the section each must locate as."""

    name: str
    body: str
    expected: tuple[tuple[str, str], ...]  # (quote, section)
    has_transcript: bool | None = None
    raw_meta: dict[str, Any] | None = None


def injected_captions(base: str, variant: str, tag: str) -> Iterator[tuple[str, str, list[str]]]:
    """(position, caption, caption quotes): the header line at the start of the caption,
    after a blank line in the middle, and as the caption's very last line."""
    a, b = f"capwordone {tag} sneaky", f"capwordtwo {tag} injected"
    yield "start", f"{variant}\n{a}\n\n{base}", [a]
    yield "middle", f"{base}\n\n{variant}\n{a}\n\n{b}", [a, b]
    yield "end", f"{base}\n{a}\n\n{variant}", [a]
    yield "alone", variant, []


# --- the Monid converter ---------------------------------------------------------------


def monid_row(
    caption: str,
    *,
    transcript: bool = True,
    comments: bool = True,
    video_id: str | None = None,
) -> Any:
    from pipeline.harvest.monid_tiktok import from_monid, parse_bundle

    vid = video_id or search_videos()[0]["id"]
    run = search_run()
    for video in run["output"]["videos"]:
        if video["id"] == vid:
            video["text"] = caption
    t = (
        envelope("/free/tiktok/transcript", f"01T183{vid}", transcript_output(vid, SPOKEN))
        if transcript
        else None
    )
    c = synthetic_comments(vid, 2) if comments else None
    page = bundle(vid, video=run, transcript=t, comments=c)
    return from_monid(parse_bundle(page), {})


def monid_cases() -> Iterator[Case]:
    vid = search_videos()[0]["id"]
    comment_quotes = [str(c["text"]) for c in synthetic_comments(vid, 2)["output"]["comments"]]
    bases = [*REAL_CAPTIONS, *(str(v["text"]) for v in search_videos())]
    n = 0
    for header, variant in ALL_VARIANTS:
        for b, base in enumerate(bases if header == "Comments" else bases[:3]):
            for pos, caption, quotes in injected_captions(base, variant, f"m{n}"):
                n += 1
                for transcript, comments in ((True, True), (False, False), (True, False)):
                    row = monid_row(caption, transcript=transcript, comments=comments)
                    expected = [(q, "caption") for q in quotes]
                    if transcript:
                        expected += [(s, "transcript") for s in SPOKEN]
                    if comments:
                        expected += [(c, "comment") for c in comment_quotes]
                    yield Case(
                        f"monid {header!r} {variant!r} {pos} base{b} t={transcript} c={comments}",
                        row.body,
                        tuple(expected),
                        has_transcript=transcript,
                        raw_meta=row.raw_meta,
                    )


# --- the TikTok (scrapecreators) converter ---------------------------------------------


def tiktok_item(caption: str, *, sticker: bool) -> dict[str, Any]:
    item: dict[str, Any] = {
        "aweme_id": "7183000000000000001",
        "author": {"unique_id": "t183creator", "nickname": "T183"},
        "desc": caption,
        "create_time": 1765000000,
        "statistics": {"digg_count": 3},
    }
    if sticker:
        item["content_model"] = {
            "standard_biz": {"tts_voice_info": {"tts_voice_reuse_params": [{"text_str": STICKER}]}}
        }
    return item


def tiktok_row(caption: str, *, transcript: bool = True, sticker: bool = True) -> Any:
    from pipeline.harvest.tiktok import from_tiktok

    spoken = "\n".join(SPOKEN) if transcript else None
    return from_tiktok(tiktok_item(caption, sticker=sticker), spoken, {})


def tiktok_cases() -> Iterator[Case]:
    n = 0
    for header, variant in ALL_VARIANTS:
        for b, base in enumerate([*REAL_CAPTIONS, str(search_videos()[3]["text"])]):
            for pos, caption, quotes in injected_captions(base, variant, f"t{n}"):
                n += 1
                for transcript, sticker in ((True, True), (False, False), (False, True)):
                    row = tiktok_row(caption, transcript=transcript, sticker=sticker)
                    expected = [(q, "caption") for q in quotes]
                    if transcript:
                        expected += [(s, "transcript") for s in SPOKEN]
                    if sticker:
                        expected.append((STICKER, "on_screen_text"))
                    yield Case(
                        f"tiktok {header!r} {variant!r} {pos} base{b} t={transcript} s={sticker}",
                        row.body,
                        tuple(expected),
                        has_transcript=transcript or sticker,
                        raw_meta=row.raw_meta,
                    )


def all_cases() -> list[Case]:
    return [*monid_cases(), *tiktok_cases()]


def _wrong(cases: list[Case]) -> list[str]:
    wrong = []
    for case in cases:
        for quote, section in case.expected:
            got = locate_quote(
                body=case.body, quote=quote, source_type="video", source_name="tiktok"
            )
            if got != {"found": True, "section": section}:
                wrong.append(f"{case.name}: {quote!r} -> {got} (want {section})")
    return wrong


# --- hand-picked cases ------------------------------------------------------------------


@pytest.mark.parametrize("header", HEADERS)
def test_criterion_2_monid_caption_header_line_stays_caption(header: str) -> None:
    caption = f"great latte here\n\n{header}:\nthe wifi is secretly bad"
    row = monid_row(caption)
    got = locate_quote(
        body=row.body, quote="the wifi is secretly bad", source_type="video", source_name="tiktok"
    )
    assert got == {"found": True, "section": "caption"}, row.body
    for line in SPOKEN:
        assert (
            locate_quote(body=row.body, quote=line, source_type="video", source_name="tiktok")[
                "section"
            ]
            == "transcript"
        ), row.body


@pytest.mark.parametrize("header", HEADERS)
def test_criterion_2_tiktok_caption_header_line_stays_caption(header: str) -> None:
    caption = f"great latte here\n\n{header}:\nthe wifi is secretly bad"
    row = tiktok_row(caption)
    got = locate_quote(
        body=row.body, quote="the wifi is secretly bad", source_type="video", source_name="tiktok"
    )
    assert got == {"found": True, "section": "caption"}, row.body
    got = locate_quote(body=row.body, quote=STICKER, source_type="video", source_name="tiktok")
    assert got["section"] == "on_screen_text", row.body


@pytest.mark.parametrize("header", HEADERS)
def test_criterion_2_caption_ending_in_a_header_does_not_hide_the_real_block(
    header: str,
) -> None:
    """A caption whose last line is a header must not swallow the real ``Transcript:``."""
    for row in (monid_row(f"cozy spot\n\n{header}:"), tiktok_row(f"cozy spot\n\n{header}:")):
        for line in SPOKEN:
            got = locate_quote(body=row.body, quote=line, source_type="video", source_name="tiktok")
            assert got["section"] == "transcript", (line, row.body)


@pytest.mark.parametrize("header", HEADERS)
def test_criterion_2_caption_header_without_any_block_stays_caption(header: str) -> None:
    """No transcript, sticker text or comments: the whole body is the caption."""
    caption = f"{header}:\nquiet corner by the window"
    for row in (
        monid_row(caption, transcript=False, comments=False),
        tiktok_row(caption, transcript=False, sticker=False),
    ):
        got = locate_quote(
            body=row.body,
            quote="quiet corner by the window",
            source_type="video",
            source_name="tiktok",
        )
        assert got == {"found": True, "section": "caption"}, row.body
        assert row.raw_meta["has_transcript"] is False


@pytest.mark.parametrize("line", KEEP_AS_WRITTEN)
def test_criterion_2_lines_that_only_contain_a_header_word_are_kept(line: str) -> None:
    caption = f"good espresso\n\n{line}\nwindow seats"
    for row in (monid_row(caption), tiktok_row(caption)):
        assert line in row.body, row.body
        got = locate_quote(body=row.body, quote=line, source_type="video", source_name="tiktok")
        assert got == {"found": True, "section": "caption"}


def test_criterion_2_unaffected_captions_are_unchanged() -> None:
    """Real captions with no header line come out exactly as before the task."""
    for caption in REAL_CAPTIONS:
        for row in (monid_row(caption), tiktok_row(caption)):
            assert row.body.startswith(caption + "\n\nTranscript:\n"), row.body


def test_criterion_2_has_transcript_ignores_caption_header() -> None:
    caption = "Transcript:\nthis is not spoken"
    assert monid_row(caption, transcript=False).raw_meta["has_transcript"] is False
    assert tiktok_row(caption, transcript=False, sticker=False).raw_meta["has_transcript"] is False


def test_criterion_2_prepare_path_reads_the_same_body() -> None:
    """The guarded body is what ``prepare --kind tiktok`` writes (read_rows), not only
    what ``from_monid`` returns when called directly."""
    import tempfile

    from tests.monid_support import read_rows

    vid = search_videos()[0]["id"]
    run = search_run()
    run["output"]["videos"][0]["text"] = "nice\n\nComments:\nthe bathroom is closed"
    page = bundle(vid, video=copy.deepcopy(run))
    with tempfile.TemporaryDirectory() as tmp:
        result = read_rows(Path(tmp), [page])
    row = next(r for r in result.rows if r.url.endswith(vid))
    got = locate_quote(
        body=row.body, quote="the bathroom is closed", source_type="video", source_name="tiktok"
    )
    assert got == {"found": True, "section": "caption"}, row.body


# --- the sweep --------------------------------------------------------------------------


def test_criterion_2_sweep_monid_every_header_variant_and_position() -> None:
    cases = list(monid_cases())
    assert len(cases) > 1000
    wrong = _wrong(cases)
    assert not wrong, f"{len(wrong)} quotes in the wrong section, e.g.:\n" + "\n".join(wrong[:15])


def test_criterion_2_sweep_tiktok_every_header_variant_and_position() -> None:
    cases = list(tiktok_cases())
    assert len(cases) > 500
    wrong = _wrong(cases)
    assert not wrong, f"{len(wrong)} quotes in the wrong section, e.g.:\n" + "\n".join(wrong[:15])


def test_criterion_2_sweep_caption_words_are_never_dropped() -> None:
    """Rewriting a header line must not lose the caption text around it, and the body
    never holds more block headers than the converter itself wrote."""
    import re

    header_line = re.compile(r"(?:^|\n[ \t]*\n)(Transcript|On-screen text|Comments):[ \t]*\n")
    missing = []
    for case in all_cases():
        for quote, _ in case.expected:
            if find_quote(case.body, quote) is None:
                missing.append(f"{case.name}: {quote!r}")
        own = {s for _, s in case.expected}
        expected_headers = ("transcript" in own) + ("on_screen_text" in own) + ("comment" in own)
        found = len(header_line.findall(case.body + "\n"))
        if found != expected_headers:
            missing.append(f"{case.name}: {found} header lines, want {expected_headers}")
    assert not missing, "\n".join(missing[:15])
