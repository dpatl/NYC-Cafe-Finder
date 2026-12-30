"""The ``CafeCandidate`` value object and phone/website normalisers."""

from __future__ import annotations

import re
from collections.abc import Mapping
from dataclasses import dataclass, field

_NON_DIGIT = re.compile(r"\D")
_EXTENSION = re.compile(r"x|ext|#", re.IGNORECASE)
_LABEL = re.compile(r"^\s*(?:fax|phone|tel)\b\s*[:.]?", re.IGNORECASE)
_SCHEME = re.compile(r"^[a-z][a-z0-9+.-]*://", re.IGNORECASE)


@dataclass(frozen=True)
class CafeCandidate:
    """One place from an external source, normalised for matching against ``cafes``.

    ``source`` is ``"overture"``, ``"osm"`` or ``"dohmh"``; ``raw`` is the original record.
    ``raw`` is left out of equality and hashing, so candidates are hashable.

    ``alternate_categories`` holds only the source's true alternates;
    ``category_hierarchy`` holds the taxonomy path from root to leaf (for example
    ``("food_and_drink", "beverage_shop", "coffee_shop")``). It is keyword-only with
    default ``()`` so existing constructors keep working.
    """

    source: str
    source_id: str
    name: str
    address: str | None
    zipcode: str | None
    borough: str | None
    phone: str | None
    website: str | None
    latitude: float
    longitude: float
    primary_category: str | None
    alternate_categories: tuple[str, ...]
    category_hierarchy: tuple[str, ...] = field(default=(), kw_only=True)
    confidence: float | None
    operating_status: str | None
    brand: str | None
    opening_hours: str | None
    raw: Mapping[str, object] = field(hash=False, compare=False)


def normalize_phone(s: str | None) -> str | None:
    """Return the 10 US digits of ``s`` (a leading country code 1 is dropped), else None.

    A leading ``Fax``, ``Phone`` or ``Tel`` label is dropped first (so the x in ``Fax`` is
    not read as an extension). An extension (from the first ``x``, ``ext`` or ``#``) is
    cut off before digits are counted.
    """
    if s is None:
        return None
    number = _LABEL.sub("", s, count=1)
    digits = _NON_DIGIT.sub("", _EXTENSION.split(number, maxsplit=1)[0])
    if len(digits) == 11 and digits.startswith("1"):
        digits = digits[1:]
    return digits if len(digits) == 10 else None


def normalize_website(s: str | None) -> str | None:
    """Return ``s`` without scheme, ``www.`` or trailing slash, host lowercased; None if blank.

    The path is kept: ``https://WWW.Example.COM/menu/`` becomes ``example.com/menu``.
    """
    if s is None:
        return None
    text = _SCHEME.sub("", s.strip())
    host, sep, path = text.partition("/")
    host = host.lower()
    if host.startswith("www."):
        host = host[4:]
    result = (host + sep + path).rstrip("/")
    return result or None
