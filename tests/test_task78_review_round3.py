"""Task 78 review round 3: the reviewer's four must-fixes.

1. A blog's item url is scrubbed. The raw page's url (``metadata.sourceURL``) may carry
   tracking, token and email query parameters; none of those may reach
   ``harvest_requests.json`` or the SQL, and the operator's cleaned ``harvest.params.url``
   wins over the page url in ``query_or_params``.
2. ``pipeline.provenance.requests.clean_params`` removes or masks every secret form, in
   dict values and in url query strings, at any depth: ``access_token``, ``api_key``,
   ``key=AIza...``, ``X-Goog-Signature``, ``auth=``, ``Basic <base64>`` and any
   email-shaped value. Harmless parameters stay.
3. A missing ``harvest_requests`` row fails loudly in the database. A document whose
   ``harvest_request_key`` names no row raises an error naming the key, on insert and on a
   rewrite, and writes nothing. (``postgres``-marked; skipped without
   ``TEST_DATABASE_URL``.)
4. ``python -m pipeline.places.prepare`` recorded no provenance, so it now refuses to run.
   It exits non-zero with a message pointing to ``python -m pipeline run
   overture_refresh``, writes nothing, and the module docstring and
   ``factory/CODEBASE.md`` say so. Its helper ``check_candidate`` stays (the refresh steps
   use it).
"""

from __future__ import annotations

import importlib
import json
import subprocess
import sys
import uuid
from collections.abc import Iterator
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest

from tests.task78_support import all_out_text, block_network, raw_page, requests_file, run_prepare
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS

ROOT = Path(__file__).resolve().parent.parent
REFRESH_COMMAND = "python -m pipeline run overture_refresh"


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


# --- 1. blog item url ---------------------------------------------------------------

TOKENISED_URL = (
    "https://blog.example.com/post?utm=1&token=SECRETTOKEN&email=a@b.com&access_token=SECRETACCESS"
)
CLEAN_URL = "https://blog.example.com/post"


def _blog_page(**harvest: Any) -> dict[str, Any]:
    page = raw_page("blog")
    page["metadata"]["sourceURL"] = TOKENISED_URL
    if harvest:
        page["harvest"] = harvest
    return page


@pytest.mark.parametrize("with_params", [False, True])
def test_round3_blog_url_secrets_and_emails_never_reach_the_output(
    tmp_path: Path, with_params: bool
) -> None:
    page = _blog_page(params={"url": CLEAN_URL}) if with_params else _blog_page()
    code, out = run_prepare(tmp_path, "blog", [page])
    assert code == 0
    requests_file(out)
    text = all_out_text(out)
    for leak in ("SECRETTOKEN", "SECRETACCESS", "a@b.com", "a%40b.com"):
        assert leak not in text, leak


def test_round3_operator_cleaned_url_wins_over_the_page_url(tmp_path: Path) -> None:
    code, out = run_prepare(tmp_path, "blog", [_blog_page(params={"url": CLEAN_URL})])
    assert code == 0
    (record,) = requests_file(out)
    assert record["query_or_params"]["url"] == CLEAN_URL


# --- 2. clean_params corpus -------------------------------------------------------------

