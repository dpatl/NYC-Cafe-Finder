"""``python -m pipeline trace``: the provenance chain of every datapoint of one cafe.

Read-only. Through the supabase-py client it reads ``cafes`` (to pick the cafe), the
task 77 ``trace_cafe`` function (the ``attribute_evidence`` rows of that cafe: one per
active mention attribute) and, for locators that carry a ``request_key`` (task 78
per-section provenance), the matching ``harvest_requests`` rows. A datapoint's harvest
fields come from its section's request when the locator names one (a TikTok caption
quote shows its ``tiktok/user-videos`` fetch even after ``tiktok/video`` rewrote the
body), else from the document's request (``documents.harvest_request_id``).

Cafe selection (``find_cafe``): an all-digit value is an id. Otherwise the name is
matched case-insensitively with surrounding whitespace ignored and every internal
whitespace run (NBSP included), in the input and in stored names, read as one space.
``%``, ``_`` and ``\\`` in the input are literal characters (escaped for ``ilike``); ``*``
is sent as ``_`` (PostgREST reads ``*`` as ``%``) and only a literal ``*`` is kept by the
name filter, and a name with nothing besides ``*`` is a ``TraceError``. Exact
names are looked up first with an anchored pattern and read in full, page by page, so an
exact name is found however many cafes merely contain it; several cafes with that exact
name are a ``TraceError`` listing every candidate id. With no exact name, cafes whose
name contains it are read (stopping past ``MAX_CANDIDATES``): one is the pick, several
are a ``TraceError`` listing up to ``MAX_CANDIDATES`` ids, none is a ``TraceError``.
Nothing is guessed.

Each datapoint (``datapoints``) holds at least: ``attribute``, ``value``, ``quote``,
``locator``, ``link`` (a Reddit comment's permalink, else the document url with
``#<section>``), ``document_url``, ``account_handle``, ``published_at``,
``collected_at``, ``harvest_provider``, ``harvest_capability``, ``harvest_request_id``,
``external_request_id``, ``harvest_query``, ``mention_id`` and ``needs_review``.
``render_text`` prints them for a person; the CLI prints ``{"cafe", "datapoints"}``
as JSON with ``--json``. The CLI redacts the service key from every byte it writes.
Task 80: every datapoint field goes through the shared provenance scrubber
(``pipeline.provenance.scrub.scrub``), so no url token, bare secret assignment or
secret-named key in a stored query, note or url reaches the output. The ``quote`` is
evidence, so it gets ``scrub_evidence`` (urls, emails, Google keys and HTTP credentials)
and ordinary words such as ``Cookie: chocolate chip`` print as written.
"""

from __future__ import annotations

import json
from collections.abc import Callable, Mapping, Sequence
from typing import Any

from pipeline.provenance.scrub import scrub, scrub_evidence

MAX_CANDIDATES = 50
PAGE_SIZE = 1000
EVIDENCE_FIELDS = (
    "account_url",
    "creator_name",
    "platform",
    "source_type",
    "match_rule",
    "document_id",
)
HARVEST_FIELDS = {
    "harvest_provider": "provider",
    "harvest_capability": "capability",
    "harvest_query": "query_or_params",
    "external_request_id": "external_request_id",
    "harvest_request_id": "id",
    "harvest_fetched_at": "fetched_at",
    "harvest_credits": "credits",
    "harvest_factory_task_id": "factory_task_id",
    "harvest_factory_run_id": "factory_run_id",
    "harvest_notes": "notes",
}


class TraceError(Exception):
    """The cafe cannot be chosen (unknown or ambiguous); the message says why."""


def _rows(result: Any) -> list[Mapping[str, Any]]:
    data = getattr(result, "data", None)
    if isinstance(data, Mapping):
        return [data]
    return [r for r in (data or []) if isinstance(r, Mapping)]


def _fold(name: object) -> str:
    return " ".join(str(name or "").split()).casefold()


def _candidates(rows: Sequence[Mapping[str, Any]]) -> str:
    return ", ".join(f"{r.get('id')} ({r.get('name')})" for r in rows)


