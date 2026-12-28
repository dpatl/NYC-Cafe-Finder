"""Task 186, criterion 4: one ``harvest_requests`` record per Reddit search-posts call.

Criterion 4: harvest prepare writes one ``harvest_requests`` row for each reddit
search-posts call (not only post-comments), with a test, so credits by capability can
be rebuilt from ``harvest_requests``.

Interface (the implementer builds it in ``pipeline.harvest.prepare``): the agent saves
each scrapecreators ``reddit/search-posts`` response in the ``--raw`` directory of a
``--kind reddit`` run, next to the ``reddit/post-comments`` files, as the response
(``{"success", "posts": [...], "after"}``) plus the usual optional ``"harvest"`` block
(``capability``, ``params`` with the search's ``query`` / ``subreddit`` / ``sort``,
``credits``, ``fetched_at``, ``factory_task_id``, ``factory_run_id``). Prepare then:

- writes exactly one record per search file to ``harvest_requests.json``, provider
  ``scrapecreators``, capability ``reddit/search-posts``, with the search parameters in
  ``query_or_params`` and the ``harvest`` block's credits and factory ids; a file with
  a ``posts`` list and no ``post`` is a search even without the block;
- renders it as an idempotent ``insert into harvest_requests ... on conflict
  (request_key) do nothing`` in a numbered SQL file, also when the directory holds no
  post-comments file at all; it makes no ``documents`` row (search results are not
  documents) and stores no Reddit author;
- leaves the post-comments records, documents and keys exactly as they are without the
  search files;
- keys are stable: the same file prepared again (or under another file name) gives the
  same ``request_key``, two different calls never share one, and a copied file gives
  one record, so re-preparing and re-loading never duplicates a row.

``tests/fixtures/firecrawl/reddit_search_posts.json`` is invented, in the shape of the
Alexandria ``scrapecreators reddit/search-posts`` contract (records under ``posts``,
``after`` for the next page). Postgres checks run when ``TEST_DATABASE_URL`` is set.
"""

from __future__ import annotations

import copy
import importlib
import json
import uuid
from collections import Counter
from collections.abc import Iterator, Mapping
from pathlib import Path
from typing import Any

import pytest

from pipeline.harvest import prepare
from tests.harvest_support import REDDIT_PERSONAL_VALUES, load_json
from tests.task78_support import (
    REQUEST_FIELDS,
    block_network,
    raw_metas,
    requests_file,
    sql_text,
)
from tests.test_task54_postgres import DATABASE_URL, MIGRATIONS, SCHEMA_MIGRATIONS

SEARCH = "reddit/search-posts"
COMMENTS = "reddit/post-comments"
SEARCH_AUTHORS = ("searchauthorone", "t2_5se4rc", "searchauthortwo", "t2_7ab1cd")


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _search(
    query: str = "laptop friendly cafe yorkville",
    *,
    subreddit: str | None = "uppereastside",
    after: str | None = None,
    harvest: bool = True,
    credits: int = 1,
) -> dict[str, Any]:
    page: dict[str, Any] = load_json("reddit_search_posts.json")
    if harvest:
        params: dict[str, Any] = {"query": query, "sort": "relevance"}
        if subreddit is not None:
            params["subreddit"] = subreddit
        if after is not None:
            params["after"] = after
        page["harvest"] = {
            "capability": SEARCH,
            "params": params,
            "credits": credits,
            "fetched_at": "2026-12-17T10:00:00Z",
            "factory_task_id": 186,
            "factory_run_id": 1392,
        }
    return page


def _comments(credits: int = 1) -> dict[str, Any]:
    page: dict[str, Any] = load_json("reddit_post_comments.json")
    page["harvest"] = {
        "credits": credits,
        "fetched_at": "2026-12-17T10:05:00Z",
        "factory_task_id": 186,
        "factory_run_id": 1392,
    }
    return page


