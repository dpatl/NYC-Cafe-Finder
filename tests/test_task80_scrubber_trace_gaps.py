"""Acceptance tests for task 80: close the provenance scrubber and trace-search gaps.

Found in the task 78 review. Pinned here:

1. **One shared scrubber, one corpus.** ``pipeline.provenance.scrub.scrub(value)`` is the
   only scrubber. It works at any depth (dicts, lists, strings) and is what
   ``pipeline.provenance.requests.clean_params`` (``harvest_requests.query_or_params``),
   ``documents.raw_meta`` (through ``make_row`` / ``render_documents_sql``) and the
   ``trace`` output all apply. Beyond every task 78 form (``SECRET_FORMS`` in
   ``tests/test_task78_review_round3.py``) it cleans every url found INSIDE free text
   (not only values that start with ``http``), treats a url fragment like a query string
   (``#access_token=...``), and scrubs bare secret assignments (``access_token=...``)
   anywhere in text. Text around a scrubbed url is kept. Real stored rows
   (``tests/fixtures/task80_provenance_sample.json``) pass through unchanged.
2. **trace --cafe name search** (``pipeline.provenance.trace.find_cafe``): repeated
   internal whitespace in the input (and in a stored name) is collapsed, ``%``, ``_`` and
   ``\\`` in the input are literal characters (escaped, never wildcards), and an exact
   name is found however many cafes merely contain it (beyond ``MAX_CANDIDATES = 50``).
   Real names in ``tests/fixtures/task80_cafe_names.json``.
3. **Legacy-path rewrite.** Choice pinned: a rewrite rendered with ``allow_legacy=True``
   (no ``harvest_request_key``) that changes the stored body sets
   ``documents.harvest_request_id`` to NULL, since no recorded request produced the new
   body. An unchanged body or a refused downgrade keeps its link. ``postgres``-marked;
   skipped without ``TEST_DATABASE_URL``.

Round 2 (review findings): a harmless ``name:`` / ``name=`` prefix must not hide a secret
assignment behind it (``note: api_key=...``, ``Location: host/o?X-Goog-Signature=...``,
``Pro tip: password=matcha``); the trace ``quote`` is evidence, so it gets only the url,
email and HTTP credential passes and ordinary words such as ``Cookie: chocolate chip``
print unchanged; ``*`` in a name search is never sent to ``ilike`` (PostgREST turns every
``*`` into ``%``), and a name of only ``*`` does not page through every cafe.

The trace fakes here honour ``order("id")``, ``limit``/``range`` and Postgres LIKE
escaping (backslash; PostgREST first turns every ``*`` into ``%``), and report ``count``.
"""

from __future__ import annotations

import copy
import importlib
import json
import re
import uuid
from collections.abc import Iterable, Iterator, Mapping
from dataclasses import dataclass, field, replace
from pathlib import Path
from typing import Any

import pytest

from tests.task78_support import block_network
from tests.test_task54_postgres import DATABASE_URL, ENV_VAR, MIGRATIONS, SCHEMA_MIGRATIONS
from tests.test_task78_review_round3 import SECRET_FORMS

ROOT = Path(__file__).resolve().parent.parent
FIXTURES = ROOT / "tests" / "fixtures"


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)


def _scrub() -> Any:
    module = importlib.import_module("pipeline.provenance.scrub")
    return module.scrub


def _text(value: object) -> str:
    return json.dumps(value, ensure_ascii=False)


# --- 1. the corpus --------------------------------------------------------------------

