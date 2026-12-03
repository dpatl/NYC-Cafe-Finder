"""Acceptance tests for task 79, criterion 1 (file side): the section-request backfill.

Reads only committed files (the load, its manifest, the task 77 harvest-requests load);
the live coverage check is the validator's. Names and manifest shape are pinned in
``tests/task79_support.py``. Covered:

- the load and manifest exist under ``supabase/loads/`` with the task 79 names;
- the load only updates (no insert, delete, truncate or DDL), touches
  ``documents.raw_meta.section_requests`` and ``locator.request_key`` on active mentions;
- every request key the load or manifest names is one the task 77 harvest-requests load
  created, from runs 208, 247, 289, 372, 383 or 461, and never the task 66 batch whose
  outcome is uncertain;
- every (document id, url) pair in the load is the pair the task 77 load linked;
- sweep over the manifest: each section's key agrees with the task 77 facts (a
  transcript is the run 461 ``tiktok/video`` append; a caption on a run 461 document is a
  ``tiktok/user-videos`` fetch of that document's own creator; a document whose stored
  body was last written by another request has that request as its caption);
- real data: every (document, section) of the 84 live active TikTok attributes is either
  recovered or has a recorded reason; coverage numbers add up; all 24 transcript
  attributes are recovered; doc 89's caption is the run 383 sweeterfoods feed.
"""

from __future__ import annotations

import re

import pytest

from pipeline.provenance.locator import SECTIONS
from tests.task79_support import (
    ACTIVE_ATTRIBUTES,
    ACTIVE_DOCUMENTS,
    ACTIVE_TIKTOK_SECTIONS,
    DOC89_CAPTION_KEY,
    KEY_LITERAL,
    LOAD,
    MANIFEST,
    ROOT,
    SOURCE_RUNS,
    TRANSCRIPT_KEY,
    UNCERTAIN_BATCH_KEY,
    USER_VIDEOS,
    code_only,
    load_sql,
    manifest,
    manifest_documents,
    parse_key,
    task77_keys,
    task77_links,
)


def _all_manifest_keys() -> list[tuple[int, str, str]]:
    return [
        (doc, section, key)
        for doc, entry in manifest_documents().items()
        for section, key in entry["section_requests"].items()
    ]


# --- names, header fields ------------------------------------------------------------


def test_criterion_1_load_and_manifest_committed_with_task79_names() -> None:
    assert LOAD.is_file(), f"missing {LOAD.relative_to(ROOT)}"
    assert MANIFEST.is_file(), f"missing {MANIFEST.relative_to(ROOT)}"


def test_criterion_1_manifest_header_names_task_load_and_source_runs() -> None:
    data = manifest()
    assert data.get("task_id") == 79
    assert data.get("date") == "2026-12-03"
    loads = data.get("loads")
    assert isinstance(loads, dict)
    assert loads.get("section_requests") == str(LOAD.relative_to(ROOT))
    assert sorted(data.get("source_runs") or []) == list(SOURCE_RUNS)
    assert data.get("deleted_rows") == 0


# --- the load is update-only and guarded ---------------------------------------------


@pytest.mark.parametrize(
    "pattern",
    [
        r"\bdelete\s+from\b",
        r"\btruncate\b",
        r"\bdrop\s+",
        r"\balter\s+table\b",
        r"\binsert\s+into\b",
        r"\bcreate\s+(table|index|function|view)\b",
    ],
)
def test_criterion_1_load_never_deletes_inserts_or_changes_schema(pattern: str) -> None:
    code = code_only(load_sql()).lower()
    assert not re.search(pattern, code), f"load must only update rows; found {pattern!r}"


def test_criterion_1_load_updates_documents_raw_meta_section_requests() -> None:
    code = code_only(load_sql()).lower()
    assert re.search(r"\bupdate\s+(public\.)?documents\b", code)
    assert "section_requests" in code
    assert "raw_meta" in code