def _prepare(tmp_path: Path, files: Mapping[str, Mapping[str, Any]], name: str = "out") -> Path:
    """Run prepare --kind reddit on ``files`` (file name -> raw page); returns --out."""
    raw = tmp_path / f"raw_{name}"
    raw.mkdir(parents=True)
    for file_name, page in files.items():
        (raw / file_name).write_text(json.dumps(page), encoding="utf-8")
    cafes = tmp_path / f"cafes_{name}.json"
    cafes.write_text("null", encoding="utf-8")
    out = tmp_path / name
    code = prepare.main(
        ["--kind", "reddit", "--raw", str(raw), "--cafes", str(cafes), "--out", str(out)]
    )
    assert code == prepare.EXIT_OK, f"prepare exited {code}"
    return out


def _stats(out: Path) -> dict[str, int]:
    data: dict[str, int] = json.loads((out / "stats.json").read_text(encoding="utf-8"))
    return data


def _by_capability(records: list[dict[str, Any]], capability: str) -> list[dict[str, Any]]:
    return [r for r in records if r["capability"] == capability]


# --- Criterion 4: one record per search call -----------------------------------------


def test_criterion_4_one_record_per_search_call_alongside_post_comments(tmp_path: Path) -> None:
    out = _prepare(
        tmp_path,
        {
            "001_search.json": _search("laptop friendly cafe yorkville"),
            "002_search.json": _search("coffee shop to work lenox hill"),
            "003_comments.json": _comments(),
        },
    )
    records = requests_file(out)
    assert len(_by_capability(records, SEARCH)) == 2
    assert len(_by_capability(records, COMMENTS)) == 1
    assert len(records) == 3
    assert _stats(out)["harvest_requests"] == 3
    assert _stats(out)["documents"] == 1


def test_criterion_4_search_record_holds_the_call(tmp_path: Path) -> None:
    out = _prepare(tmp_path, {"001.json": _search("laptop friendly cafe yorkville")})
    (record,) = _by_capability(requests_file(out), SEARCH)
    assert set(record) == REQUEST_FIELDS
    assert record["provider"] == "scrapecreators"
    assert record["credits"] == 1
    assert record["factory_task_id"] == 186
    assert record["factory_run_id"] == 1392
    assert record["fetched_at"] is not None and record["fetched_at"].startswith("2026-12-17")
    params = record["query_or_params"]
    assert params["query"] == "laptop friendly cafe yorkville"
    assert params["subreddit"] == "uppereastside"
    assert params["sort"] == "relevance"
    assert record["request_key"].startswith("scrapecreators:reddit/search-posts:")


def test_criterion_4_a_posts_list_without_a_post_is_a_search_even_without_harvest(
    tmp_path: Path,
) -> None:
    out = _prepare(tmp_path, {"001.json": _search(harvest=False)})
    records = requests_file(out)
    assert [r["capability"] for r in records] == [SEARCH]
    assert records[0]["provider"] == "scrapecreators"


def test_criterion_4_search_only_directory_still_renders_the_insert(tmp_path: Path) -> None:
    out = _prepare(tmp_path, {"001.json": _search(), "002.json": _search("study spot uws")})
    keys = [r["request_key"] for r in requests_file(out)]
    sql = sql_text(out)
    assert _stats(out)["documents"] == 0
    assert "insert into harvest_requests" in sql
    assert "on conflict (request_key) do nothing" in sql
    for key in keys:
        assert f"'{key}'" in sql, key
    assert "insert into documents" not in sql


def test_criterion_4_every_search_record_is_rendered_once_in_the_sql(tmp_path: Path) -> None:
    out = _prepare(
        tmp_path,
        {"001.json": _search("a"), "002.json": _comments(), "003.json": _search("b")},
    )
    sql = sql_text(out)
    inserts = "\n".join(
        part.split("on conflict (request_key) do nothing", 1)[0]
        for part in sql.split("insert into harvest_requests")[1:]
    )
    records = requests_file(out)
    # A search record links no document, so its key appears only in the insert.
    for record in _by_capability(records, SEARCH):
        assert sql.count(f"'{record['request_key']}'") == 1, record["request_key"]
    # A post-comments key is also looked up by its document (task 78); it is still
    # inserted exactly once.
    for record in records:
        assert inserts.count(f"'{record['request_key']}'") == 1, record["request_key"]


