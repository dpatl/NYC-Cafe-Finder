"""Acceptance tests for task 29: ``pipeline.places.overpass.fetch``.

Covers criterion 4 (one retry on 429 or 504, a clear error without the response body)
and the spec for the default HTTP path (``urllib.request``, a generic project
User-Agent with no personal data, a 60 s timeout).

Assumed interface: ``fetch(query, *, http_post=<urllib default>) -> dict``, where
``http_post(url, body, headers, timeout) -> (status, body_bytes)`` (see
``tests.osm_support``). ``fetch`` POSTs ``query`` (raw or form-encoded as
``data=<query>``) to an Overpass interpreter url and returns the parsed JSON.
"""

from __future__ import annotations

import getpass
import json
import re
import socket
from typing import Any

import pytest

from tests.osm_support import (
    FakePost,
    FakeUrlopen,
    block_network,
    body_text,
    fixture_bytes,
    install_urlopen,
    load_overpass_fixture,
    no_sleep,
    osm_module,
    overpass_module,
)

QUERY = '[out:json][timeout:50];nwr["amenity"="cafe"](40.70,-74.00,40.71,-73.99);out center tags;'
BODY_SENTINEL = b"RATE-LIMITED: slot for 10.1.2.3 ends 2026-11-29T10:00:00Z; quota secret-xyz"
SENTINEL_PARTS = ("RATE-LIMITED", "10.1.2.3", "secret-xyz")
OK_PAYLOAD = {"version": 0.6, "elements": [{"type": "node", "id": 1, "lat": 40.7, "lon": -74.0}]}
OK_BYTES = json.dumps(OK_PAYLOAD).encode()


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """Criterion 6: no network; retry waits are recorded, not slept."""
    block_network(monkeypatch)
    return no_sleep(monkeypatch)


def _fetch(query: str, **kwargs: Any) -> Any:
    return overpass_module().fetch(query, **kwargs)


def _fetcher() -> Any:
    """``fetch`` itself, resolved outside ``pytest.raises`` so an import error is not caught."""
    return overpass_module().fetch


def _assert_no_body(exc: BaseException) -> None:
    for text in (str(exc), repr(exc), *(str(a) for a in exc.args)):
        for part in SENTINEL_PARTS:
            assert part not in text, f"response body leaked into the error: {text!r}"


# Criterion 4.


def test_criterion_4_429_then_200_returns_the_200_payload_after_two_calls() -> None:
    post = FakePost([(429, BODY_SENTINEL), (200, OK_BYTES)])
    assert _fetch(QUERY, http_post=post) == OK_PAYLOAD
    assert len(post.calls) == 2


def test_criterion_4_504_then_200_returns_the_200_payload_after_two_calls() -> None:
    post = FakePost([(504, b"gateway timeout"), (200, OK_BYTES)])
    assert _fetch(QUERY, http_post=post) == OK_PAYLOAD
    assert len(post.calls) == 2


def test_criterion_4_two_429s_raise_a_clear_error_without_the_body() -> None:
    post = FakePost([(429, BODY_SENTINEL), (429, BODY_SENTINEL), (200, OK_BYTES)])
    fetch = _fetcher()
    with pytest.raises(Exception) as info:
        fetch(QUERY, http_post=post)
    assert len(post.calls) == 2, "fetch must retry exactly once"
    assert not isinstance(info.value, AssertionError), info.value
    assert "429" in str(info.value), f"the error should name the status: {info.value!r}"
    _assert_no_body(info.value)


def test_criterion_4_two_504s_raise_without_the_body() -> None:
    post = FakePost([(504, BODY_SENTINEL), (504, BODY_SENTINEL), (200, OK_BYTES)])
    fetch = _fetcher()
    with pytest.raises(Exception) as info:
        fetch(QUERY, http_post=post)
    assert len(post.calls) == 2
    assert not isinstance(info.value, AssertionError), info.value
    assert "504" in str(info.value)
    _assert_no_body(info.value)


def test_spec_200_first_time_makes_exactly_one_call() -> None:
    post = FakePost([(200, OK_BYTES)])
    assert _fetch(QUERY, http_post=post) == OK_PAYLOAD
    assert len(post.calls) == 1


