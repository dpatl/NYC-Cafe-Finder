"""Acceptance tests for task 78, criterion 3: ``python -m pipeline trace``.

Pinned for the implementer:

``python -m pipeline trace --cafe <id|name> [--attr <attribute>] [--json]`` goes through
``pipeline.cli.main(argv, env=..., client_factory=...)`` like ``run``: it needs exactly
the settings ``run`` needs (``SUPABASE_URL`` and ``SUPABASE_SERVICE_KEY``; missing ones exit
3 with the usual hint and no client is built) and nothing else, and every byte it writes
goes through the CLI's key redaction (raw and JSON-escaped forms).

It only reads, through the client, the task 77 relations that exist today: ``cafes``,
the ``attribute_evidence`` view (or the ``trace_cafe`` function, same rows) and
``harvest_requests``. Per datapoint (one active mention attribute) it reports value,
verbatim quote, locator and a link (a Reddit comment's permalink; else the document url
with the section), account, published and collected dates, harvest provider, capability,
request id (``harvest_request_id``) and provider request id, query, mention id and review
status. When a locator carries a ``request_key`` (task 78 per-section provenance), the
harvest fields come from THAT ``harvest_requests`` row, not the document's latest
request: a caption quote shows its ``tiktok/user-videos`` fetch even though the
document's body was last written by ``tiktok/video``.

``--json`` prints one JSON object ``{"cafe": {"id", "name"}, "datapoints": [...]}``; each
datapoint has at least the keys in ``DATAPOINT_KEYS``. ``--attr`` keeps one attribute.

Cafe selection: an all-digit ``--cafe`` is an id; otherwise the name is matched
case-insensitively with surrounding whitespace ignored, an exact name wins over longer
names containing it, several cafes with that exact name are an error listing every
candidate id (no guess), and no match is an error. Errors exit non-zero (not 0, not 3)
with a message on stderr; ``trace`` without ``--cafe`` is a usage error (exit 2). A cafe
with no datapoints exits 0 with an empty list.

The client is an in-memory fake (``TraceDB``) that serves live-shaped rows; it has no
write verbs, and sockets are blocked.
"""

from __future__ import annotations

import copy
import json
import re
from collections.abc import Iterable, Mapping
from dataclasses import dataclass, field
from typing import Any

import pytest

from pipeline.settings import Settings
from tests.task78_support import block_network

URL = "https://example.supabase.co"
SECRET = "sb-secret-task78-trace-0123456789"
ESCAPING_SECRET = 'k"ey\\task78-trace-quote'
REDACTED = "[REDACTED]"

GRUMPY = 4101
GRUMPY_ANNEX = 4103
JOE_A, JOE_B = 4201, 4202
QUIET = 4301
TIKTOK_URL = "https://www.tiktok.com/@t78creator/video/7700000000000000078"
REDDIT_URL = "https://www.reddit.com/r/Brooklyn/comments/t78post/"
PERMALINK = "https://www.reddit.com/r/Brooklyn/comments/t78post/laptop_cafes/c78aaa/"
FEED_KEY = "t78:scrapecreators:tiktok/user-videos:7700000000000000078"
VIDEO_KEY = "t78:scrapecreators:tiktok/video:7700000000000000078"

DATAPOINT_KEYS = frozenset(
    {
        "attribute",
        "value",
        "quote",
        "locator",
        "link",
        "document_url",
        "account_handle",
        "published_at",
        "collected_at",
        "harvest_provider",
        "harvest_capability",
        "harvest_request_id",
        "external_request_id",
        "harvest_query",
        "mention_id",
        "needs_review",
    }
)

CAFES = [
    {"id": GRUMPY, "name": "Grumpy Cafe", "borough": "Brooklyn", "match_exclude": None},
    {"id": GRUMPY_ANNEX, "name": "Grumpy Cafe Annex", "borough": "Brooklyn", "match_exclude": None},
    {"id": JOE_A, "name": "Joe Coffee", "borough": "Manhattan", "match_exclude": None},
    {"id": JOE_B, "name": "Joe Coffee", "borough": "Brooklyn", "match_exclude": None},
    {"id": QUIET, "name": "Quiet Corner", "borough": "Queens", "match_exclude": None},
]