def test_criterion_1_load_adds_request_key_only_on_active_mentions() -> None:
    code = code_only(load_sql()).lower()
    assert re.search(r"\bupdate\s+(public\.)?cafe_mentions\b", code)
    assert "request_key" in code
    assert re.search(r"superseded_at\s+is\s+null", code), "only active mentions"


def test_criterion_1_load_matches_documents_by_url_as_well_as_id() -> None:
    code = code_only(load_sql()).lower()
    assert re.search(r"\burl\b", code), "documents must be matched by id and url"


# --- only recorded request keys --------------------------------------------------------


def test_criterion_1_load_names_request_keys() -> None:
    assert KEY_LITERAL.findall(code_only(load_sql())), "load names no request key"


def test_criterion_1_every_load_key_was_created_by_the_task77_load() -> None:
    unknown = sorted(set(KEY_LITERAL.findall(code_only(load_sql()))) - task77_keys())
    assert not unknown, f"keys not created by the task 77 harvest-requests load: {unknown}"


def test_criterion_1_every_load_key_comes_from_the_source_runs() -> None:
    for key in set(KEY_LITERAL.findall(code_only(load_sql()))):
        parts = parse_key(key)
        assert parts["factory_run_id"] in SOURCE_RUNS, key
        assert parts["capability"] in (USER_VIDEOS, "tiktok/video"), key


def test_criterion_1_uncertain_task66_batch_is_never_used() -> None:
    assert UNCERTAIN_BATCH_KEY not in code_only(load_sql())
    assert UNCERTAIN_BATCH_KEY not in {k for _, _, k in _all_manifest_keys()}


def test_criterion_1_every_manifest_key_was_created_by_the_task77_load() -> None:
    for doc, section, key in _all_manifest_keys():
        assert key in task77_keys(), f"doc {doc} {section}: {key} is not a recorded request"
        assert parse_key(key)["factory_run_id"] in SOURCE_RUNS, (doc, section, key)


def test_criterion_1_load_and_manifest_name_the_same_keys() -> None:
    in_load = set(KEY_LITERAL.findall(code_only(load_sql())))
    in_manifest = {k for _, _, k in _all_manifest_keys()}
    assert in_load == in_manifest


# --- literal values agree with the task 77 load --------------------------------------


def test_criterion_1_load_document_id_url_pairs_match_task77_links() -> None:
    pairs = re.findall(r"\(\s*(\d+)\s*,\s*'(https://www\.tiktok\.com/[^']+)'", load_sql())
    assert pairs, "load names no (document id, url) pair"
    links = task77_links()
    for doc, url in pairs:
        assert int(doc) in links, f"document {doc} is not in the task 77 load"
        assert links[int(doc)]["url"] == url, f"document {doc}: url differs from task 77"


def test_criterion_1_load_documents_are_the_manifest_documents() -> None:
    pairs = re.findall(r"\(\s*(\d+)\s*,\s*'(https://www\.tiktok\.com/[^']+)'", load_sql())
    with_keys = {d for d, e in manifest_documents().items() if e["section_requests"]}
    assert {int(d) for d, _ in pairs} == with_keys


def test_criterion_1_manifest_documents_match_task77_urls() -> None:
    links = task77_links()
    for doc, entry in manifest_documents().items():
        assert doc in links, f"document {doc} is not linked by the task 77 load"
        assert entry["url"] == links[doc]["url"], f"document {doc}: url differs"
        assert entry["url"].startswith("https://www.tiktok.com/@"), doc


def test_criterion_1_manifest_sections_are_locator_sections() -> None:
    for doc, entry in manifest_documents().items():
        for section in [*entry["section_requests"], *entry["unrecoverable"]]:
            assert section in SECTIONS, f"document {doc}: unknown section {section!r}"
        both = set(entry["section_requests"]) & set(entry["unrecoverable"])
        assert not both, f"document {doc}: {both} both recovered and unrecoverable"


# --- sweep: each section's key follows from the recorded facts -------------------------