# (form, value, texts that must not survive, texts that must survive)
NEW_FORMS: list[tuple[str, Any, tuple[str, ...], tuple[str, ...]]] = [
    (
        "signed s3 url inside free text",
        {"note": "see https://s3.x/obj?X-Amz-Signature=SIGAMZ01&X-Amz-Credential=CRED01 for file"},
        ("SIGAMZ01", "CRED01"),
        ("see ", " for file"),
    ),
    (
        "signed google url inside free text",
        {"note": "file at https://storage.googleapis.com/b/o?X-Goog-Signature=SIGGOOG02 here"},
        ("SIGGOOG02",),
        ("file at ", " here"),
    ),
    (
        "token query parameter inside free text",
        {"note": "feed at https://example.com/feed?access_token=TOKTEXT03&page=2 today"},
        ("TOKTEXT03",),
        ("feed at ", "example.com/feed", " today"),
    ),
    (
        "two urls in one text",
        {
            "note": "a https://a.example.com/x?token=TOKA04 and"
            " b https://b.example.com/y?api_key=KEYB04 end"
        },
        ("TOKA04", "KEYB04"),
        ("a.example.com/x", "b.example.com/y", " end"),
    ),
    (
        "url in parentheses before punctuation",
        {"note": "(https://example.com/x?token=TOKPAREN05)."},
        ("TOKPAREN05",),
        ("example.com/x",),
    ),
    (
        "upper case scheme and parameter",
        {"note": "go HTTPS://EXAMPLE.COM/X?ACCESS_TOKEN=TOKUPPER06 now"},
        ("TOKUPPER06",),
        ("go ", " now"),
    ),
    (
        "emoji and accents around a url",
        {"note": "café ☕ https://example.com/p?token=TOKEMOJI07 ☕ merci"},
        ("TOKEMOJI07",),
        ("café ☕ ", " ☕ merci"),
    ),
    (
        "url in a list of free texts",
        {"notes": ["fine", "see https://s3.x/o?X-Amz-Signature=SIGLIST08 ok"]},
        ("SIGLIST08",),
        ("fine",),
    ),
    (
        "top-level free text string",
        "see https://s3.x/obj?X-Amz-Signature=SIGTOP09 for file",
        ("SIGTOP09",),
        ("see ", " for file"),
    ),
    (
        "fragment token in a url value",
        {"url": "https://app.example.com/cb#access_token=FRAGTOK10&state=xyz"},
        ("FRAGTOK10",),
        ("app.example.com/cb",),
    ),
    (
        "fragment id_token in free text",
        {"note": "redirected to https://app.example.com/cb#id_token=FRAGTOK11 ok"},
        ("FRAGTOK11",),
        ("redirected to ", "app.example.com/cb", " ok"),
    ),
    (
        "fragment token after a query",
        {"url": "https://app.example.com/cb?page=2#access_token=FRAGTOK12"},
        ("FRAGTOK12",),
        ("app.example.com/cb", "page=2"),
    ),
    (
        "token in a single-page-app fragment route",
        {"url": "https://app.example.com/#/callback?access_token=FRAGTOK13"},
        ("FRAGTOK13",),
        ("app.example.com",),
    ),
    (
        "harmless fragment kept beside a fragment token",
        {"url": "https://app.example.com/cb#section=menu&token=FRAGTOK14"},
        ("FRAGTOK14",),
        ("app.example.com/cb",),
    ),
    ("bare access_token", {"note": "access_token=BARE15"}, ("BARE15",), ()),
    (
        "bare access_token in a query string",
        {"q": "access_token=BARE16&page=2"},
        ("BARE16",),
        ("page=2",),
    ),
    (
        "bare refresh_token in a sentence",
        {"note": "use refresh_token=BARE17 then retry"},
        ("BARE17",),
        ("use ", " then retry"),
    ),
    ("bare api_key", {"note": "api_key=BARE18"}, ("BARE18",), ()),
    ("bare client_secret", {"note": "client_secret=BARE19;"}, ("BARE19",), ()),
    ("bare password", {"note": "login with password=BARE20 please"}, ("BARE20",), ("please",)),
    ("bare upper case", {"note": "ACCESS_TOKEN=BARE21"}, ("BARE21",), ()),
    ("bare with spaces around =", {"note": "access_token = BARE22"}, ("BARE22",), ()),
    ("bare quoted value", {"note": 'access_token="BARE23"'}, ("BARE23",), ()),
    (
        "stringified json response",
        {"raw": '{"access_token": "BARE24", "expires_in": 3600}'},
        ("BARE24",),
        (),
    ),
    (
        "bare signature without a scheme",
        {"note": "storage.example.com/o?X-Goog-Signature=NOSCHEME25 done"},
        ("NOSCHEME25",),
        (" done",),
    ),
    (
        "bare assignment nested in a list of dicts",
        {"outer": [{"log": "called with access_token=BARE26 ok"}]},
        ("BARE26",),
        (" ok",),
    ),
    (
        "Authorization header in free text",
        {"log": "sent Authorization: Bearer BEARER27 to the api"},
        ("BEARER27",),
        ("to the api",),
    ),
    (
        "email inside a url inside free text",
        {"note": "see https://example.com/p?x=1&contact=me@mail.example.org end"},
        ("me@mail.example.org",),
        (" end",),
    ),
    # Round 2 (review must-fix): a harmless ``name:`` / ``name=`` in front of a secret
    # assignment must not hide it.
    ("r2 note prefix", {"note": "note: api_key=R2KEY01"}, ("R2KEY01",), ("note: ",)),
    (
        "r2 params prefix",
        {"note": "params: access_token=R2TOK02&x=1"},
        ("R2TOK02",),
        ("params: ", "x=1"),
    ),
    ("r2 q= prefix", {"note": "q=access_token=R2TOK03"}, ("R2TOK03",), ("q=",)),
    ("r2 error prefix", {"note": "error: client_secret=R2SEC04"}, ("R2SEC04",), ("error: ",)),
    (
        "r2 headers prefix",
        {"note": "headers: Authorization=R2AUTH05"},
        ("R2AUTH05",),
        ("headers: ",),
    ),
    ("r2 debug prefix in q", {"q": "debug: token=R2TOK06"}, ("R2TOK06",), ("debug: ",)),
    (
        "r2 Location schemeless token url",
        {"note": "Location: x.com/cb?access_token=R2TOK07"},
        ("R2TOK07",),
        ("Location: ", "x.com/cb"),
    ),
    (
        "r2 Location schemeless signed url",
        {"note": "Location: host/o?X-Goog-Signature=R2SIG08"},
        ("R2SIG08",),
        ("Location: ",),
    ),
    (
        "r2 Pro tip password",
        {"note": "Pro tip: password=matcha"},
        ("matcha",),
        ("Pro tip: ",),
    ),
    ("r2 top-level Pro tip password", "Pro tip: password=matcha", ("matcha",), ("Pro tip: ",)),
]

FORM_IDS = [f[0] for f in NEW_FORMS]

# Old corpus as (form, value, leaks, keeps).
OLD_FORMS: list[tuple[str, Any, tuple[str, ...], tuple[str, ...]]] = [
    (f"task78 {form}", params, (leak,), ()) for form, params, leak in SECRET_FORMS
]
CORPUS = NEW_FORMS + OLD_FORMS
CORPUS_IDS = [f[0] for f in CORPUS]

# Values that hold no secret: the scrubber returns them unchanged.
HARMLESS: list[Any] = [
    {"note": "see https://www.reddit.com/r/AskNYC/comments/abc123/ for more"},
    {"url": "https://example.com/menu#hours"},
    {"url": "https://example.com/list?page=2&sort=new"},
    {"q": "page=2&sort=new"},
    {"selection": "documents where source_name = 'tiktok' and media_kind = 'video'"},
    {"note": "the token ring cafe has great outlets"},
    {"note": "ask for the wifi password at the counter"},
    {"note": "a long work session here, keyboard-friendly tables"},
    {"note": "café ☕ — naïve 東京 coffee"},
    {"n": 3, "f": 1.5, "b": True, "z": None, "empty": "", "space": "   ", "list": []},
    "",
    "https://www.tiktok.com/@creator1/video/7713296228619980046",
]