def test_spec_other_error_status_is_not_retried_and_hides_the_body() -> None:
    post = FakePost([(400, BODY_SENTINEL), (200, OK_BYTES)])
    fetch = _fetcher()
    with pytest.raises(Exception) as info:
        fetch(QUERY, http_post=post)
    assert len(post.calls) == 1, "only 429 and 504 are retried"
    assert not isinstance(info.value, AssertionError), info.value
    _assert_no_body(info.value)


def test_spec_fetch_posts_the_query_to_an_overpass_interpreter() -> None:
    post = FakePost([(200, OK_BYTES)])
    _fetch(QUERY, http_post=post)
    call = post.calls[0]
    assert call.url.startswith("https://"), call.url
    assert "overpass" in call.url.lower(), call.url
    assert QUERY in body_text(call.body)


def test_spec_fetch_returns_the_fixture_as_a_dict() -> None:
    post = FakePost([(200, fixture_bytes())])
    assert _fetch(osm_module().OVERPASS_QUERY, http_post=post) == load_overpass_fixture()


def test_spec_retry_waits_through_time_sleep(_offline: list[float]) -> None:
    post = FakePost([(429, b""), (200, OK_BYTES)])
    _fetch(QUERY, http_post=post)
    assert len(_offline) <= 1, "at most one wait for one retry"
    assert all(0 <= s <= 120 for s in _offline), _offline


# Default HTTP path: urllib.request, generic User-Agent, 60 s timeout.


def _header(request: Any, name: str) -> str | None:
    if hasattr(request, "get_header"):
        value = request.get_header(name.capitalize()) or request.get_header(name)
        if value is None and hasattr(request, "header_items"):
            for k, v in request.header_items():
                if k.lower() == name.lower():
                    return str(v)
        return None if value is None else str(value)
    raise AssertionError(f"urlopen got {type(request).__name__}, not a urllib Request")


def test_spec_default_http_uses_urllib_post_with_60s_timeout(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeUrlopen([(200, OK_BYTES)])
    install_urlopen(monkeypatch, fake)
    assert _fetch(QUERY) == OK_PAYLOAD
    assert len(fake.calls) == 1
    call = fake.calls[0]
    assert call.timeout == 60
    request = call.request
    assert request.get_method() == "POST"
    assert "overpass" in request.full_url.lower()
    assert QUERY in body_text(request.data)


def test_spec_default_http_retries_once_on_429(monkeypatch: pytest.MonkeyPatch) -> None:
    fake = FakeUrlopen([(429, BODY_SENTINEL), (200, OK_BYTES)])
    install_urlopen(monkeypatch, fake)
    assert _fetch(QUERY) == OK_PAYLOAD
    assert len(fake.calls) == 2


def test_spec_default_http_two_429s_raise_without_the_body(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeUrlopen([(429, BODY_SENTINEL), (429, BODY_SENTINEL)])
    install_urlopen(monkeypatch, fake)
    fetch = _fetcher()
    with pytest.raises(Exception) as info:
        fetch(QUERY)
    assert len(fake.calls) == 2
    assert not isinstance(info.value, AssertionError), info.value
    assert "429" in str(info.value)
    _assert_no_body(info.value)


def test_spec_user_agent_is_the_generic_project_name_without_personal_data(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fake = FakeUrlopen([(200, OK_BYTES)])
    install_urlopen(monkeypatch, fake)
    _fetch(QUERY)
    agent = _header(fake.calls[0].request, "User-Agent")
    assert agent, "the default request must set a User-Agent"
    assert "python-urllib" not in agent.lower(), agent
    assert re.search(r"cafe[-_ ]?finder", agent, re.IGNORECASE), agent
    lowered = agent.lower()
    assert "@" not in agent, f"no email in the User-Agent: {agent!r}"
    assert "http" not in lowered and "github.com" not in lowered, agent
    assert "dpatl" not in lowered, agent
    for personal in {getpass.getuser(), socket.gethostname()}:
        if personal and len(personal) > 2:
            assert personal.lower() not in lowered, agent
