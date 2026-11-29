"""Shared fixtures and fakes for the task 29 tests (OpenStreetMap Overpass source).

Not a test module (no ``test_`` prefix). Holds:

- ``load_overpass_fixture`` / ``element``: the hand-written Overpass response in
  ``tests/fixtures/osm_overpass.json`` (invented, never downloaded). Elements:
  ``node/123`` (a Manhattan cafe with full tags), ``way/456`` (a ``shop=coffee`` with
  ``center``, ``contact:*`` tags and a postcode but no street address), ``node/789``
  (no ``name``), ``node/999`` (Hoboken, NJ: inside the NYC box, not in NYC) and
  ``relation/321`` (a Brooklyn cafe with a postcode only: no street, no website).
- ``block_network``: makes every socket connection and DNS lookup fail, so a test
  that reaches the network fails loudly.
- ``FakePost``: a scripted ``http_post`` for ``pipeline.places.overpass.fetch``.
- ``FakeUrlopen``: a scripted stand-in for ``urllib.request.urlopen`` for the
  default HTTP path (and so for the ``osm_refresh`` step).

Assumed ``http_post`` contract (the one the tests pin):
``http_post(url: str, body: bytes, headers: Mapping[str, str], timeout: float)
-> tuple[int, bytes]`` returning the HTTP status and the raw response body. ``fetch``
may pass the arguments by position or by keyword. Any wait between retries goes
through ``time.sleep``, which the tests replace with a no-op.

The modules under test are imported at call time so a missing module fails each
test with a clear ``ModuleNotFoundError``.
"""

from __future__ import annotations

import copy
import email.message
import importlib
import io
import json
import socket
import urllib.error
import urllib.parse
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any

import pytest

FIXTURE = Path(__file__).resolve().parent / "fixtures" / "osm_overpass.json"

NODE_KEY = ("osm", "node/123")
WAY_KEY = ("osm", "way/456")
NAMELESS_KEY = ("osm", "node/789")
OUTSIDE_KEY = ("osm", "node/999")
RELATION_KEY = ("osm", "relation/321")

# The existing DOHMH cafe the node matches (same place, DOHMH-style upper case name).
DOHMH_CAFE_ID = 1600
DOHMH_CAFE_NAME = "TOMPKINS CORNER COFFEE"


def osm_module() -> Any:
    return importlib.import_module("pipeline.places.osm")


def overpass_module() -> Any:
    return importlib.import_module("pipeline.places.overpass")


def load_overpass_fixture() -> dict[str, Any]:
    data = json.loads(FIXTURE.read_text(encoding="utf-8"))
    assert isinstance(data, dict)
    return data


def element(kind: str, osm_id: int) -> dict[str, Any]:
    """A deep copy of one fixture element."""
    for e in load_overpass_fixture()["elements"]:
        if e["type"] == kind and e["id"] == osm_id:
            return copy.deepcopy(dict(e))
    raise KeyError(f"{kind}/{osm_id} not in fixture")


def block_network(monkeypatch: pytest.MonkeyPatch) -> None:
    """Fail every socket connect and DNS lookup made while the test runs."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket.socket, "connect_ex", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    monkeypatch.setattr(socket, "getaddrinfo", _blocked)


def no_sleep(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """Replace ``time.sleep`` with a recorder; return the list of requested delays."""
    import time

    slept: list[float] = []
    monkeypatch.setattr(time, "sleep", lambda s: slept.append(float(s)))
    return slept


def body_text(body: object) -> str:
    """The request body as text, form-decoded (``data=<query>`` reads as the query)."""
    if isinstance(body, bytes | bytearray):
        text = bytes(body).decode("utf-8")
    else:
        text = str(body)
    return urllib.parse.unquote_plus(text)


@dataclass
class PostCall:
    url: str
    body: object
    headers: Mapping[str, str]
    timeout: object


@dataclass
class FakePost:
    """Scripted ``http_post``: returns ``responses`` in order, records every call."""

    responses: Sequence[tuple[int, bytes]]
    calls: list[PostCall] = field(default_factory=list)

    def __call__(self, *args: Any, **kwargs: Any) -> tuple[int, bytes]:
        names = ("url", "body", "headers", "timeout")
        values = dict(zip(names, args, strict=False))
        values.update(kwargs)
        self.calls.append(
            PostCall(
                url=str(values.get("url")),
                body=values.get("body", values.get("data")),
                headers=dict(values.get("headers") or {}),
                timeout=values.get("timeout"),
            )
        )
        if len(self.calls) > len(self.responses):
            raise AssertionError(f"http_post called {len(self.calls)} times, scripted fewer")
        return self.responses[len(self.calls) - 1]


class _FakeHTTPResponse(io.BytesIO):
    """Enough of ``http.client.HTTPResponse`` for a urllib caller."""

    def __init__(self, status: int, body: bytes) -> None:
        super().__init__(body)
        self.status = status
        self.code = status
        self.headers = email.message.Message()
        self.headers["Content-Type"] = "application/json"

    def getcode(self) -> int:
        return self.status

    def getheader(self, name: str, default: str | None = None) -> str | None:
        value = self.headers.get(name)
        return default if value is None else str(value)

    def info(self) -> email.message.Message:
        return self.headers


@dataclass
class UrlopenCall:
    request: Any
    timeout: object


@dataclass
class FakeUrlopen:
    """Scripted ``urllib.request.urlopen``: a non-2xx status raises ``HTTPError`` as urllib does.

    After the script runs out the last response repeats (a step may fetch more than once).
    """

    responses: Sequence[tuple[int, bytes]]
    calls: list[UrlopenCall] = field(default_factory=list)

    def __call__(self, request: Any, data: Any = None, timeout: object = None, **_: Any) -> Any:
        self.calls.append(UrlopenCall(request=request, timeout=timeout))
        status, body = self.responses[min(len(self.calls), len(self.responses)) - 1]
        if status >= 400:
            url = request.full_url if hasattr(request, "full_url") else str(request)
            headers = email.message.Message()
            raise urllib.error.HTTPError(url, status, "scripted error", headers, io.BytesIO(body))
        return _FakeHTTPResponse(status, body)


def install_urlopen(monkeypatch: pytest.MonkeyPatch, fake: FakeUrlopen) -> None:
    """Route the default HTTP path through ``fake``, however overpass imported urlopen."""
    import urllib.request

    monkeypatch.setattr(urllib.request, "urlopen", fake)
    try:
        module = overpass_module()
    except ModuleNotFoundError:
        return  # the test then fails on the missing step or module itself
    if hasattr(module, "urlopen"):
        monkeypatch.setattr(module, "urlopen", fake)


def fixture_bytes() -> bytes:
    return FIXTURE.read_bytes()
