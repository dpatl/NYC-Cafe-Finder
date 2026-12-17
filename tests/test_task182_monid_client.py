"""Task 182, criterion 1 (client part) and criterion 3 (no key in any output).

Pinned for the implementer, ``pipeline/harvest/monid.py``:

- ``MONID_URL = "https://api.monid.ai/v1/run"``, ``KEY_VAR = "MONID_API_KEY"``.
- ``MonidClient(api_key, *, http_post=default_http_post, sleep=time.sleep)``;
  ``http_post(url, body: bytes, headers, timeout) -> (status, body bytes)`` (the
  ``pipeline.places.overpass`` convention), injectable so tests never touch the network.
- ``run(endpoint, body) -> dict`` POSTs ``{"provider": "sft", "endpoint": endpoint,
  "input": {"body": body}}`` with ``Authorization: Bearer <key>`` and returns the parsed
  run response (``runId``, ``status``, ``output``, ...). ``search(query, *, limit=20,
  posted_within=None, sort_by=None)``, ``transcript(video)`` and ``comments(video, *,
  limit=20)`` call ``/free/tiktok/search``, ``/free/tiktok/transcript`` and
  ``/free/tiktok/comments``. ``limit`` never goes above 20 on the wire (clamp, or
  ``ValueError`` before any request); a blank query is a ``ValueError`` with no request.
- Retries only on 5xx and timeouts (``TimeoutError`` from ``http_post``), bounded, with
  ``sleep`` between attempts. Never on 4xx.
- 429, or a run whose ``providerResponse.httpStatus`` is 429, raises ``MonidLimitError``
  at once (one request, no retry): the free tier is 50/hour, 200/day, so the caller
  stops and resumes the next day. 404 (private or deleted video), or a run whose
  ``providerResponse.httpStatus`` is 404, raises ``MonidNotFoundError`` at once. Any
  other failure (other 4xx, retries used up, a body that is not a JSON object, a run
  whose ``status`` is not ``COMPLETED``) raises ``MonidError``. Both special errors
  subclass ``MonidError``.
- The key never appears in an exception message, ``repr`` of the client, or output.
"""

from __future__ import annotations

import json
from typing import Any

import pytest

from tests.monid_support import (
    API_KEY,
    MONID_URL,
    PLACEHOLDER_KEY,
    SEARCH_QUERY,
    SEARCH_RUN_ID,
    FakeMonid,
    envelope,
    monid,
    no_sleep,
    search_run,
)
from tests.task78_support import block_network


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    block_network(monkeypatch)


def _client(fake: FakeMonid, key: str = API_KEY) -> tuple[Any, list[float]]:
    slept, sleep = no_sleep()
    return monid().MonidClient(key, http_post=fake, sleep=sleep), slept


def _status(status: int, payload: Any = None, times: int = 10**6) -> FakeMonid:
    """A fake that answers ``status`` to the first ``times`` calls, then the defaults."""

    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        return (status, payload if payload is not None else {"error": "x"}) if n < times else None

    return FakeMonid(override)


# --- module constants and request shape -------------------------------------------------


def test_criterion_1_module_constants() -> None:
    module = monid()
    assert module.MONID_URL == MONID_URL
    assert module.KEY_VAR == "MONID_API_KEY"
    for name in ("MonidError", "MonidLimitError", "MonidNotFoundError"):
        assert isinstance(getattr(module, name), type), name
    assert issubclass(module.MonidLimitError, module.MonidError)
    assert issubclass(module.MonidNotFoundError, module.MonidError)


def test_criterion_1_search_posts_the_documented_request() -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    result = client.search(SEARCH_QUERY)
    assert len(fake.calls) == 1
    call = fake.calls[0]
    assert call["url"] == MONID_URL
    assert call["request"]["provider"] == "sft"
    assert call["request"]["endpoint"] == "/free/tiktok/search"
    assert call["body"]["query"] == SEARCH_QUERY
    assert 1 <= int(call["body"]["limit"]) <= 20
    headers = {k.lower(): v for k, v in call["headers"].items()}
    assert headers["authorization"] == f"Bearer {API_KEY}"
    assert "json" in headers.get("content-type", "")
    assert result["runId"] == SEARCH_RUN_ID
    assert len(result["output"]["videos"]) == 10