def like_escape(text: str) -> str:
    """``text`` with LIKE's ``\\``, ``%`` and ``_`` escaped (Postgres' default escape)."""
    return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


def _search(
    client: Any,
    pattern: str,
    keep: Callable[[Mapping[str, Any]], bool],
    stop_after: int | None = None,
) -> list[Mapping[str, Any]]:
    """Every ``cafes`` row whose name ilike-matches ``pattern`` and passes ``keep``, in id
    order, read in pages of ``PAGE_SIZE`` (so no server row limit hides one). Stops once
    more than ``stop_after`` rows are kept."""
    kept: list[Mapping[str, Any]] = []
    start = 0
    while True:
        result = (
            client.table("cafes")
            .select("id,name", count="exact")
            .ilike("name", pattern)
            .order("id")
            .range(start, start + PAGE_SIZE - 1)
            .execute()
        )
        page = _rows(result)
        kept += [r for r in page if keep(r)]
        start += len(page)
        if stop_after is not None and len(kept) > stop_after:
            return kept
        total = getattr(result, "count", None)
        done = start >= total if isinstance(total, int) else len(page) < PAGE_SIZE
        if not page or done:
            return kept


def find_cafe(client: Any, cafe: str) -> dict[str, Any]:
    """``{"id", "name"}`` of the cafe ``cafe`` names (see the module docstring)."""
    text = " ".join(cafe.split())
    if not text:
        raise TraceError("--cafe is empty")
    if text.isdigit():
        rows = _rows(client.table("cafes").select("id,name").eq("id", int(text)).execute())
        if not rows:
            raise TraceError(f"no cafe with id {text}")
        return {"id": rows[0].get("id"), "name": rows[0].get("name")}
    if not text.replace("*", "").replace(" ", ""):
        raise TraceError(f"--cafe {text!r} has nothing to search for besides '*'")
    wanted = _fold(text)
    # PostgREST turns every ``*`` into ``%``, so ``*`` is never sent: it becomes ``_``
    # (one character) and the folded-name filter keeps only a literal ``*``.
    words = [like_escape(w).replace("*", "_") for w in text.split(" ")]
    # Exact names first: anchored, any whitespace run between the words, read in full.
    exact = _search(client, "%".join(words), lambda r: _fold(r.get("name")) == wanted)
    if len(exact) > 1:
        raise TraceError(
            f"{len(exact)} cafes named {text!r}; pass one id with --cafe: {_candidates(exact)}"
        )
    if exact:
        return {"id": exact[0].get("id"), "name": exact[0].get("name")}
    partial = _search(
        client,
        "%" + "%".join(words) + "%",
        lambda r: wanted in _fold(r.get("name")),
        stop_after=MAX_CANDIDATES,
    )
    if not partial:
        raise TraceError(f"no cafe named {text!r}")
    if len(partial) > 1:
        shown = partial[:MAX_CANDIDATES]
        more = len(partial) > MAX_CANDIDATES
        count = f"more than {MAX_CANDIDATES}" if more else str(len(partial))
        raise TraceError(
            f"{count} cafes whose name contains {text!r}; pass one id with --cafe:"
            f" {_candidates(shown)}{', ...' if more else ''}"
        )
    return {"id": partial[0].get("id"), "name": partial[0].get("name")}


def _request_keys(rows: Sequence[Mapping[str, Any]]) -> list[str]:
    keys: list[str] = []
    for row in rows:
        locator = row.get("locator")
        key = locator.get("request_key") if isinstance(locator, Mapping) else None
        if isinstance(key, str) and key and key not in keys:
            keys.append(key)
    return keys


def _link(row: Mapping[str, Any]) -> str | None:
    locator = row.get("locator")
    loc = locator if isinstance(locator, Mapping) else {}
    permalink = loc.get("comment_permalink")
    if isinstance(permalink, str) and permalink:
        return permalink
    url = row.get("document_url")
    if not isinstance(url, str) or not url:
        return None
    section = loc.get("section")
    return f"{url}#{section}" if isinstance(section, str) and section else url


