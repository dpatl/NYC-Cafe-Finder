"""Shared fixtures for the task 33 mention load-prep tests.

Not a test module (no ``test_`` prefix). The modules under test
(``pipeline.matching.neighborhoods``, ``pipeline.matching.mention_match``,
``pipeline.extract.load``, ``pipeline.extract.prepare``) do not exist until task 33
is implemented, so they are imported at call time: a missing module fails each test
with a clear ``ModuleNotFoundError`` instead of breaking collection.

Assumed interfaces (from the task 33 spec; attribute access on returned objects):

- ``neighborhoods.resolve_hint(text) -> Neighborhood | Borough | None``.
  ``Neighborhood`` has ``name``, ``borough``, a centroid (``lat``/``lon``, or
  ``latitude``/``longitude``), ``radius_m`` and ``aliases``. A ``Borough`` is either a
  ``str`` or an object with ``name``. ``NEIGHBORHOODS`` is a sequence of
  ``Neighborhood`` or a mapping whose values are.
- ``mention_match.match_mention(mention, cafes_index) -> MentionMatch`` with
  ``cafe_id``, ``score``, ``needs_review``, ``reasons`` (dict) and ``candidates``
  (list; each item an int cafe id or a mapping holding ``cafe_id`` or ``id``).
  ``mention`` is a ``pipeline.extract.mentions.ValidMention``. ``cafes_index`` is
  built by ``mention_match.build_index(cafes)`` when the module defines it, else it
  is ``GridIndex(cafes)`` from task 25.
- ``load.build_mention_rows(report, documents, cafes) -> list[MentionRow]``:
  ``report`` is what ``mentions.validate`` returns, ``documents`` maps
  ``document_url -> (document_id, body)``, ``cafes`` is a list of ``ExistingCafe``.
  The file's ``extractor_version`` reaches the rows, so ``validate`` is assumed to
  carry it on the report.
- ``load.render_mentions_sql(rows) -> str | list[str]``.
"""

from __future__ import annotations

import importlib
import re
import unicodedata
from collections.abc import Iterable, Mapping, Sequence
from typing import Any

from pipeline.extract.mentions import ValidMention
from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.geo import GridIndex

M_PER_DEG_LAT = 111_195.0
M_PER_DEG_LON = 84_300.0  # at about 40.7 N

EXTRACTOR_VERSION = "agent-test-model-v1"

# Brooklyn, Park Slope: kilometres from every Manhattan neighbourhood centroid.
PARK_SLOPE = (40.6720, -73.9770)

ABRACO_ID = 101
JOE_WV_ID = 201
JOE_BK_ID = 202
STARBUCKS_IDS = (301, 302, 303, 304, 305, 306)
DEVOCION_ID = 401


def neighborhoods() -> Any:
    return importlib.import_module("pipeline.matching.neighborhoods")


def mention_match_module() -> Any:
    return importlib.import_module("pipeline.matching.mention_match")


def load_module() -> Any:
    return importlib.import_module("pipeline.extract.load")


def mentions_module() -> Any:
    return importlib.import_module("pipeline.extract.mentions")


def fold(s: str) -> str:
    """Casefold, strip accents and everything but letters and digits."""
    decomposed = unicodedata.normalize("NFKD", s.casefold())
    return re.sub(r"[^0-9a-z]", "", "".join(c for c in decomposed if not unicodedata.combining(c)))


def area_name(area: Any) -> str:
    """The name of a resolved area (a ``str`` borough or any object with ``name``)."""
    if isinstance(area, str):
        return area
    name = area.name
    assert isinstance(name, str)
    return name


def centroid(area: Any) -> tuple[float, float]:
    lat = getattr(area, "lat", None)
    if lat is None:
        lat = area.latitude
    lon = getattr(area, "lon", None)
    if lon is None:
        lon = area.longitude
    return float(lat), float(lon)