def test_criterion_1_search_passes_optional_window_and_sort() -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    client.search(SEARCH_QUERY, limit=5, posted_within="month", sort_by="relevance")
    body = fake.calls[0]["body"]
    assert body["limit"] == 5
    assert body["postedWithin"] == "month"
    assert body["sortBy"] == "relevance"


def test_criterion_1_search_omits_unset_optional_fields() -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    client.search(SEARCH_QUERY)
    body = fake.calls[0]["body"]
    assert "postedWithin" not in body or body["postedWithin"] is not None
    assert "sortBy" not in body or body["sortBy"] is not None


def test_criterion_1_transcript_and_comments_endpoints() -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    url = "https://www.tiktok.com/@timatunerr/video/7696307117287853343"
    client.transcript(url)
    client.comments(url)
    assert fake.endpoints() == ["/free/tiktok/transcript", "/free/tiktok/comments"]
    assert fake.calls[0]["body"]["video"] == url
    assert fake.calls[1]["body"]["video"] == url
    assert 1 <= int(fake.calls[1]["body"]["limit"]) <= 20


@pytest.mark.parametrize("limit", [21, 50, 1000])
def test_criterion_1_limit_never_above_20_on_the_wire(limit: int) -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    try:
        client.search(SEARCH_QUERY, limit=limit)
    except ValueError:
        pass
    try:
        client.comments("7696307117287853343", limit=limit)
    except ValueError:
        pass
    assert all(int(c["body"]["limit"]) <= 20 for c in fake.calls)


@pytest.mark.parametrize("limit", [0, -1])
def test_criterion_1_limit_below_one_never_sent(limit: int) -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    try:
        client.search(SEARCH_QUERY, limit=limit)
    except ValueError:
        pass
    assert all(int(c["body"]["limit"]) >= 1 for c in fake.calls)


@pytest.mark.parametrize("query", ["", "   ", "\t\n", "\u200b"])
def test_criterion_1_blank_query_is_refused_without_a_request(query: str) -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    with pytest.raises(ValueError):
        client.search(query)
    assert fake.calls == []


def test_criterion_1_placeholder_key_is_sent_as_given() -> None:
    """In the cloud session the proxy injects the real key; the client sends the
    placeholder as an ordinary bearer value."""
    fake = FakeMonid()
    client, _ = _client(fake, PLACEHOLDER_KEY)
    client.search(SEARCH_QUERY)
    headers = {k.lower(): v for k, v in fake.calls[0]["headers"].items()}
    assert headers["authorization"] == f"Bearer {PLACEHOLDER_KEY}"


# --- retries: only 5xx and timeouts -------------------------------------------------------


@pytest.mark.parametrize("status", [500, 502, 503, 504])
def test_criterion_1_retries_once_on_5xx_then_succeeds(status: int) -> None:
    fake = _status(status, times=1)
    client, slept = _client(fake)
    result = client.search(SEARCH_QUERY)
    assert result["runId"] == SEARCH_RUN_ID
    assert len(fake.calls) == 2
    assert len(slept) >= 1, "must wait (through the injected sleep) before retrying"


def test_criterion_1_persistent_5xx_gives_up_with_monid_error() -> None:
    fake = _status(503)
    client, _ = _client(fake)
    with pytest.raises(monid().MonidError) as info:
        client.search(SEARCH_QUERY)
    assert not isinstance(info.value, monid().MonidLimitError)
    assert 2 <= len(fake.calls) <= 5, "retries must be bounded"
    assert API_KEY not in str(info.value)


def test_criterion_1_timeout_is_retried() -> None:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        if n == 0:
            raise TimeoutError("timed out")
        return None

    fake = FakeMonid(override)
    client, _ = _client(fake)
    assert client.search(SEARCH_QUERY)["runId"] == SEARCH_RUN_ID
    assert len(fake.calls) == 2