def datapoints(client: Any, cafe_id: object, attribute: str | None = None) -> list[dict[str, Any]]:
    """Every active datapoint of the cafe (only ``attribute`` when given), with its chain."""
    rows = _rows(
        client.rpc("trace_cafe", {"p_cafe_id": cafe_id, "p_attribute": attribute}).execute()
    )
    rows = [r for r in rows if attribute is None or r.get("attribute") == attribute]
    keys = _request_keys(rows)
    requests: dict[str, Mapping[str, Any]] = {}
    if keys:
        found = client.table("harvest_requests").select("*").in_("request_key", keys).execute()
        requests = {str(r.get("request_key")): r for r in _rows(found)}
    points: list[dict[str, Any]] = []
    for row in sorted(rows, key=lambda r: (str(r.get("attribute")), str(r.get("mention_id")))):
        locator = row.get("locator")
        loc = locator if isinstance(locator, Mapping) else {}
        point: dict[str, Any] = {
            "attribute": row.get("attribute"),
            "value": row.get("value"),
            "quote": row.get("quote"),
            "locator": dict(loc) if loc else None,
            "section": loc.get("section"),
            "link": _link(row),
            "document_url": row.get("document_url"),
            "account_handle": row.get("account_handle"),
            "published_at": row.get("published_at"),
            "collected_at": row.get("collected_at"),
            "mention_id": row.get("mention_id"),
            "needs_review": row.get("needs_review"),
        }
        point.update({k: row.get(k) for k in EVIDENCE_FIELDS})
        point.update({k: row.get(k) for k in HARVEST_FIELDS})
        point["harvest_source"] = "document"
        key = loc.get("request_key")
        request = requests.get(key) if isinstance(key, str) else None
        if request is not None:
            point.update({k: request.get(col) for k, col in HARVEST_FIELDS.items()})
            point["harvest_source"] = "section"
        point["harvest_request_key"] = key if isinstance(key, str) else None
        points.append({k: (scrub_evidence if k == "quote" else scrub)(v) for k, v in point.items()})
    return points


def _show(value: object) -> str:
    if value is None:
        return "-"
    if isinstance(value, str):
        return value
    return json.dumps(value, ensure_ascii=False, sort_keys=True, default=str)


def render_text(cafe: Mapping[str, Any], points: Sequence[Mapping[str, Any]]) -> str:
    """A plain-text report: one block per datapoint."""
    lines = [f"Cafe {cafe.get('id')}: {cafe.get('name')}", f"{len(points)} datapoint(s)"]
    for p in points:
        review = "yes" if p.get("needs_review") else "no"
        harvest = (
            f"{_show(p.get('harvest_provider'))} {_show(p.get('harvest_capability'))},"
            f" request id {_show(p.get('harvest_request_id'))},"
            f" provider request id {_show(p.get('external_request_id'))},"
            f" fetched {_show(p.get('harvest_fetched_at'))}"
        )
        run = p.get("harvest_factory_run_id")
        if run is not None:
            harvest += f", factory task {_show(p.get('harvest_factory_task_id'))} run {run}"
        lines += [
            "",
            f"{p.get('attribute')} = {_show(p.get('value'))}"
            f"  (mention {p.get('mention_id')}, needs_review: {review},"
            f" rule {_show(p.get('match_rule'))})",
            f"  quote:     {json.dumps(p.get('quote'), ensure_ascii=False)}",
            f"  section:   {_show(p.get('section'))}",
            f"  link:      {_show(p.get('link'))}",
            f"  document:  {_show(p.get('document_url'))}",
            f"  account:   {_show(p.get('account_handle'))} ({_show(p.get('account_url'))})",
            f"  published: {_show(p.get('published_at'))}",
            f"  collected: {_show(p.get('collected_at'))}",
            f"  harvest:   {harvest} [{p.get('harvest_source')} request]",
            f"  query:     {_show(p.get('harvest_query'))}",
        ]
    return "\n".join(lines)
