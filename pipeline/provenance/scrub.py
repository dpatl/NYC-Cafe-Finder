"""The one provenance scrubber (task 80): ``scrub(value)`` removes every secret form.

Applied to ``harvest_requests.query_or_params`` (``pipeline.provenance.requests.clean_params``
is this function), to ``documents.raw_meta`` (``pipeline.harvest.document.make_row``, and
again in ``pipeline.harvest.sql.render_documents_sql``) and to every datapoint the
``trace`` command prints, except the evidence ``quote``, which gets ``scrub_evidence``
(urls, emails, Google keys and HTTP credentials only). Pure, offline and idempotent:
``scrub(scrub(v)) == scrub(v)``.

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
  ``[redacted]``. A harmless ``name:`` / ``name=`` in front (``note: api_key=...``,
  ``Location: host/o?X-Goog-Signature=...``, ``Pro tip: password=...``) is kept and never
  hides the assignment behind it.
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
# The lookbehind starts a match only at the start of a run (linear on long runs).
EMAIL = re.compile(
    r"(?<![A-Za-z0-9._%+-])[A-Za-z0-9._%+-]+(?:@|%40)[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}"
)
GOOGLE_KEY = re.compile(r"AIza[0-9A-Za-z_-]{8,}")
HTTP_CREDENTIAL = re.compile(r"\b(Basic|Bearer)\s+[A-Za-z0-9._~+/=-]+", re.IGNORECASE)
REDACTED = "[redacted]"

URL = re.compile(r"https?://[^\s<>\"'()\[\]{}]+", re.IGNORECASE)
_URL_TRAIL = ".,;:!?"
# An assignment head: a name that does not continue a longer word, then ``:`` or ``=``.
# The value is matched separately, and only after a secret name, so a harmless head costs
# only its own length (no rescanning of the rest of the text).
BARE_ASSIGNMENT = re.compile(
    r"(?<![A-Za-z0-9_.\-])(?P<q>[\"']?)(?P<name>[A-Za-z_][A-Za-z0-9_.\-]*)(?P=q)"
    r"(?P<sep>[ \t]*[:=][ \t]*)",
)
# A quoted string, an already redacted value, or a run of characters up to a delimiter,
# optionally after a ``Basic`` / ``Bearer`` scheme word.
ASSIGNED_VALUE = re.compile(
    r"(?:(?:Basic|Bearer)[ \t]+)?"
    r"(?P<value>\[redacted\]|\"[^\"\n]*\"|'[^'\n]*'|[^\s&;,\"'#()\[\]{}<>]+)",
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


def _redact_assignments(text: str) -> str:
    """Every secret assignment's value redacted. A harmless ``name:`` / ``name=`` is kept
    and scanning resumes right after its separator, so it never hides a secret assignment
    behind it (``note: api_key=...``, ``q=access_token=...``). One left-to-right pass:
    each match either ends at a redacted value or moves past a separator."""
    out: list[str] = []
    pos = 0
    while True:
        head = BARE_ASSIGNMENT.search(text, pos)
        if head is None:
            break
        value = (
            ASSIGNED_VALUE.match(text, head.end())
            if SECRET_NAME.search(head.group("name"))
            else None
        )
        if value is None:
            out.append(text[pos : head.end()])
            pos = head.end()
            continue
        raw = value.group("value")
        quote = raw[0] if raw[:1] in ("'", '"') else ""
        out.append(text[pos : head.end()] + quote + REDACTED + quote)
        pos = value.end()
    out.append(text[pos:])
    return "".join(out)


def _evidence_passes(text: str) -> str:
    text = URL.sub(_replace_url, text)
    text = HTTP_CREDENTIAL.sub(lambda m: f"{m.group(1)} {REDACTED}", text)
    text = GOOGLE_KEY.sub(REDACTED, text)
    return EMAIL.sub("[email]", text)


def scrub_evidence(value: object) -> object:
    """A quote as evidence: only the url, email, Google key and HTTP credential passes.

    A quote is what a creator or commenter said, so ordinary words shaped like
    ``name: value`` (``Cookie: chocolate chip``, ``Pro tip: password=matcha``) are kept;
    bare-assignment redaction and secret-named keys apply only through ``scrub``.
    """
    return _evidence_passes(value) if isinstance(value, str) else value


def _scrub_text(text: str) -> object:
    stripped = text.strip()
    whole = URL.fullmatch(stripped)
    if whole and _clean_url(stripped)[1]:
        return _DROP
    text = URL.sub(_replace_url, text)
    return _evidence_passes(_redact_assignments(text))