def all_neighborhoods() -> list[Any]:
    value = neighborhoods().NEIGHBORHOODS
    if isinstance(value, Mapping):
        return list(value.values())
    return list(value)


def area_centroid(hint: str) -> tuple[float, float]:
    area = neighborhoods().resolve_hint(hint)
    assert area is not None, f"fixture needs resolve_hint({hint!r}) to resolve"
    return centroid(area)


def offset(point: tuple[float, float], north_m: float, east_m: float = 0.0) -> tuple[float, float]:
    return point[0] + north_m / M_PER_DEG_LAT, point[1] + east_m / M_PER_DEG_LON


def cafe(id_: int, name: str, at: tuple[float, float], address: str | None = None) -> ExistingCafe:
    return ExistingCafe(
        id=id_,
        name=name,
        address=address,
        phone=None,
        website=None,
        latitude=at[0],
        longitude=at[1],
    )


def fixture_cafes() -> list[ExistingCafe]:
    """A handful of cafes placed relative to the module's own neighbourhood centroids."""
    ev = area_centroid("East Village")
    wv = area_centroid("West Village")
    midtown = area_centroid("Midtown")
    wburg = area_centroid("Williamsburg")
    cafes = [
        cafe(ABRACO_ID, "Abraço", ev, "81 E 7th St"),
        cafe(JOE_WV_ID, "Joe Coffee", wv, "141 Waverly Pl"),
        cafe(JOE_BK_ID, "Joe Coffee Company", PARK_SLOPE, "300 7th Ave"),
        cafe(DEVOCION_ID, "Devoción", wburg, "69 Grand St"),
    ]
    for i, id_ in enumerate(STARBUCKS_IDS):
        cafes.append(
            cafe(id_, "Starbucks", offset(midtown, 40.0 * i, 30.0 * i), f"{100 + i} W 43rd St")
        )
    return cafes


def build_index(cafes: Sequence[ExistingCafe]) -> Any:
    mm = mention_match_module()
    builder = getattr(mm, "build_index", None)
    if builder is not None:
        return builder(list(cafes))
    return GridIndex(list(cafes))


def mention(
    cafe_name: str,
    location_hint: str | None = None,
    *,
    borough: str | None = None,
    address_hint: str | None = None,
    url: str = "https://example.com/doc",
) -> ValidMention:
    return ValidMention(
        document_url=url,
        cafe_name=cafe_name,
        location_hint=location_hint,
        borough=borough,
        address_hint=address_hint,
        sentiment="positive",
        attributes={"wifi": {"value": "good", "evidence": "great wifi here"}},
    )


def match(m: ValidMention, cafes: Sequence[ExistingCafe] | None = None) -> Any:
    index = build_index(fixture_cafes() if cafes is None else cafes)
    return mention_match_module().match_mention(m, index)


def candidate_ids(candidates: Iterable[Any]) -> list[int]:
    out: list[int] = []
    for c in candidates:
        if isinstance(c, Mapping):
            value = c.get("cafe_id", c.get("id"))
        else:
            value = c
        assert isinstance(value, int) and not isinstance(value, bool), c
        out.append(value)
    return out


# --- Documents and mentions files -------------------------------------------------

SINGLE_URL = "https://example.com/blog/abraco-review"
LISTICLE_URL = "https://example.com/blog/best-laptop-cafes"
NEGATION_URL = "https://www.tiktok.com/@x/video/1"

SINGLE_BODY = (
    "Abraço in the East Village is tiny but the espresso is excellent. "
    "Great wifi and a few outlets by the window."
)

FILLER = "We walked around the neighborhood for a while before settling in. " * 10

LISTICLE_BODY = (
    "Our favourite laptop cafes this winter.\n"
    "1. Abraço, East Village. The cortado is perfect and there are a few outlets along "
    "the wall. "
    + FILLER
    + "2. Devoción, Williamsburg. Huge skylight, ample seating and great wifi throughout "
    "the space."
)