HARVEST_REQUESTS = [
    {
        "id": 800,
        "request_key": FEED_KEY,
        "provider": "scrapecreators",
        "capability": "tiktok/user-videos",
        "query_or_params": {"handle": "t78creator", "aweme_id": "7700000000000000078"},
        "external_request_id": "req-t78-feed",
        "fetched_at": "2026-11-29T10:00:00+00:00",
        "credits": 1,
        "factory_task_id": 34,
        "factory_run_id": 208,
        "notes": None,
    },
    {
        "id": 801,
        "request_key": VIDEO_KEY,
        "provider": "scrapecreators",
        "capability": "tiktok/video",
        "query_or_params": {"aweme_id": "7700000000000000078"},
        "external_request_id": "req-t78-video",
        "fetched_at": "2026-12-02T10:00:00+00:00",
        "credits": 1,
        "factory_task_id": 76,
        "factory_run_id": 461,
        "notes": None,
    },
    {
        "id": 802,
        "request_key": "t78:scrapecreators:reddit/post-comments:t78post",
        "provider": "scrapecreators",
        "capability": "reddit/post-comments",
        "query_or_params": {"post_id": "t78post", "subreddit": "Brooklyn"},
        "external_request_id": None,
        "fetched_at": "2026-11-29T11:00:00+00:00",
        "credits": None,
        "factory_task_id": 34,
        "factory_run_id": 208,
        "notes": None,
    },
]


def _evidence(
    *,
    attribute: str,
    value: object,
    quote: str,
    locator: dict[str, object],
    mention_id: int,
    needs_review: bool,
    tiktok: bool,
    cafe_id: int = GRUMPY,
) -> dict[str, Any]:
    """One ``attribute_evidence`` row; the harvest columns are the DOCUMENT's request."""
    request = HARVEST_REQUESTS[1] if tiktok else HARVEST_REQUESTS[2]
    return {
        "cafe_id": cafe_id,
        "cafe_name": next(c["name"] for c in CAFES if c["id"] == cafe_id),
        "attribute": attribute,
        "value": value,
        "quote": quote,
        "locator": locator,
        "document_url": TIKTOK_URL if tiktok else REDDIT_URL,
        "source_type": "video" if tiktok else "reddit",
        "platform": "tiktok" if tiktok else "reddit",
        "account_handle": "t78creator" if tiktok else "r/Brooklyn",
        "account_url": "https://www.tiktok.com/@t78creator"
        if tiktok
        else "https://www.reddit.com/r/Brooklyn/",
        "creator_name": "T78 Creator" if tiktok else None,
        "published_at": "2026-11-20T15:04:05+00:00" if tiktok else "2026-10-01T09:00:00+00:00",
        "collected_at": "2026-12-02T10:05:00+00:00" if tiktok else "2026-11-29T11:05:00+00:00",
        "harvest_provider": request["provider"],
        "harvest_capability": request["capability"],
        "harvest_query": request["query_or_params"],
        "external_request_id": request["external_request_id"],
        "mention_id": mention_id,
        "match_rule": "auto" if not needs_review else "review",
        "needs_review": needs_review,
        "document_id": 9001 if tiktok else 9002,
        "harvest_request_id": request["id"],
        "harvest_fetched_at": request["fetched_at"],
        "harvest_credits": request["credits"],
        "harvest_factory_task_id": request["factory_task_id"],
        "harvest_factory_run_id": request["factory_run_id"],
        "harvest_notes": None,
    }


