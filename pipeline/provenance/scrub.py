"""The one provenance scrubber (task 80): ``scrub(value)`` removes every secret form.

Applied to ``harvest_requests.query_or_params`` (``pipeline.provenance.requests.clean_params``
is this function), to ``documents.raw_meta`` (``pipeline.harvest.document.make_row``, and
again in ``pipeline.harvest.sql.render_documents_sql``) and to every datapoint the
``trace`` command prints. Pure, offline and idempotent: ``scrub(scrub(v)) == scrub(v)``.

It works at any depth (dicts, lists, tuples, strings; other values pass through):

- A dict key named like a secret (``SECRET_NAME``: api key, token, auth, authorization,
  secret, password, cookie, signature, credential, session, ``x-goog-*``, ``x-amz-*``)
  is dropped with its value.
- Every url found in a string, not only a string that is a url, is cleaned: a signed
  link (a ``signature`` / ``sig`` / ``expires`` / ``policy`` parameter in its query or
  fragment) loses its whole query and fragment, and in any other url each query
  parameter named like a secret (``SECRET_QUERY_NAME`` or ``SECRET_NAME``) or holding an
  email, a Google ``AIza...`` key or an HTTP credential is removed. A fragment is
  treated like a query (``#access_token=...``, ``#/callback?id_token=...``); a fragment
  without ``=`` (``#hours``) is kept. Host, path, harmless parameters and the text
  around the url are kept as written. A string that is nothing but a signed link is
  dropped whole (its dict key goes too; at the top level ``scrub`` returns ``None``).
- A bare secret assignment anywhere in text (``access_token=...``, ``api_key = ...``,
  ``"client_secret": "..."``, ``Authorization: Bearer ...``, a schemeless
  ``host/o?X-Goog-Signature=...``) keeps its name and loses its value, which becomes
  ``[redacted]``.
- Emails (plain or ``%40``) become ``[email]``, ``AIza`` keys ``[redacted]`` and
  ``Basic`` / ``Bearer`` credentials ``Basic [redacted]``.
"""

from __future__ import annotations

import re
from collections.abc import Mapping
from urllib.parse import unquote

SECRET_NAME = re.compile(
    r"api[_-]?key|apikey|token|authori[sz]ation|secret|passw(?:or)?d|cookie|signature"
    r"|credential|session|^key$|(?:^|[_-])auth(?:[_-]|$)|^x-goog-|^x-amz-",
    re.IGNORECASE,
)
# A url query parameter named like this is dropped (host, path and the rest are kept).
SECRET_QUERY_NAME = re.compile(
    r"token|key|sig|signature|auth|expires|credential|session|password|^x-goog-|^x-amz-",
    re.IGNORECASE,
)
# A url carrying one of these is a signed link: its query and fragment are dropped.
SIGNED_QUERY_NAME = re.compile(r"signature|^sig$|expires|^policy$", re.IGNORECASE)
EMAIL = re.compile(r"[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}")
GOOGLE_KEY = re.compile(r"AIza[0-9A-Za-z_-]{8,}")
HTTP_CREDENTIAL = re.compile(r"\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]+", re.IGNORECASE)
REDACTED = "[redacted]"

URL = re.compile(r"https?://[^\s<>\"'()\[\]{}]+", re.IGNORECASE)
_URL_TRAIL = ".,;:!?"
# name, separator, value. The name must not continue a longer word; the value is a
# quoted string, an already redacted value, or a run of characters up to a delimiter,
# optionally after a ``Basic`` / ``Bearer`` scheme word.
BARE_ASSIGNMENT = re.compile(
    r"(?<![A-Za-z0-9_.\-])(?P<q>[\"']?)(?P<name>[A-Za-z_][A-Za-z0-9_.\-]*)(?P=q)"
    r"(?P<sep>[ \t]*[:=][ \t]*)"
    r"(?P<scheme>(?:Basic|Bearer)[ \t]+)?"
    r"(?P<value>\[redacted\]|\"[^\"]*\"|'[^']*'|[^\s&;,\"'#()\[\]{}<>]+)",
    re.IGNORECASE,
)

_DROP = object()


def scrub(value: object) -> object:
    """``value`` with every secret form removed, at any depth (see the module docstring)."""
    cleaned = _scrub(value)
    return None if cleaned is _DROP else cleaned


def _scrub(value: object) -> object:
    if isinstance(value, Mapping):
        out: dict[str, object] = {}
        for k, v in value.items():
            if SECRET_NAME.search(str(k)):
                continue
            cleaned = _scrub(v)
            if cleaned is not _DROP:
                out[str(k)] = cleaned
        return out
    if isinstance(value, list | tuple):
        return [c for c in (_scrub(v) for v in value) if c is not _DROP]
    if isinstance(value, str):
        return _scrub_text(value)
    return value


def _secret_text(text: str) -> bool:
    decoded = unquote(text)
    return any(p.search(decoded) for p in (EMAIL, GOOGLE_KEY, HTTP_CREDENTIAL))


def _secret_pair(pair: str) -> bool:
    name = unquote(pair.partition("=")[0])
    return bool(SECRET_QUERY_NAME.search(name) or SECRET_NAME.search(name)) or _secret_text(pair)


def _signed(part: str) -> bool:
    return any(SIGNED_QUERY_NAME.search(unquote(p.partition("=")[0])) for p in _pairs(part))


def _pairs(part: str) -> list[str]:
    return [p for p in re.split(r"[&?]", part) if p]


def _clean_url(url: str) -> tuple[str, bool]:
    """``(url without secret parameters, whether it was a signed link)``."""
    rest, hash_mark, fragment = url.partition("#")
    base, question, query = rest.partition("?")
    if _signed(query) or _signed(fragment):
        return base, True
    cleaned = base
    if question:
        kept = [p for p in query.split("&") if not _secret_pair(p)]
        cleaned += "?" + "&".join(kept) if kept else ""
    if hash_mark:
        # ``#a=1&b=2`` or a single-page-app route ``#/callback?a=1&b=2``.
        route, qmark, params = fragment.partition("?") if "?" in fragment else ("", "", fragment)
        pieces = params.split("&")
        kept = [p for p in pieces if "=" not in p or not _secret_pair(p)]
        if kept == pieces:
            cleaned += "#" + fragment
        else:
            rebuilt = route + (qmark + "&".join(kept) if kept else "")
            cleaned += "#" + rebuilt if rebuilt else ""
    return cleaned, False


def _replace_url(match: re.Match[str]) -> str:
    url = match.group(0)
    trail = ""
    while url and url[-1] in _URL_TRAIL:
        url, trail = url[:-1], url[-1] + trail
    return _clean_url(url)[0] + trail


def _redact_assignment(match: re.Match[str]) -> str:
    if not SECRET_NAME.search(match.group("name")):
        return match.group(0)
    value = match.group("value")
    quote = value[0] if value[:1] in ("'", '"') and value[-1:] == value[0] else ""
    head = match.group("q") + match.group("name") + match.group("q") + match.group("sep")
    return head + quote + REDACTED + quote


def _scrub_text(text: str) -> object:
    stripped = text.strip()
    whole = URL.fullmatch(stripped)
    if whole and _clean_url(stripped)[1]:
        return _DROP
    text = URL.sub(_replace_url, text)
    text = BARE_ASSIGNMENT.sub(_redact_assignment, text)
    text = HTTP_CREDENTIAL.sub(lambda m: f"{m.group(1)} {REDACTED}", text)
    text = GOOGLE_KEY.sub(REDACTED, text)
    return EMAIL.sub("[email]", text)