def _sample() -> dict[str, Any]:
    data = json.loads((FIXTURES / "task80_provenance_sample.json").read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def test_criterion_1_scrubber_lives_in_pipeline_provenance_scrub() -> None:
    module = importlib.import_module("pipeline.provenance.scrub")
    assert callable(module.scrub)
    assert (ROOT / "pipeline" / "provenance" / "scrub.py").is_file()


@pytest.mark.parametrize(("form", "value", "leaks", "keeps"), CORPUS, ids=CORPUS_IDS)
def test_criterion_1_corpus_scrub_removes_every_secret_form(
    form: str, value: Any, leaks: tuple[str, ...], keeps: tuple[str, ...]
) -> None:
    cleaned = _text(_scrub()(value))
    for leak in leaks:
        assert leak not in cleaned, f"{form}: {leak} survived in {cleaned}"
    for keep in keeps:
        assert keep in cleaned, f"{form}: harmless {keep!r} was lost: {cleaned}"


@pytest.mark.parametrize(("form", "value", "leaks", "keeps"), CORPUS, ids=CORPUS_IDS)
def test_criterion_1_corpus_clean_params_is_the_shared_scrubber(
    form: str, value: Any, leaks: tuple[str, ...], keeps: tuple[str, ...]
) -> None:
    from pipeline.provenance.requests import clean_params

    assert clean_params(value) == _scrub()(value), form
    cleaned = _text(clean_params(value))
    for leak in leaks:
        assert leak not in cleaned, f"{form}: {leak} survived clean_params"


@pytest.mark.parametrize(("form", "value", "leaks", "keeps"), CORPUS, ids=CORPUS_IDS)
def test_criterion_1_corpus_scrub_is_idempotent(
    form: str, value: Any, leaks: tuple[str, ...], keeps: tuple[str, ...]
) -> None:
    once = _scrub()(value)
    assert _scrub()(once) == once, form


@pytest.mark.parametrize("value", HARMLESS, ids=[str(i) for i in range(len(HARMLESS))])
def test_criterion_1_harmless_values_pass_unchanged(value: Any) -> None:
    assert _scrub()(value) == value


def test_criterion_1_sweep_real_rows_pass_unchanged() -> None:
    """Real ``raw_meta`` and ``query_or_params`` hold no secret: nothing may change."""
    scrub = _scrub()
    sample = _sample()
    for field_name in ("raw_meta", "query_or_params"):
        rows = sample[field_name]
        assert len(rows) > 100
        changed = [r for r in rows if scrub(r) != r]
        assert not changed, f"{field_name}: {len(changed)} real rows changed, first {changed[0]}"


INJECTIONS = (
    " see https://s3.x/obj?X-Amz-Signature=SWEEPSIG for file",
    "#access_token=SWEEPFRAG",
    " access_token=SWEEPBARE",
)


def _inject(value: Any, suffix: str) -> Any:
    if isinstance(value, Mapping):
        return {k: _inject(v, suffix) for k, v in value.items()}
    if isinstance(value, list):
        return [_inject(v, suffix) for v in value]
    if isinstance(value, str):
        return value + suffix
    return value


@pytest.mark.parametrize("suffix", INJECTIONS)
def test_criterion_1_sweep_secret_appended_to_every_real_string_never_survives(
    suffix: str,
) -> None:
    """Each string of every real row gets a secret appended; none may reach the output."""
    scrub = _scrub()
    sample = _sample()
    leak = re.search(r"SWEEP[A-Z]+", suffix)
    assert leak
    for field_name in ("raw_meta", "query_or_params"):
        for row in sample[field_name]:
            cleaned = _text(scrub(_inject(row, suffix)))
            assert leak.group(0) not in cleaned, f"{field_name}: {cleaned[:300]}"


# --- 1b. raw_meta goes through the same scrubber --------------------------------------

RAW_META_URL = "https://www.reddit.com/r/AskNYC/comments/t80scrub/"


def _doc(raw_meta: Mapping[str, Any], *, key: str | None = "t80:scrub:request") -> Any:
    from pipeline.harvest.document import make_row

    row = make_row(
        source_type="reddit",
        source_name="reddit",
        url=RAW_META_URL,
        creator_id=None,
        title="t80",
        body="a body",
        published_at=None,
        media_kind=None,
        raw_meta=raw_meta,
    )
    return replace(row, harvest_request_key=key)


def _as_meta(value: Any) -> dict[str, Any]:
    return dict(value) if isinstance(value, Mapping) else {"value": value}


@pytest.mark.parametrize(("form", "value", "leaks", "keeps"), CORPUS, ids=CORPUS_IDS)
def test_criterion_1_corpus_raw_meta_never_reaches_the_documents_sql(
    form: str, value: Any, leaks: tuple[str, ...], keeps: tuple[str, ...]
) -> None:
    from pipeline.harvest.sql import render_documents_sql

    meta = {"comments_kept": 3, **_as_meta(value)}
    sql = "".join(render_documents_sql([_doc(meta)]))
    for leak in leaks:
        assert leak not in sql, f"{form}: {leak} reached documents.raw_meta"
    assert re.search(r'"comments_kept":\s*3', sql), "raw_meta lost its harmless keys"


def test_criterion_1_raw_meta_is_scrubbed_like_query_or_params() -> None:
    from pipeline.harvest.document import make_row

    for _form, value, _leaks, _keeps in CORPUS:
        meta = _as_meta(value)
        row = make_row(
            source_type="reddit",
            source_name="reddit",
            url=RAW_META_URL,
            creator_id=None,
            title="t80",
            body="a body",
            published_at=None,
            media_kind=None,
            raw_meta=meta,
        )
        assert dict(row.raw_meta) == _scrub()(meta), _form


def test_criterion_1_sweep_real_raw_meta_kept_as_is_by_make_row() -> None:
    from pipeline.harvest.document import make_row

    for meta in _sample()["raw_meta"]:
        row = make_row(
            source_type="video",
            source_name="tiktok",
            url="https://www.tiktok.com/@creator1/video/1",
            creator_id=None,
            title=None,
            body="a body",
            published_at=None,
            media_kind="video",
            raw_meta=meta,
        )
        assert dict(row.raw_meta) == meta


def test_criterion_1_section_requests_survive_the_raw_meta_scrub() -> None:
    meta = {
        "section_requests": {
            "caption": "scrapecreators:tiktok/user-videos:7713296228619980046:0123456789abcdef",
            "transcript": "scrapecreators:tiktok/video:7713296228619980046:fedcba9876543210",
        },
        "has_transcript": True,
    }
    assert dict(_doc(meta).raw_meta) == meta


# --- 1c. trace output goes through the same scrubber ----------------------------------


def _trace_leaky_factory() -> Any:
    t78 = importlib.import_module("tests.test_task78_trace_cli")
    factory = t78.Factory()
    db = factory.db
    leaky_query = {
        "aweme_id": "7700000000000000078",
        "note": "see https://s3.x/obj?X-Amz-Signature=TRACESIG01 for file",
        "url": "https://app.example.com/cb#access_token=TRACEFRAG02",
        "raw": "called with access_token=TRACEBARE03",
        "api_key": "TRACEKEY04",
    }
    for request in db.requests:
        request["query_or_params"] = copy.deepcopy(leaky_query)
        request["notes"] = "legacy: https://example.com/x?token=TRACENOTE05 imported"
    for row in db.evidence:
        row["harvest_query"] = copy.deepcopy(leaky_query)
        row["harvest_notes"] = "legacy: https://example.com/x?token=TRACENOTE05 imported"
        row["document_url"] = str(row["document_url"]) + "?utm=1#access_token=TRACEURL06"
    return t78, factory


TRACE_LEAKS = (
    "TRACESIG01",
    "TRACEFRAG02",
    "TRACEBARE03",
    "TRACEKEY04",
    "TRACENOTE05",
    "TRACEURL06",
)


@pytest.mark.parametrize("as_json", [True, False], ids=["json", "text"])
def test_criterion_1_trace_output_is_scrubbed(
    capsys: pytest.CaptureFixture[str], as_json: bool
) -> None:
    t78, factory = _trace_leaky_factory()
    args = ["--cafe", str(t78.GRUMPY)] + (["--json"] if as_json else [])
    code, out, err = t78.trace(capsys, *args, factory=factory)
    assert code == 0, err
    for leak in TRACE_LEAKS:
        assert leak not in out, f"{leak} reached the trace output"
        assert leak not in err
    if as_json:
        data = json.loads(out)
        assert data["datapoints"], "trace printed no datapoints"
        for point in data["datapoints"]:
            assert point["harvest_query"]["aweme_id"] == "7700000000000000078"


def test_criterion_1_trace_datapoints_apply_the_shared_scrubber() -> None:
    from pipeline.provenance.trace import datapoints

    t78, factory = _trace_leaky_factory()
    points = datapoints(factory.db, t78.GRUMPY)
    assert points
    for point in points:
        assert point["harvest_query"] == _scrub()(point["harvest_query"])
        text = _text(point)
        for leak in TRACE_LEAKS:
            assert leak not in text, f"{leak} in datapoint {point['attribute']}"


# --- 1d. round 2: the trace quote is evidence, not a parameter ------------------------
#
# A quote is what a creator or commenter said. Ordinary cafe words that look like
# ``name: value`` stay as written; only the url, email and HTTP credential passes apply
# to it. Bare-assignment redaction keeps applying to params, notes, urls and raw_meta.

QUOTES_KEPT = [
    "Cookie: chocolate chip",
    "Key: $ cheap",
    "Work session: 3 hours",
    "token: 1 free drink",
    "Pro tip: password=matcha",
]
# (quote, text that must not survive, text that must survive)
QUOTES_SCRUBBED = [
    ("see https://s3.x/o?X-Amz-Signature=QSIG01 for file", "QSIG01", "for file"),
    ("menu at https://cafe.example.com/m#access_token=QTOK02 ok", "QTOK02", "cafe.example.com/m"),
    ("write to owner@mail.example.org for wifi", "owner@mail.example.org", "for wifi"),
    ("they sent Bearer QBEARER03 lol", "QBEARER03", "lol"),
]


def _quote_factory() -> tuple[Any, Any]:
    t78 = importlib.import_module("tests.test_task78_trace_cli")
    factory = t78.Factory()
    base = next(r for r in factory.db.evidence if r["mention_id"] == 5002)
    quotes = QUOTES_KEPT + [q for q, _leak, _keep in QUOTES_SCRUBBED]
    for i, quote in enumerate(quotes):
        row = copy.deepcopy(base)
        row["attribute"] = f"q{i:02d}"
        row["mention_id"] = 8000 + i
        row["quote"] = quote
        row["harvest_notes"] = "imported with token=R2NOTE09"
        factory.db.evidence.append(row)
    return t78, factory


@pytest.mark.parametrize("as_json", [True, False], ids=["json", "text"])
def test_criterion_1_r2_trace_quote_keeps_ordinary_cafe_words(
    capsys: pytest.CaptureFixture[str], as_json: bool
) -> None:
    t78, factory = _quote_factory()
    args = ["--cafe", str(t78.GRUMPY)] + (["--json"] if as_json else [])
    code, out, err = t78.trace(capsys, *args, factory=factory)
    assert code == 0, err
    if as_json:
        quotes = {p["quote"] for p in json.loads(out)["datapoints"]}
        for quote in QUOTES_KEPT:
            assert quote in quotes, f"quote changed: {quote!r}"
    else:
        for quote in QUOTES_KEPT:
            assert json.dumps(quote, ensure_ascii=False) in out, f"quote changed: {quote!r}"


@pytest.mark.parametrize("as_json", [True, False], ids=["json", "text"])
def test_criterion_1_r2_trace_quote_still_gets_url_email_and_credential_passes(
    capsys: pytest.CaptureFixture[str], as_json: bool
) -> None:
    t78, factory = _quote_factory()
    args = ["--cafe", str(t78.GRUMPY)] + (["--json"] if as_json else [])
    code, out, err = t78.trace(capsys, *args, factory=factory)
    assert code == 0, err
    for _quote, leak, keep in QUOTES_SCRUBBED:
        assert leak not in out, f"{leak} reached the trace quote"
        assert keep in out, f"harmless {keep!r} lost from the quote"
    assert "R2NOTE09" not in out, "bare assignment in harvest_notes was not redacted"


def test_criterion_1_r2_datapoint_quote_is_not_bare_assignment_redacted() -> None:
    from pipeline.provenance.trace import datapoints

    t78, factory = _quote_factory()
    points = {p["mention_id"]: p for p in datapoints(factory.db, t78.GRUMPY)}
    for i, quote in enumerate(QUOTES_KEPT):
        assert points[8000 + i]["quote"] == quote
    for point in points.values():
        assert "R2NOTE09" not in _text(point.get("harvest_notes"))


def test_criterion_1_r2_ordinary_words_still_redacted_outside_quotes() -> None:
    """Consistent handling: the same text in a param or raw_meta value is scrubbed."""
    cleaned = _text(_scrub()({"note": "Pro tip: password=matcha", "q": "token: 1 free drink"}))
    assert "matcha" not in cleaned
    assert "Pro tip: " in cleaned


# --- 2. trace --cafe name search ------------------------------------------------------


@dataclass
class Response:
    data: Any
    count: int | None = None


def _like_regex(pattern: str, *, fold: bool) -> re.Pattern[str]:
    """Postgres LIKE: ``%`` any run, ``_`` one char, ``\\x`` a literal x. PostgREST first
    replaces every ``*`` with ``%`` (so ``\\*`` reaches Postgres as a literal ``%``)."""
    out: list[str] = []
    chars = iter(pattern.replace("*", "%"))
    for ch in chars:
        if ch == "\\":
            nxt = next(chars, "")
            out.append(re.escape(nxt))
        elif ch in "%*":
            out.append(".*")
        elif ch == "_":
            out.append(".")
        else:
            out.append(re.escape(ch))
    flags = re.DOTALL | (re.IGNORECASE if fold else 0)
    return re.compile("".join(out), flags)


def _same(a: object, b: object) -> bool:
    return a == b or str(a) == str(b)


@dataclass
class CafeQuery:
    db: CafeDB
    filters: list[Any] = field(default_factory=list)
    columns: str = "*"
    order_by: list[tuple[str, bool]] = field(default_factory=list)
    start: int | None = None
    end: int | None = None
    max_rows: int | None = None
    one: bool = False

    def select(self, *columns: str, **_: Any) -> CafeQuery:
        self.columns = ",".join(columns) if columns else "*"
        return self

    def eq(self, column: str, value: Any) -> CafeQuery:
        self.filters.append(lambda r: _same(r.get(column), value))
        return self

    def neq(self, column: str, value: Any) -> CafeQuery:
        self.filters.append(lambda r: not _same(r.get(column), value))
        return self

    def in_(self, column: str, values: Iterable[Any]) -> CafeQuery:
        wanted = list(values)
        self.filters.append(lambda r: any(_same(r.get(column), v) for v in wanted))
        return self

    def ilike(self, column: str, pattern: str) -> CafeQuery:
        self.db.patterns.append(pattern)
        rx = _like_regex(pattern, fold=True)
        self.filters.append(lambda r: r.get(column) is not None and rx.fullmatch(str(r[column])))
        return self

    def like(self, column: str, pattern: str) -> CafeQuery:
        self.db.patterns.append(pattern)
        rx = _like_regex(pattern, fold=False)
        self.filters.append(lambda r: r.get(column) is not None and rx.fullmatch(str(r[column])))
        return self

    def order(self, column: str, *, desc: bool = False, **_: Any) -> CafeQuery:
        self.order_by.append((column, desc))
        return self

    def limit(self, size: int, **_: Any) -> CafeQuery:
        self.max_rows = size
        return self

    def range(self, start: int, end: int) -> CafeQuery:
        self.start, self.end = start, end
        return self

    def single(self) -> CafeQuery:
        self.one = True
        return self

    def maybe_single(self) -> CafeQuery:
        self.one = True
        return self

    def __getattr__(self, name: str) -> Any:
        if name in ("insert", "upsert", "update", "delete"):
            raise AssertionError(f"trace must not write ({name})")
        raise AttributeError(name)

    def execute(self) -> Response:
        rows = [r for r in self.db.cafes if all(f(r) for f in self.filters)]
        for column, desc in reversed(self.order_by):
            rows.sort(key=lambda r: (r.get(column) is None, r.get(column)), reverse=desc)
        count = len(rows)
        if self.start is not None and self.end is not None:
            rows = rows[self.start : self.end + 1]
        if self.max_rows is not None:
            rows = rows[: self.max_rows]
        if self.columns.strip() not in ("", "*"):
            cols = [c.strip() for c in self.columns.split(",") if c.strip()]
            rows = [{c: r.get(c) for c in cols} for r in rows]
        rows = copy.deepcopy(rows)
        self.db.rows_served += len(rows)
        if self.one:
            return Response(rows[0] if rows else None, count)
        return Response(rows, count)


@dataclass
class CafeDB:
    """Serves ``cafes`` in a deliberately unhelpful physical order (highest id first)."""

    cafes: list[dict[str, Any]]
    patterns: list[str] = field(default_factory=list)
    rows_served: int = 0

    def __post_init__(self) -> None:
        self.cafes = sorted(self.cafes, key=lambda r: -int(r["id"]))

    def table(self, name: str) -> CafeQuery:
        if name != "cafes":
            raise AssertionError(f"find_cafe read an unexpected relation {name!r}")
        return CafeQuery(self)

    def from_(self, name: str) -> CafeQuery:
        return self.table(name)

    def rpc(self, name: str, *_: Any, **__: Any) -> Any:
        raise AssertionError(f"find_cafe called an unexpected function {name!r}")


OFFSET = 100_000  # real ids are shifted up so every distractor sorts before them


def _real_cafes() -> list[dict[str, Any]]:
    data = json.loads((FIXTURES / "task80_cafe_names.json").read_text(encoding="utf-8"))
    return [{"id": int(c["id"]) + OFFSET, "name": c["name"]} for c in data["cafes"]]


def _real_id(name: str) -> int:
    (hit,) = [c["id"] for c in _real_cafes() if c["name"] == name]
    return int(hit)


def _distractors(template: str, n: int, start: int = 1) -> list[dict[str, Any]]:
    return [{"id": start + i, "name": template.format(i=i)} for i in range(n)]


def _find(cafes: list[dict[str, Any]], text: str) -> dict[str, Any]:
    from pipeline.provenance.trace import find_cafe

    return find_cafe(CafeDB(cafes), text)


def _fails(cafes: list[dict[str, Any]], text: str) -> str:
    from pipeline.provenance.trace import TraceError, find_cafe

    with pytest.raises(TraceError) as info:
        find_cafe(CafeDB(cafes), text)
    return str(info.value)


GRUMPY = [
    {"id": 10, "name": "Grumpy Cafe"},
    {"id": 11, "name": "Grumpy Cafe Annex"},
    {"id": 12, "name": "Cafe Grumpy"},
]


@pytest.mark.parametrize(
    "text",
    [
        "Grumpy   Cafe",
        "  Grumpy \t Cafe  ",
        "Grumpy\nCafe",
        "Grumpy Cafe",
        "GRUMPY    cafe",
    ],
    ids=["three-spaces", "tab-and-padding", "newline", "nbsp", "mixed-case"],
)
def test_criterion_2_repeated_internal_spaces_are_collapsed(text: str) -> None:
    assert _find(GRUMPY, text)["id"] == 10


def test_criterion_2_repeated_spaces_still_pick_a_unique_partial() -> None:
    assert _find(GRUMPY, "Cafe   Annex")["id"] == 11


@pytest.mark.parametrize(
    ("text", "name"),
    [
        ("El Rincón Naranjaleño", "El Rincón  Naranjaleño"),
        ("el rincón   naranjaleño", "El Rincón  Naranjaleño"),
        (
            "NYC Manhattan Chinatown - 紐約 華埠 唐人街",
            "NYC Manhattan Chinatown -  紐約 華埠 唐人街",
        ),
    ],
)
def test_criterion_2_real_stored_names_with_double_spaces_are_found(text: str, name: str) -> None:
    assert _find(_real_cafes(), text)["id"] == _real_id(name)


@pytest.mark.parametrize(
    ("text", "name", "template"),
    [
        ("% Arabica", "% Arabica", "Best Arabica Roasters {i}"),
        ("Amiras_cafe", "Amiras_cafe", "Amiras-cafe {i}"),
        ("amiras_", "Amiras_cafe", "Amiras cafe {i}"),
        ("%", "% Arabica", "Plain Coffee {i}"),
        ("_", "Amiras_cafe", "Plain Tea {i}"),
    ],
    ids=["percent-name", "underscore-name", "underscore-prefix", "only-percent", "only-underscore"],
)
def test_criterion_2_percent_and_underscore_are_literal_not_wildcards(
    text: str, name: str, template: str
) -> None:
    """60 distractors (lower ids) match only if the character were a wildcard."""
    cafes = _distractors(template, 60) + _real_cafes()
    assert _find(cafes, text)["id"] == _real_id(name)


def test_criterion_2_backslash_is_literal() -> None:
    cafes = [
        *_distractors("BackSlash Cafe {i}", 60),
        {"id": 900, "name": "BackSlash Cafe"},
        {"id": 901, "name": "Back\\Slash Cafe"},
    ]
    assert _find(cafes, "Back\\Slash Cafe")["id"] == 901
    assert _find(cafes, "back\\")["id"] == 901


STAR_CAFES = [
    *_distractors("Plain Coffee {i}", 3000),
    {"id": 9001, "name": "Star*Bar"},
    {"id": 9002, "name": "StarXBar"},
    {"id": 9003, "name": "Star Big Bar"},
]


def _unescaped_star(pattern: str) -> bool:
    """PostgREST turns EVERY ``*`` into ``%`` before Postgres sees it, so ``\\*`` is no
    escape (it becomes a literal ``%``): a safe pattern holds no ``*`` at all."""
    return "*" in pattern


@pytest.mark.parametrize(
    ("text", "expected"),
    [("Star*Bar", 9001), ("star*bar", 9001), ("*bar", 9001), ("Star**Bar", None)],
)
def test_criterion_2_r2_star_is_literal_not_a_wildcard(text: str, expected: int | None) -> None:
    """PostgREST reads ``*`` in a like pattern as ``%``: a ``*`` typed in a name must
    match only a ``*``."""
    from pipeline.provenance.trace import TraceError, find_cafe

    db = CafeDB(copy.deepcopy(STAR_CAFES))
    if expected is None:
        with pytest.raises(TraceError):
            find_cafe(db, text)
    else:
        assert find_cafe(db, text)["id"] == expected
    for pattern in db.patterns:
        assert not _unescaped_star(pattern), f"unescaped * in ilike pattern {pattern!r}"


@pytest.mark.parametrize("text", ["*", "**", "* *"])
def test_criterion_2_r2_star_input_does_not_page_through_every_cafe(text: str) -> None:
    from pipeline.provenance.trace import TraceError, find_cafe

    db = CafeDB(_distractors("Plain Coffee {i}", 3000))
    with pytest.raises(TraceError):
        find_cafe(db, text)
    assert db.rows_served <= 100, f"{text!r} read {db.rows_served} cafes"
    for pattern in db.patterns:
        assert not _unescaped_star(pattern), f"unescaped * in ilike pattern {pattern!r}"


def test_criterion_2_ilike_patterns_escape_wildcards() -> None:
    """Every pattern sent for a name with ``%``/``_`` carries them escaped."""
    db = CafeDB([{"id": 1, "name": "50%_off"}, {"id": 2, "name": "50xxoff"}])
    from pipeline.provenance.trace import find_cafe

    assert find_cafe(db, "50%_off")["id"] == 1
    assert db.patterns, "find_cafe sent no like/ilike pattern"
    for pattern in db.patterns:
        assert re.search(r"(?<!\\)%_", pattern) is None, pattern
        assert "50\\%\\_off" in pattern, pattern


@pytest.mark.parametrize("name", ["Cafe", "Coffee", "Coffee Shop", "NA", "ROAST", "CHE", "Café"])
def test_criterion_2_real_exact_name_found_beyond_50_partial_candidates(name: str) -> None:
    """Real names whose exact cafe has 55 to 946 partial matches in production."""
    counts = json.loads((FIXTURES / "task80_cafe_names.json").read_text(encoding="utf-8"))[
        "partial_counts"
    ]
    cafes = _distractors("Distractor {i} " + name + " House", counts[name]) + _real_cafes()
    exact = _real_id(name)
    for text in (name, name.lower(), name.upper(), f"  {name}  "):
        assert _find(cafes, text)["id"] == exact, text


@pytest.mark.parametrize("partials", [49, 50, 51, 200])
def test_criterion_2_exact_match_found_on_each_side_of_the_limit(partials: int) -> None:
    cafes = [*_distractors("Joe Coffee Bar {i}", partials), {"id": 50_000, "name": "Joe Coffee"}]
    assert _find(cafes, "joe coffee")["id"] == 50_000


def test_criterion_2_two_exact_names_beyond_the_limit_are_ambiguous() -> None:
    cafes = [
        *_distractors("Joe Coffee Bar {i}", 80),
        {"id": 50_001, "name": "Joe Coffee"},
        {"id": 50_002, "name": "JOE  COFFEE"},
    ]
    message = _fails(cafes, "Joe Coffee")
    assert "50001" in message and "50002" in message


def test_criterion_2_many_partials_without_an_exact_name_are_not_a_pick() -> None:
    _fails(_distractors("Joe Coffee Bar {i}", 80), "Joe Coffee")


def test_criterion_2_real_starbucks_is_ambiguous_not_a_pick() -> None:
    _fails(_real_cafes(), "Starbucks")


@pytest.mark.parametrize("text", ["", "   ", "\t\n"])
def test_criterion_2_blank_input_is_an_error(text: str) -> None:
    _fails(GRUMPY, text)


def test_criterion_2_sweep_every_real_name_finds_its_cafe() -> None:
    """Every sampled real name, as typed, with doubled spaces and in upper case, gives its
    cafe when exactly one cafe has that (whitespace-folded, case-folded) name, else an
    error. Never a different cafe."""
    from pipeline.provenance.trace import TraceError, find_cafe

    cafes = _real_cafes()

    def fold(name: str) -> str:
        return " ".join(name.split()).casefold()

    by_name: dict[str, list[int]] = {}
    for c in cafes:
        by_name.setdefault(fold(c["name"]), []).append(c["id"])
    db = CafeDB(cafes)
    wrong: list[str] = []
    for c in cafes:
        ids = by_name[fold(c["name"])]
        for text in (c["name"], c["name"].replace(" ", "  "), c["name"].upper()):
            if fold(text) != fold(c["name"]):
                continue  # upper() can change length for some scripts
            try:
                got = find_cafe(db, text)["id"]
            except TraceError:
                if len(ids) == 1:
                    wrong.append(f"{text!r}: error, expected {ids[0]}")
                continue
            if len(ids) != 1 or got != ids[0]:
                wrong.append(f"{text!r}: got {got}, expected {ids}")
    assert not wrong, f"{len(wrong)} wrong: {wrong[:10]}"


def test_criterion_2_cli_trace_accepts_a_name_with_repeated_spaces(
    capsys: pytest.CaptureFixture[str],
) -> None:
    t78 = importlib.import_module("tests.test_task78_trace_cli")
    data = t78.trace_json(capsys, "--cafe", "Grumpy    Cafe")
    assert data["cafe"]["id"] == t78.GRUMPY


# --- 3. legacy-path rewrite on Postgres -----------------------------------------------

URL = "https://www.reddit.com/r/AskNYC/comments/t80legacy/"
URL_2 = "https://www.reddit.com/r/AskNYC/comments/t80legacy2/"
KEY_A = "t80:legacy:request-a"
KEY_B = "t80:legacy:request-b"


@pytest.fixture()
def db() -> Iterator[Any]:
    if not DATABASE_URL:
        pytest.skip(f"{ENV_VAR} is not set")
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t80_{uuid.uuid4().hex[:12]}"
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


def _request(conn: Any, key: str) -> int:
    row = conn.execute(
        "insert into harvest_requests (request_key, provider, capability)"
        " values (%s, 'scrapecreators', 'reddit/post-comments') returning id",
        (key,),
    ).fetchone()
    return int(row[0])


def _row(body: str, key: str | None, *, kept: int = 3, url: str = URL) -> Any:
    from pipeline.harvest.document import make_row

    row = make_row(
        source_type="reddit",
        source_name="reddit",
        url=url,
        creator_id=None,
        title="t80",
        body=body,
        published_at=None,
        media_kind=None,
        raw_meta={"comments_kept": kept},
    )
    return replace(row, harvest_request_key=key)


def _load(conn: Any, rows: list[Any], **kw: Any) -> None:
    from pipeline.harvest.sql import render_documents_sql

    for statement in render_documents_sql(rows, **kw):
        conn.execute(statement)


def _state(conn: Any, url: str = URL) -> tuple[Any, Any]:
    row = conn.execute(
        "select body, harvest_request_id from documents where url = %s", (url,)
    ).fetchone()
    return row[0], row[1]


@pytest.mark.postgres
def test_criterion_3_legacy_rewrite_nulls_the_stale_link(db: Any) -> None:
    _request(db, KEY_A)
    _load(db, [_row("first body", KEY_A)])
    _load(db, [_row("legacy rewrite", None, kept=5)], allow_legacy=True)
    assert _state(db) == ("legacy rewrite", None)


@pytest.mark.postgres
def test_criterion_3_unguarded_legacy_rewrite_nulls_the_stale_link(db: Any) -> None:
    _request(db, KEY_A)
    _load(db, [_row("first body", KEY_A, kept=5)])
    _load(db, [_row("allowed downgrade", None, kept=1)], allow_legacy=True, guard_downgrades=False)
    assert _state(db) == ("allowed downgrade", None)


@pytest.mark.postgres
def test_criterion_3_legacy_rerender_of_the_same_body_keeps_the_link(db: Any) -> None:
    a = _request(db, KEY_A)
    _load(db, [_row("same body", KEY_A)])
    _load(db, [_row("same body", None)], allow_legacy=True)
    assert _state(db) == ("same body", a)


@pytest.mark.postgres
def test_criterion_3_refused_legacy_downgrade_keeps_the_link(db: Any) -> None:
    a = _request(db, KEY_A)
    _load(db, [_row("five comments", KEY_A, kept=5)])
    _load(db, [_row("one comment", None, kept=1)], allow_legacy=True)
    assert _state(db) == ("five comments", a)


@pytest.mark.postgres
def test_criterion_3_keyed_rewrite_after_a_legacy_rewrite_links_again(db: Any) -> None:
    _request(db, KEY_A)
    b = _request(db, KEY_B)
    _load(db, [_row("first body", KEY_A)])
    _load(db, [_row("legacy rewrite", None, kept=5)], allow_legacy=True)
    _load(db, [_row("keyed rewrite", KEY_B, kept=6)])
    assert _state(db) == ("keyed rewrite", b)


@pytest.mark.postgres
def test_criterion_3_legacy_rewrite_twice_gives_the_same_row(db: Any) -> None:
    _request(db, KEY_A)
    _load(db, [_row("first body", KEY_A)])
    _load(db, [_row("legacy rewrite", None, kept=5)], allow_legacy=True)
    first = db.execute("select * from documents where url = %s", (URL,)).fetchone()
    _load(db, [_row("legacy rewrite", None, kept=5)], allow_legacy=True)
    again = db.execute("select * from documents where url = %s", (URL,)).fetchone()
    assert first == again
    assert _state(db) == ("legacy rewrite", None)


@pytest.mark.postgres
def test_criterion_3_mixed_batch_links_keyed_rows_and_nulls_legacy_rewrites(db: Any) -> None:
    _request(db, KEY_A)
    b = _request(db, KEY_B)
    _load(db, [_row("first body", KEY_A), _row("other first", KEY_A, url=URL_2)])
    _load(
        db,
        [_row("legacy rewrite", None, kept=5), _row("keyed rewrite", KEY_B, kept=5, url=URL_2)],
        allow_legacy=True,
    )
    assert _state(db) == ("legacy rewrite", None)
    assert _state(db, URL_2) == ("keyed rewrite", b)


@pytest.mark.postgres
def test_criterion_3_no_document_keeps_a_link_to_a_request_that_did_not_write_its_body(
    db: Any,
) -> None:
    """Sweep: after every legacy rewrite in a mixed sequence, each linked document's body
    was written by the request it points at."""
    ids = {KEY_A: _request(db, KEY_A), KEY_B: _request(db, KEY_B)}
    writer: dict[str, int | None] = {}
    steps: list[tuple[str, str | None, int]] = [
        ("v1", KEY_A, 3),
        ("v2", None, 4),
        ("v2", None, 4),
        ("v3", KEY_B, 5),
        ("v3", None, 5),
        ("v4", None, 2),  # refused downgrade: v3 and its link stay
        ("v5", None, 6),
    ]
    for body, key, kept in steps:
        before = _state(db) if writer else None
        _load(db, [_row(body, key, kept=kept)], allow_legacy=key is None)
        after = _state(db)
        if before is None or after[0] != before[0]:
            writer[after[0]] = ids[key] if key else None
        assert after[1] == writer[after[0]], f"after {body!r}/{key}: {after}"