# (form, params, text that must not survive)
SECRET_FORMS: list[tuple[str, dict[str, Any], str]] = [
    ("access_token key", {"access_token": "SECRET-ACCESS-1"}, "SECRET-ACCESS-1"),
    ("api_key key", {"api_key": "SECRET-API-2"}, "SECRET-API-2"),
    ("key= in url", {"url": "https://maps.example.com/v1?key=AIzaSyFAKESECRET3&q=cafe"}, "AIza"),
    ("key name with AIza value", {"key": "AIzaSyFAKESECRET4"}, "AIza"),
    (
        "X-Goog-Signature in url",
        {"url": "https://storage.googleapis.com/b/o?X-Goog-Date=1&X-Goog-Signature=SECRETSIG5"},
        "SECRETSIG5",
    ),
    ("auth= in url", {"url": "https://example.com/feed?auth=SECRETAUTH6&page=2"}, "SECRETAUTH6"),
    ("auth key", {"auth": "SECRETAUTH7"}, "SECRETAUTH7"),
    ("Basic header value", {"header": "Basic dXNlcjpTRUNSRVQ4"}, "dXNlcjpTRUNSRVQ4"),
    ("email value", {"contact": "owner@example.com"}, "owner@example.com"),
    ("email in url", {"url": "https://example.com/p?email=a@b.com&x=1"}, "a@b.com"),
    ("encoded email in url", {"url": "https://example.com/p?mail=a%40b.com&x=1"}, "a%40b.com"),
    (
        "nested list of dicts",
        {"outer": {"items": [{"access_token": "SECRET-NESTED-9"}, {"q": "latte"}]}},
        "SECRET-NESTED-9",
    ),
    (
        "nested url in list",
        {"outer": {"links": ["https://example.com/x?key=AIzaSyNESTED10"]}},
        "AIzaSyNESTED10",
    ),
    ("nested email", {"outer": [{"who": "someone@mail.example.org"}]}, "someone@mail.example.org"),
    ("nested Basic", {"outer": {"headers": {"h": "Basic c2VjcmV0OnBhc3M="}}}, "c2VjcmV0OnBhc3M="),
]


@pytest.mark.parametrize(("form", "params", "leak"), SECRET_FORMS, ids=[f[0] for f in SECRET_FORMS])
def test_round3_clean_params_removes_every_secret_form(
    form: str, params: dict[str, Any], leak: str
) -> None:
    from pipeline.provenance.requests import clean_params

    cleaned = clean_params(params)
    assert leak not in json.dumps(cleaned, ensure_ascii=False), form


def test_round3_clean_params_keeps_harmless_parameters() -> None:
    from pipeline.provenance.requests import clean_params

    params = {
        "handle": "wheretoworknyc",
        "amount": 30,
        "url": "https://www.reddit.com/r/AskNYC/comments/1q2w3e4/",
        "query": "laptop friendly cafes",
        "nested": {"post_id": "1q2w3e4", "pages": [1, 2]},
    }
    assert clean_params(params) == params


def test_round3_clean_params_keeps_the_harmless_part_of_a_scrubbed_url() -> None:
    from pipeline.provenance.requests import clean_params

    cleaned = json.dumps(clean_params({"url": "https://example.com/feed?auth=SECRET&page=2"}))
    assert "SECRET" not in cleaned
    assert "example.com/feed" in cleaned


# --- 3. a missing harvest_requests row fails loudly ----------------------------------------

URL = "https://www.reddit.com/r/AskNYC/comments/t78r3/"
MISSING_KEY = "t78:round3:no-such-request"


@pytest.fixture()
def db() -> Iterator[Any]:
    if not DATABASE_URL:
        pytest.skip(f"{ENV_VAR} is not set")
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t78r3_{uuid.uuid4().hex[:12]}"
    conn = psycopg.connect(DATABASE_URL, autocommit=True)
    try:
        conn.execute(f"create schema {schema}")
        conn.execute(f"set search_path to {schema}")
        for name in SCHEMA_MIGRATIONS:
            conn.execute((MIGRATIONS / name).read_text(encoding="utf-8"))
        yield conn
    finally:
        conn.execute(f"drop schema if exists {schema} cascade")
        conn.close()


def _row(body: str, key: str) -> Any:
    from pipeline.harvest.document import make_row

    row = make_row(
        source_type="reddit",
        source_name="reddit",
        url=URL,
        creator_id=None,
        title="t78 round 3",
        body=body,
        published_at=None,
        media_kind=None,
        raw_meta={"comments_kept": 3},
    )
    return replace(row, harvest_request_key=key)


def _load(conn: Any, row: Any) -> None:
    from pipeline.harvest.sql import render_documents_sql

    for statement in render_documents_sql([row]):
        conn.execute(statement)