WIFI_TIKTOK = _evidence(
    attribute="wifi",
    value="good",
    quote="the wifi is fast and free",
    locator={"found": True, "section": "transcript", "request_key": VIDEO_KEY},
    mention_id=5001,
    needs_review=False,
    tiktok=True,
)
OUTLETS_CAPTION = _evidence(
    attribute="outlets",
    value="many",
    quote="outlets under every table",
    locator={"found": True, "section": "caption", "request_key": FEED_KEY},
    mention_id=5001,
    needs_review=False,
    tiktok=True,
)
WIFI_REDDIT = _evidence(
    attribute="wifi",
    value="good",
    quote="good wifi, and lots of seating",
    locator={"found": True, "section": "comment", "comment_permalink": PERMALINK},
    mention_id=5002,
    needs_review=True,
    tiktok=False,
)
JOE_NOISE = _evidence(
    attribute="noise",
    value="loud",
    quote="it gets loud",
    locator={"found": True, "section": "comment", "comment_permalink": PERMALINK},
    mention_id=5003,
    needs_review=False,
    tiktok=False,
    cafe_id=JOE_A,
)
EVIDENCE = [WIFI_TIKTOK, OUTLETS_CAPTION, WIFI_REDDIT, JOE_NOISE]


# --- the fake client ---------------------------------------------------------------


@dataclass
class Response:
    data: Any
    count: int | None = None


def _like(pattern: str, value: object, *, fold: bool) -> bool:
    regex = "".join(
        ".*" if ch == "%" else "." if ch == "_" else re.escape(ch) for ch in str(pattern)
    )
    flags = re.IGNORECASE | re.DOTALL if fold else re.DOTALL
    return value is not None and re.fullmatch(regex, str(value), flags) is not None


def _same(a: object, b: object) -> bool:
    return a == b or str(a) == str(b)


@dataclass
class Query:
    db: TraceDB
    rows: list[dict[str, Any]]
    filters: list[Any] = field(default_factory=list)
    columns: str = "*"
    start: int | None = None
    end: int | None = None
    max_rows: int | None = None
    one: bool = False

    def select(self, *columns: str, **_: Any) -> Query:
        self.columns = ",".join(columns) if columns else "*"
        return self

    def eq(self, column: str, value: Any) -> Query:
        self.filters.append(lambda r: _same(r.get(column), value))
        return self

    def neq(self, column: str, value: Any) -> Query:
        self.filters.append(lambda r: not _same(r.get(column), value))
        return self

    def ilike(self, column: str, pattern: str) -> Query:
        self.filters.append(lambda r: _like(pattern, r.get(column), fold=True))
        return self

    def like(self, column: str, pattern: str) -> Query:
        self.filters.append(lambda r: _like(pattern, r.get(column), fold=False))
        return self

    def in_(self, column: str, values: Iterable[Any]) -> Query:
        wanted = list(values)
        self.filters.append(lambda r: any(_same(r.get(column), v) for v in wanted))
        return self

    def is_(self, column: str, value: Any) -> Query:
        if str(value).lower() in ("null", "none"):
            self.filters.append(lambda r: r.get(column) is None)
        return self

    def order(self, *_: Any, **__: Any) -> Query:
        return self

    def limit(self, size: int, **_: Any) -> Query:
        self.max_rows = size
        return self

    def range(self, start: int, end: int) -> Query:
        self.start, self.end = start, end
        return self

    def single(self) -> Query:
        self.one = True
        return self

    def maybe_single(self) -> Query:
        self.one = True
        return self

    def __getattr__(self, name: str) -> Any:
        if name in ("insert", "upsert", "update", "delete"):
            raise AssertionError(f"trace must not write ({name})")
        raise AttributeError(name)

    def execute(self) -> Response:
        rows = [r for r in self.rows if all(f(r) for f in self.filters)]
        if self.start is not None and self.end is not None:
            rows = rows[self.start : self.end + 1]
        if self.max_rows is not None:
            rows = rows[: self.max_rows]
        if self.columns.strip() not in ("", "*"):
            cols = [c.strip() for c in self.columns.split(",") if c.strip()]
            rows = [{c: r.get(c) for c in cols} for r in rows]
        rows = copy.deepcopy(rows)
        if self.one:
            return Response(rows[0] if rows else None)
        return Response(rows)