def test_criterion_4_search_results_make_no_documents(tmp_path: Path) -> None:
    out = _prepare(tmp_path, {"001.json": _search()})
    sql = sql_text(out)
    assert "1s9yv01" not in sql.split("insert into harvest_requests")[0]
    assert "Looking for somewhere with wifi" not in sql
    assert _stats(out)["documents"] == 0


def test_criterion_4_no_reddit_author_reaches_any_output(tmp_path: Path) -> None:
    out = _prepare(tmp_path, {"001.json": _search(), "002.json": _comments()})
    text = "\n".join(p.read_text(encoding="utf-8") for p in sorted(out.iterdir()) if p.is_file())
    for value in (*SEARCH_AUTHORS, *REDDIT_PERSONAL_VALUES):
        if value == "Lower East Side":  # a flair that is also a place name
            continue
        assert value not in text, value


def test_criterion_4_credits_by_capability_rebuild_from_the_records(tmp_path: Path) -> None:
    out = _prepare(
        tmp_path,
        {
            "001.json": _search("a"),
            "002.json": _search("b"),
            "003.json": _search("c", credits=0),
            "004.json": _comments(),
        },
    )
    credits: Counter[str] = Counter()
    for record in requests_file(out):
        credits[record["capability"]] += record["credits"] or 0
    assert credits == Counter({SEARCH: 2, COMMENTS: 1})


# --- Criterion 4: post-comments untouched ---------------------------------------------


def test_criterion_4_post_comments_records_and_sql_are_unchanged_by_search_files(
    tmp_path: Path,
) -> None:
    alone = _prepare(tmp_path, {"002.json": _comments()}, name="alone")
    mixed = _prepare(tmp_path, {"001.json": _search(), "002.json": _comments()}, name="mixed")
    assert _by_capability(requests_file(mixed), COMMENTS) == requests_file(alone)
    assert raw_metas(sql_text(mixed)) == raw_metas(sql_text(alone))
    assert _stats(mixed)["documents"] == _stats(alone)["documents"] == 1


# --- Criterion 4: stable keys, no duplicates ------------------------------------------


def test_criterion_4_re_preparing_gives_the_same_records(tmp_path: Path) -> None:
    files = {"001.json": _search(), "002.json": _comments()}
    first = _prepare(tmp_path, files, name="first")
    second = _prepare(tmp_path, copy.deepcopy(files), name="second")
    assert requests_file(first) == requests_file(second)
    assert sql_text(first) == sql_text(second)


def test_criterion_4_key_does_not_depend_on_the_file_name(tmp_path: Path) -> None:
    a = _prepare(tmp_path, {"001.json": _search()}, name="a")
    b = _prepare(tmp_path, {"search_yorkville.json": _search()}, name="b")
    assert [r["request_key"] for r in requests_file(a)] == [
        r["request_key"] for r in requests_file(b)
    ]


@pytest.mark.parametrize(
    ("one", "two"),
    [
        ({"query": "laptop cafe"}, {"query": "laptop cafes"}),
        ({"query": "laptop cafe"}, {"query": "Laptop Cafe"}),
        (
            {"query": "laptop cafe", "subreddit": "uws"},
            {"query": "laptop cafe", "subreddit": "nyc"},
        ),
        ({"query": "laptop cafe"}, {"query": "laptop cafe", "after": "t3_1s9yv02"}),
    ],
    ids=["other-query", "case-only", "other-subreddit", "next-page"],
)
def test_criterion_4_two_different_calls_never_share_a_key(
    tmp_path: Path, one: dict[str, str], two: dict[str, str]
) -> None:
    out = _prepare(
        tmp_path,
        {
            "001.json": _search(
                one["query"], subreddit=one.get("subreddit"), after=one.get("after")
            ),
            "002.json": _search(
                two["query"], subreddit=two.get("subreddit"), after=two.get("after")
            ),
        },
    )
    keys = [r["request_key"] for r in _by_capability(requests_file(out), SEARCH)]
    assert len(keys) == 2 and len(set(keys)) == 2, keys