@pytest.mark.postgres
def test_round3_insert_with_a_missing_request_row_raises_and_writes_nothing(db: Any) -> None:
    with pytest.raises(Exception) as info:  # noqa: B017 - any database error naming the key
        _load(db, _row("a first body", MISSING_KEY))
    assert MISSING_KEY in str(info.value)
    assert db.execute("select count(*) from documents").fetchone()[0] == 0


@pytest.mark.postgres
def test_round3_rewrite_with_a_missing_request_row_raises_and_keeps_the_row(db: Any) -> None:
    request_id = db.execute(
        "insert into harvest_requests (request_key, provider, capability)"
        " values ('t78:round3:present', 'scrapecreators', 'reddit/post-comments') returning id"
    ).fetchone()[0]
    _load(db, _row("the stored body", "t78:round3:present"))
    with pytest.raises(Exception) as info:  # noqa: B017 - any database error naming the key
        _load(db, _row("a changed body", MISSING_KEY))
    assert MISSING_KEY in str(info.value)
    body, link = db.execute(
        "select body, harvest_request_id from documents where url = %s", (URL,)
    ).fetchone()
    assert body == "the stored body"
    assert link == request_id


# --- 4. places.prepare refuses to run ----------------------------------------------------


def _places_prepare(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, "-m", "pipeline.places.prepare", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        timeout=60,
        check=False,
    )


def _inputs(tmp_path: Path) -> list[str]:
    places = tmp_path / "places"
    places.mkdir()
    fixture = ROOT / "tests" / "fixtures" / "overture_places.json"
    (places / "page-001.json").write_text(fixture.read_text(encoding="utf-8"), encoding="utf-8")
    existing = tmp_path / "cafes.json"
    existing.write_text("[]", encoding="utf-8")
    linked = tmp_path / "sources.json"
    linked.write_text("null", encoding="utf-8")
    return [
        "--source",
        "overture",
        "--places",
        str(places),
        "--existing",
        str(existing),
        "--linked",
        str(linked),
    ]


def test_round3_places_prepare_refuses_and_points_to_overture_refresh(tmp_path: Path) -> None:
    out = tmp_path / "out"
    out.mkdir()
    proc = _places_prepare(*_inputs(tmp_path), "--out", str(out))
    assert proc.returncode != 0
    assert REFRESH_COMMAND in proc.stderr
    assert list(out.iterdir()) == [], "places.prepare wrote output"


def test_round3_places_prepare_creates_no_output_dir(tmp_path: Path) -> None:
    out = tmp_path / "not-created"
    proc = _places_prepare(*_inputs(tmp_path), "--out", str(out))
    assert proc.returncode != 0
    assert not out.exists()


def test_round3_places_prepare_refuses_even_without_arguments() -> None:
    proc = _places_prepare()
    assert proc.returncode != 0
    assert REFRESH_COMMAND in proc.stderr


def test_round3_places_prepare_docs_say_it_refuses() -> None:
    module = importlib.import_module("pipeline.places.prepare")
    doc = " ".join((module.__doc__ or "").split())
    assert REFRESH_COMMAND in doc
    codebase = (ROOT / "factory" / "CODEBASE.md").read_text(encoding="utf-8")
    paragraphs = [" ".join(p.split()) for p in codebase.split("\n\n")]
    assert any("pipeline.places.prepare" in p and REFRESH_COMMAND in p for p in paragraphs), (
        "CODEBASE.md does not say places.prepare refuses and points to overture_refresh"
    )


def test_round3_check_candidate_stays_for_the_refresh_steps() -> None:
    from pipeline.places.prepare import check_candidate

    assert callable(check_candidate)


def test_round3_harvest_prepare_still_runs_for_a_plain_blog(tmp_path: Path) -> None:
    code, out = run_prepare(tmp_path, "blog", [raw_page("blog")])
    assert code == 0
    assert requests_file(out)