@dataclass
class TraceDB:
    cafes: list[dict[str, Any]] = field(default_factory=lambda: copy.deepcopy(CAFES))
    evidence: list[dict[str, Any]] = field(default_factory=lambda: copy.deepcopy(EVIDENCE))
    requests: list[dict[str, Any]] = field(default_factory=lambda: copy.deepcopy(HARVEST_REQUESTS))
    calls: list[str] = field(default_factory=list)

    def table(self, name: str) -> Query:
        self.calls.append(name)
        sources = {
            "cafes": self.cafes,
            "attribute_evidence": self.evidence,
            "harvest_requests": self.requests,
            "cafe_field_provenance": [],
        }
        if name not in sources:
            raise AssertionError(f"trace read an unexpected relation {name!r}")
        return Query(self, sources[name])

    def from_(self, name: str) -> Query:
        return self.table(name)

    def rpc(self, name: str, params: Mapping[str, Any] | None = None, **_: Any) -> Query:
        self.calls.append(f"rpc:{name}")
        if name != "trace_cafe":
            raise AssertionError(f"unexpected function {name!r}")
        params = dict(params or {})
        cafe_id = params.get("p_cafe_id")
        attribute = params.get("p_attribute")
        rows = [
            r
            for r in self.evidence
            if _same(r["cafe_id"], cafe_id) and (attribute is None or r["attribute"] == attribute)
        ]
        return Query(self, sorted(rows, key=lambda r: (r["attribute"], r["mention_id"])))


@dataclass
class Factory:
    db: TraceDB = field(default_factory=TraceDB)
    settings: list[Settings] = field(default_factory=list)

    def __call__(self, settings: Settings) -> Any:
        self.settings.append(settings)
        return self.db


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)
    for name in ("SUPABASE_URL", "SUPABASE_SERVICE_KEY", "GITHUB_STEP_SUMMARY"):
        monkeypatch.delenv(name, raising=False)


def env(key: str = SECRET) -> dict[str, str]:
    return {"SUPABASE_URL": URL, "SUPABASE_SERVICE_KEY": key}


def trace(
    capsys: pytest.CaptureFixture[str],
    *args: str,
    factory: Factory | None = None,
    environment: dict[str, str] | None = None,
) -> tuple[int, str, str]:
    from pipeline.cli import main

    code = main(
        ["trace", *args],
        env=env() if environment is None else environment,
        client_factory=factory or Factory(),
    )
    out, err = capsys.readouterr()
    return code, out, err


def trace_json(capsys: pytest.CaptureFixture[str], *args: str, **kw: Any) -> dict[str, Any]:
    code, out, err = trace(capsys, *args, "--json", **kw)
    assert code == 0, err
    data = json.loads(out)
    assert isinstance(data, dict)
    return data


def _points(data: Mapping[str, Any]) -> list[dict[str, Any]]:
    points = data["datapoints"]
    assert isinstance(points, list)
    return points


def _point(data: Mapping[str, Any], attribute: str, mention_id: int) -> dict[str, Any]:
    (hit,) = [
        p for p in _points(data) if p["attribute"] == attribute and p["mention_id"] == mention_id
    ]
    return hit


# --- JSON mode -----------------------------------------------------------------------


