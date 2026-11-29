"""POST an Overpass QL query and return the parsed JSON response.

``fetch(query, *, http_post=default_http_post)`` sends ``data=<query>`` (form-encoded)
to ``OVERPASS_URL``. ``http_post(url, body, headers, timeout) -> (status, body)`` is the
transport; the default uses ``urllib.request.urlopen`` with a ``TIMEOUT_SECONDS``
timeout and turns an ``HTTPError`` into its status. A 429 or 504 is retried once
after ``RETRY_WAIT_SECONDS`` (through ``time.sleep``). Any other failure raises
``OverpassError``, which names the status but never includes the response body (it
can echo client addresses or quota details). A 200 whose ``remark`` starts with
``runtime error`` (a server-side timeout or out-of-memory, which comes with partial or
no elements) also raises, without the remark text and without a retry.

The User-Agent is the generic project name only: no email, url, user or host name.
"""

from __future__ import annotations

import json
import time
import urllib.error
import urllib.parse
from collections.abc import Callable, Mapping
from typing import Any
from urllib.request import Request, urlopen

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "nyc-cafe-finder"
TIMEOUT_SECONDS = 60
RETRY_STATUSES = frozenset({429, 504})
RETRY_WAIT_SECONDS = 30.0

HttpPost = Callable[[str, bytes, Mapping[str, str], float], tuple[int, bytes]]


class OverpassError(RuntimeError):
    """The Overpass request failed; the message names the status, never the body."""


def default_http_post(
    url: str, body: bytes, headers: Mapping[str, str], timeout: float
) -> tuple[int, bytes]:
    """POST ``body`` with urllib; return ``(status, body)``, an ``HTTPError`` as its status."""
    request = Request(url, data=body, headers=dict(headers), method="POST")
    try:
        with urlopen(request, timeout=timeout) as response:
            return int(response.status), bytes(response.read())
    except urllib.error.HTTPError as exc:
        exc.close()
        return int(exc.code), b""


def fetch(query: str, *, http_post: HttpPost = default_http_post) -> dict[str, Any]:
    """Run ``query`` on Overpass and return the JSON object; raise ``OverpassError`` on failure."""
    body = urllib.parse.urlencode({"data": query}).encode("utf-8")
    headers = {
        "User-Agent": USER_AGENT,
        "Content-Type": "application/x-www-form-urlencoded",
        "Accept": "application/json",
    }
    status, payload = http_post(OVERPASS_URL, body, headers, TIMEOUT_SECONDS)
    if status in RETRY_STATUSES:
        time.sleep(RETRY_WAIT_SECONDS)
        status, payload = http_post(OVERPASS_URL, body, headers, TIMEOUT_SECONDS)
    if status != 200:
        retried = " after one retry" if status in RETRY_STATUSES else ""
        raise OverpassError(f"Overpass request failed with HTTP status {status}{retried}")
    try:
        data = json.loads(payload)
    except ValueError:
        raise OverpassError("Overpass returned a response that is not valid JSON") from None
    if not isinstance(data, dict):
        raise OverpassError("Overpass returned JSON that is not an object")
    remark = data.get("remark")
    if isinstance(remark, str) and remark.strip().lower().startswith("runtime error"):
        raise OverpassError("Overpass reported a runtime error (results incomplete)")
    return data