def test_criterion_1_sweep_transcript_is_the_run_461_append() -> None:
    links = task77_links()
    for doc, section, key in _all_manifest_keys():
        if section != "transcript":
            continue
        assert key == TRANSCRIPT_KEY, f"doc {doc}: transcript key {key}"
        assert links[doc]["request_key"] == TRANSCRIPT_KEY, (
            f"doc {doc}: task 77 says run 461 never wrote its body"
        )


def test_criterion_1_sweep_caption_of_run_461_document_is_its_creators_feed() -> None:
    links = task77_links()
    for doc, section, key in _all_manifest_keys():
        if section != "caption" or links[doc]["request_key"] != TRANSCRIPT_KEY:
            continue
        parts = parse_key(key)
        assert parts["capability"] == USER_VIDEOS, f"doc {doc}: caption key {key}"
        assert parts["item"] == links[doc]["account_handle"], (
            f"doc {doc}: caption key {key} is another creator's feed"
        )


def test_criterion_1_sweep_caption_of_other_documents_is_their_body_request() -> None:
    links = task77_links()
    for doc, entry in manifest_documents().items():
        linked = links[doc]["request_key"]
        if linked == TRANSCRIPT_KEY:
            continue
        sections = entry["section_requests"]
        assert "transcript" not in sections, f"doc {doc} has no run 461 transcript"
        if "caption" in sections:
            assert sections["caption"] == linked, (
                f"doc {doc}: the body was last written by {linked}, not {sections['caption']}"
            )


# --- real data: coverage of the live active attributes ---------------------------------


def test_criterion_1_real_data_every_active_document_is_in_the_manifest() -> None:
    missing = sorted(set(ACTIVE_DOCUMENTS) - set(manifest_documents()))
    assert not missing, f"active TikTok documents missing from the manifest: {missing}"


@pytest.mark.parametrize(("doc", "section"), sorted(ACTIVE_TIKTOK_SECTIONS))
def test_criterion_1_real_data_each_active_section_recovered_or_explained(
    doc: int, section: str
) -> None:
    entry = manifest_documents().get(doc)
    assert entry is not None, f"document {doc} not in the manifest"
    key = entry["section_requests"].get(section)
    reason = entry["unrecoverable"].get(section)
    assert (key is None) != (reason is None), (
        f"doc {doc} {section}: needs exactly one of a request key or a recorded reason"
    )
    if reason is not None:
        assert isinstance(reason, str) and len(reason.strip()) >= 20, (
            f"doc {doc} {section}: reason too thin: {reason!r}"
        )


def test_criterion_1_real_data_coverage_numbers_add_up() -> None:
    coverage = manifest().get("coverage")
    assert isinstance(coverage, dict), "manifest.coverage missing"
    docs = manifest_documents()
    recovered = sum(
        n for (d, s), n in ACTIVE_TIKTOK_SECTIONS.items() if s in docs[d]["section_requests"]
    )
    assert coverage.get("attributes") == ACTIVE_ATTRIBUTES
    assert coverage.get("with_request_key") == recovered
    assert coverage.get("unrecoverable") == ACTIVE_ATTRIBUTES - recovered


def test_criterion_1_real_data_all_transcript_attributes_recovered() -> None:
    docs = manifest_documents()
    for (doc, section), _n in ACTIVE_TIKTOK_SECTIONS.items():
        if section == "transcript":
            assert docs[doc]["section_requests"].get("transcript") == TRANSCRIPT_KEY, doc


def test_criterion_1_real_data_doc89_caption_is_the_run_383_feed() -> None:
    assert manifest_documents()[89]["section_requests"].get("caption") == DOC89_CAPTION_KEY


def test_criterion_1_real_data_photo_posts_keep_the_run_247_refresh() -> None:
    docs = manifest_documents()
    for doc in range(1, 15):
        if (doc, "caption") in ACTIVE_TIKTOK_SECTIONS:
            assert (
                docs[doc]["section_requests"].get("caption") == task77_links()[doc]["request_key"]
            )