def test_criterion_1_persistent_timeout_gives_up_with_monid_error() -> None:
    def override(endpoint: str, body: dict[str, Any], n: int) -> tuple[int, Any] | None:
        raise TimeoutError("timed out")

    fake = FakeMonid(override)
    client, _ = _client(fake)
    with pytest.raises(monid().MonidError):
        client.search(SEARCH_QUERY)
    assert 2 <= len(fake.calls) <= 5


@pytest.mark.parametrize("status", [400, 401, 403, 422])
def test_criterion_1_other_4xx_is_not_retried(status: int) -> None:
    fake = _status(status)
    client, _ = _client(fake)
    with pytest.raises(monid().MonidError) as info:
        client.search(SEARCH_QUERY)
    assert not isinstance(info.value, monid().MonidLimitError | monid().MonidNotFoundError)
    assert len(fake.calls) == 1
    assert API_KEY not in str(info.value)


# --- 429 / limit and 404 ---------------------------------------------------------------


def test_criterion_1_429_stops_at_once_with_limit_error() -> None:
    fake = _status(429, {"error": "rate limit: 50/hour, 200/day"})
    client, slept = _client(fake)
    with pytest.raises(monid().MonidLimitError) as info:
        client.search(SEARCH_QUERY)
    assert len(fake.calls) == 1, "a limit is never retried"
    assert slept == [], "a limit never sleeps (the next allowance is hours away)"
    assert API_KEY not in str(info.value) and API_KEY not in repr(info.value)


def test_criterion_1_limit_reported_inside_a_run_is_a_limit_error() -> None:
    run = envelope("/free/tiktok/comments", "01LIMITINRUN", None)
    run["status"] = "FAILED"
    run["providerResponse"] = {"httpStatus": 429}
    fake = _status(200, run)
    client, _ = _client(fake)
    with pytest.raises(monid().MonidLimitError):
        client.comments("7696307117287853343")
    assert len(fake.calls) == 1


def test_criterion_1_404_is_not_found_without_retry() -> None:
    fake = _status(404, {"error": "video not found"})
    client, _ = _client(fake)
    with pytest.raises(monid().MonidNotFoundError):
        client.transcript("https://www.tiktok.com/@gone/video/7000000000000000001")
    assert len(fake.calls) == 1


def test_criterion_1_404_reported_inside_a_run_is_not_found() -> None:
    run = envelope("/free/tiktok/transcript", "01NOTFOUNDINRUN", None)
    run["status"] = "FAILED"
    run["providerResponse"] = {"httpStatus": 404}
    fake = _status(200, run)
    client, _ = _client(fake)
    with pytest.raises(monid().MonidNotFoundError):
        client.transcript("7000000000000000001")
    assert len(fake.calls) == 1


@pytest.mark.parametrize(
    "payload",
    [b"<html>bad gateway</html>", b"", b"[]", b"null", json.dumps({"status": "FAILED"}).encode()],
)
def test_criterion_1_malformed_or_failed_run_is_a_monid_error(payload: bytes) -> None:
    fake = _status(200, payload, times=10**6)
    client, _ = _client(fake)
    with pytest.raises(monid().MonidError):
        client.search(SEARCH_QUERY)


def test_criterion_1_run_id_is_returned_for_provenance() -> None:
    fake = FakeMonid()
    client, _ = _client(fake)
    assert (
        client.run("/free/tiktok/search", {"query": SEARCH_QUERY, "limit": 20})["runId"]
        == (search_run()["runId"])
    )


# --- criterion 3: the key never leaks -----------------------------------------------------


def test_criterion_3_key_not_in_client_repr_or_str() -> None:
    client, _ = _client(FakeMonid())
    assert API_KEY not in repr(client)
    assert API_KEY not in str(client)


def test_criterion_3_key_not_in_any_error_text() -> None:
    for status in (400, 401, 403, 404, 429, 500):
        fake = _status(status, {"error": f"echo Bearer {API_KEY}", "key": API_KEY})
        client, _ = _client(fake)
        with pytest.raises(monid().MonidError) as info:
            client.search(SEARCH_QUERY)
        text = f"{info.value!s} {info.value!r} {info.value.args!r}"
        assert API_KEY not in text, status