def test_criterion_3_json_lists_every_datapoint_with_its_chain(
    capsys: pytest.CaptureFixture[str],
) -> None:
    data = trace_json(capsys, "--cafe", str(GRUMPY))
    assert data["cafe"] == {"id": GRUMPY, "name": "Grumpy Cafe"} or (
        data["cafe"]["id"] == GRUMPY and data["cafe"]["name"] == "Grumpy Cafe"
    )
    points = _points(data)
    assert len(points) == 3
    for point in points:
        assert DATAPOINT_KEYS <= set(point), DATAPOINT_KEYS - set(point)
    wifi = _point(data, "wifi", 5001)
    assert wifi["value"] == "good"
    assert wifi["quote"] == "the wifi is fast and free"
    assert wifi["locator"]["section"] == "transcript"
    assert wifi["document_url"] == TIKTOK_URL
    assert wifi["account_handle"] == "t78creator"
    assert str(wifi["published_at"]).startswith("2026-11-20")
    assert str(wifi["collected_at"]).startswith("2026-12-02")
    assert wifi["harvest_provider"] == "scrapecreators"
    assert wifi["harvest_capability"] == "tiktok/video"
    assert wifi["harvest_request_id"] == 801
    assert wifi["external_request_id"] == "req-t78-video"
    assert wifi["harvest_query"] == {"aweme_id": "7700000000000000078"}
    assert wifi["needs_review"] is False


def test_criterion_3_caption_datapoint_traces_to_its_own_section_request(
    capsys: pytest.CaptureFixture[str],
) -> None:
    outlets = _point(trace_json(capsys, "--cafe", str(GRUMPY)), "outlets", 5001)
    assert outlets["harvest_capability"] == "tiktok/user-videos"
    assert outlets["harvest_request_id"] == 800
    assert outlets["external_request_id"] == "req-t78-feed"
    assert outlets["harvest_query"] == HARVEST_REQUESTS[0]["query_or_params"]


def test_criterion_3_links_are_permalinks_or_url_with_section(
    capsys: pytest.CaptureFixture[str],
) -> None:
    data = trace_json(capsys, "--cafe", str(GRUMPY))
    assert _point(data, "wifi", 5002)["link"] == PERMALINK
    link = _point(data, "wifi", 5001)["link"]
    assert isinstance(link, str)
    assert link.startswith(TIKTOK_URL)
    assert "transcript" in link


def test_criterion_3_review_status_is_reported(capsys: pytest.CaptureFixture[str]) -> None:
    data = trace_json(capsys, "--cafe", str(GRUMPY))
    assert _point(data, "wifi", 5002)["needs_review"] is True
    assert _point(data, "wifi", 5001)["needs_review"] is False


def test_criterion_3_attr_keeps_one_attribute(capsys: pytest.CaptureFixture[str]) -> None:
    data = trace_json(capsys, "--cafe", str(GRUMPY), "--attr", "wifi")
    assert sorted(p["mention_id"] for p in _points(data)) == [5001, 5002]
    assert {p["attribute"] for p in _points(data)} == {"wifi"}


def test_criterion_3_cafe_without_datapoints_is_an_empty_list(
    capsys: pytest.CaptureFixture[str],
) -> None:
    data = trace_json(capsys, "--cafe", str(QUIET))
    assert _points(data) == []


def test_criterion_3_trace_never_writes(capsys: pytest.CaptureFixture[str]) -> None:
    factory = Factory()
    trace_json(capsys, "--cafe", "Grumpy Cafe", factory=factory)
    assert factory.db.calls, "trace read nothing through the client"


# --- text mode ---------------------------------------------------------------------