NEGATION_BODY = (
    "Abraço in the East Village has great espresso, but there is no wifi here on weekends."
)


def attr(value: object, evidence: str) -> dict[str, object]:
    return {"value": value, "evidence": evidence}


def mention_entry(
    cafe_name: str,
    attributes: Mapping[str, object],
    *,
    location_hint: str | None = "East Village",
    borough: str | None = None,
    address_hint: str | None = None,
) -> dict[str, object]:
    return {
        "cafe_name": cafe_name,
        "location_hint": location_hint,
        "borough": borough,
        "address_hint": address_hint,
        "sentiment": "positive",
        "attributes": dict(attributes),
    }


def single_doc() -> dict[str, object]:
    return {
        "document_url": SINGLE_URL,
        "mentions": [
            mention_entry(
                "Abraco",
                {
                    "wifi": attr("good", "Great wifi and a few outlets"),
                    "outlets": attr("few", "a few outlets by the window"),
                },
            )
        ],
    }


def listicle_doc() -> dict[str, object]:
    return {
        "document_url": LISTICLE_URL,
        "mentions": [
            mention_entry(
                "Abraco",
                {
                    "outlets": attr("few", "a few outlets along the wall"),
                    # Quoted from the Devoción paragraph, far from any "Abraço". Not the
                    # exact quote Devoción uses, so the task 51 shared-evidence rule
                    # leaves Devoción's wifi alone and this stays a proximity case.
                    "wifi": attr("good", "and great wifi throughout the space"),
                },
            ),
            mention_entry(
                "Devoción",
                {
                    "seating": attr("ample", "ample seating and great wifi"),
                    "wifi": attr("good", "great wifi throughout the space"),
                },
                location_hint="Williamsburg",
            ),
        ],
    }


def negation_doc() -> dict[str, object]:
    return {
        "document_url": NEGATION_URL,
        "mentions": [mention_entry("Abraco", {"wifi": attr("available", "wifi here on weekends")})],
    }


def mentions_file(*documents: Mapping[str, object]) -> dict[str, object]:
    return {
        "vocab_version": "v1",
        "extractor_version": EXTRACTOR_VERSION,
        "documents": [dict(d) for d in documents],
    }


DOC_IDS = {SINGLE_URL: 11, LISTICLE_URL: 12, NEGATION_URL: 13}
BODIES = {SINGLE_URL: SINGLE_BODY, LISTICLE_URL: LISTICLE_BODY, NEGATION_URL: NEGATION_BODY}


def documents_map(bodies: Mapping[str, str] | None = None) -> dict[str, tuple[int, str]]:
    source = BODIES if bodies is None else bodies
    return {url: (DOC_IDS.get(url, 99), body) for url, body in source.items()}


def validate(file: Mapping[str, object], bodies: Mapping[str, str] | None = None) -> Any:
    return mentions_module().validate(file, dict(BODIES if bodies is None else bodies))


def build_rows(
    file: Mapping[str, object],
    bodies: Mapping[str, str] | None = None,
    cafes: Sequence[ExistingCafe] | None = None,
) -> list[Any]:
    report = validate(file, bodies)
    rows = load_module().build_mention_rows(
        report, documents_map(bodies), list(fixture_cafes() if cafes is None else cafes)
    )
    return list(rows)


def render(rows: Sequence[Any]) -> str:
    result = load_module().render_mentions_sql(list(rows))
    if isinstance(result, str):
        return result
    assert isinstance(result, list) and all(isinstance(s, str) for s in result)
    return "\n".join(result)


def squash(sql: str) -> str:
    """Lower-case SQL with runs of whitespace collapsed, for text assertions."""
    return re.sub(r"\s+", " ", sql).lower()


def reasons_of(errors: Iterable[Any]) -> list[str]:
    out: list[str] = []
    for e in errors:
        reason = e.get("reason") if isinstance(e, Mapping) else e.reason
        assert isinstance(reason, str)
        out.append(reason)
    return out