def test_criterion_4_a_copied_search_file_gives_one_record(tmp_path: Path) -> None:
    page = _search()
    out = _prepare(tmp_path, {"001.json": page, "002.json": copy.deepcopy(page)})
    records = _by_capability(requests_file(out), SEARCH)
    assert len(records) == 1
    assert _stats(out)["harvest_requests"] == 1


@pytest.mark.parametrize("bad", ["not an object", 7, ["x"]])
def test_criterion_4_a_bad_harvest_block_on_a_search_exits_1(tmp_path: Path, bad: Any) -> None:
    raw = tmp_path / "raw"
    raw.mkdir()
    page = _search()
    page["harvest"] = bad
    (raw / "001.json").write_text(json.dumps(page), encoding="utf-8")
    cafes = tmp_path / "cafes.json"
    cafes.write_text("null", encoding="utf-8")
    out = tmp_path / "out"
    argv = ["--kind", "reddit", "--raw", str(raw), "--cafes", str(cafes), "--out", str(out)]
    assert prepare.main(argv) == prepare.EXIT_BAD_INPUT
    assert not out.exists() or not list(out.glob("*.sql"))


# --- On Postgres -------------------------------------------------------------------


@pytest.fixture()
def db() -> Iterator[Any]:
    assert "supabase" not in DATABASE_URL.lower(), "refusing to run against Supabase"
    psycopg = importlib.import_module("psycopg")
    schema = f"t186h_{uuid.uuid4().hex[:12]}"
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


def _load(db: Any, out: Path) -> None:
    for path in sorted(out.glob("[0-9]*.sql")):
        db.execute(path.read_text(encoding="utf-8"))


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_criterion_4_postgres_loads_one_row_per_call_and_reloads_to_no_duplicates(
    db: Any, tmp_path: Path
) -> None:
    files = {"001.json": _search("a"), "002.json": _search("b"), "003.json": _comments()}
    out = _prepare(tmp_path, files, name="first")
    _load(db, out)
    counts = db.execute(
        "select capability, count(*), sum(credits) from harvest_requests"
        " group by capability order by capability"
    ).fetchall()
    assert [(c, n, float(s)) for c, n, s in counts] == [(COMMENTS, 1, 1.0), (SEARCH, 2, 2.0)]
    again = _prepare(tmp_path, copy.deepcopy(files), name="second")
    _load(db, again)
    _load(db, out)
    assert db.execute("select count(*) from harvest_requests").fetchone()[0] == 3
    assert db.execute("select count(*) from documents").fetchone()[0] == 1
    linked = db.execute(
        "select h.capability from documents d join harvest_requests h"
        " on h.id = d.harvest_request_id"
    ).fetchall()
    assert linked == [(COMMENTS,)]


@pytest.mark.postgres
@pytest.mark.skipif(not DATABASE_URL, reason="TEST_DATABASE_URL is not set")
def test_criterion_4_postgres_search_only_load_inserts_its_rows(db: Any, tmp_path: Path) -> None:
    out = _prepare(tmp_path, {"001.json": _search("a"), "002.json": _search("b")})
    _load(db, out)
    _load(db, out)
    rows = db.execute(
        "select capability, factory_task_id, query_or_params->>'query' from harvest_requests"
        " order by 3"
    ).fetchall()
    assert rows == [(SEARCH, 186, "a"), (SEARCH, 186, "b")]