def test_criterion_3_text_mode_prints_the_whole_chain(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, out, err = trace(capsys, "--cafe", str(GRUMPY))
    assert code == 0, err
    for expected in (
        "Grumpy Cafe",
        "wifi",
        "outlets",
        "good",
        "the wifi is fast and free",
        "good wifi, and lots of seating",
        PERMALINK,
        TIKTOK_URL,
        "transcript",
        "caption",
        "t78creator",
        "r/Brooklyn",
        "2026-11-20",
        "2026-12-02",
        "scrapecreators",
        "tiktok/video",
        "tiktok/user-videos",
        "reddit/post-comments",
        "req-t78-video",
        "req-t78-feed",
        "801",
        "800",
        "aweme_id",
        "5001",
        "5002",
    ):
        assert expected in out, expected
    assert re.search(r"needs[ _]review", out, re.IGNORECASE), "review status missing"


def test_criterion_3_text_mode_attr_uses_the_section_request(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, out, err = trace(capsys, "--cafe", str(GRUMPY), "--attr", "outlets")
    assert code == 0, err
    assert "tiktok/user-videos" in out
    assert "req-t78-feed" in out
    assert "req-t78-video" not in out
    assert "the wifi is fast" not in out


# --- cafe name matching ----------------------------------------------------------------


def test_criterion_3_name_matches_case_and_space_insensitively(
    capsys: pytest.CaptureFixture[str],
) -> None:
    data = trace_json(capsys, "--cafe", "  grumpy CAFE ")
    assert data["cafe"]["id"] == GRUMPY
    assert len(_points(data)) == 3


def test_criterion_3_exact_name_wins_over_longer_names(
    capsys: pytest.CaptureFixture[str],
) -> None:
    data = trace_json(capsys, "--cafe", "Grumpy Cafe")
    assert data["cafe"]["id"] == GRUMPY


def test_criterion_3_ambiguous_name_lists_candidates_and_does_not_guess(
    capsys: pytest.CaptureFixture[str],
) -> None:
    code, out, err = trace(capsys, "--cafe", "joe coffee", "--json")
    assert code not in (0, 3)
    assert str(JOE_A) in err and str(JOE_B) in err
    assert "it gets loud" not in out


def test_criterion_3_unknown_name_is_an_error(capsys: pytest.CaptureFixture[str]) -> None:
    code, _out, err = trace(capsys, "--cafe", "No Such Cafe Anywhere")
    assert code not in (0, 3)
    assert "No Such Cafe Anywhere" in err


def test_criterion_3_unknown_id_is_an_error(capsys: pytest.CaptureFixture[str]) -> None:
    code, _out, err = trace(capsys, "--cafe", "999999")
    assert code not in (0, 3)
    assert "999999" in err


def test_criterion_3_missing_cafe_is_a_usage_error(capsys: pytest.CaptureFixture[str]) -> None:
    code, _out, err = trace(capsys)
    assert code == 2
    assert "--cafe" in err


# --- settings and redaction -------------------------------------------------------------


def test_criterion_3_missing_settings_exit_3_without_a_client(
    capsys: pytest.CaptureFixture[str],
) -> None:
    factory = Factory()
    code, _out, err = trace(
        capsys, "--cafe", str(GRUMPY), factory=factory, environment={"SUPABASE_URL": URL}
    )
    assert code == 3
    assert "SUPABASE_SERVICE_KEY" in err
    assert factory.settings == []


def test_criterion_3_needs_no_settings_beyond_run(capsys: pytest.CaptureFixture[str]) -> None:
    factory = Factory()
    code, _out, err = trace(capsys, "--cafe", str(GRUMPY), factory=factory, environment=env())
    assert code == 0, err
    assert factory.settings == [Settings(supabase_url=URL, supabase_service_key=SECRET)]


@pytest.mark.parametrize("key", [SECRET, ESCAPING_SECRET])
@pytest.mark.parametrize("as_json", [False, True])
def test_criterion_3_output_is_redacted(
    capsys: pytest.CaptureFixture[str], key: str, as_json: bool
) -> None:
    db = TraceDB()
    db.evidence[0]["quote"] = f"wifi password is {key} lol"
    db.evidence[0]["harvest_query"] = {"token": key}
    args = ["--cafe", str(GRUMPY)] + (["--json"] if as_json else [])
    code, out, err = trace(capsys, *args, factory=Factory(db), environment=env(key))
    assert code == 0, err
    tail = "task78-trace-quote" if key == ESCAPING_SECRET else key
    assert tail not in out and tail not in err
    assert REDACTED in out


def test_criterion_3_help_lists_trace(capsys: pytest.CaptureFixture[str]) -> None:
    from pipeline.cli import main

    assert main(["--help"], env={}) == 0
    assert "trace" in capsys.readouterr().out
