"""Which candidates are cafes, and which may create a new ``cafes`` row on their own.

Recommendation adopted for task 23 (change the constants here if the owner disagrees):
a new cafe needs a CAFE primary category, or a SECONDARY primary category with a
coffee category among its alternates or taxonomy hierarchy; confidence of at least
``MIN_CONFIDENCE``; and an operating status that is not closed. A missing
confidence never qualifies; a missing status does not block. ``is_cafe_like``
(used for linking to existing cafes) is looser: any CAFE or SECONDARY primary
category. ``links_by_coffee_role`` admits a place with any other primary category (a
bar, say) whose alternates or hierarchy contain ``coffee_shop`` or ``cafe``, but only
for linking to an existing cafe at accept level: such a place never creates a cafe or
a review row.

OSM rule (task 29), applied only when ``source == "osm"``: OpenStreetMap has no
confidence score, so an OSM place may create a new cafe when it has a coffee role
(``OSM_CATEGORIES`` gives ``cafe`` or ``coffee_shop``), a name, an NYC borough (from
its postcode, so it is provably in NYC), and either a street address or a website.
Anything less goes through the usual ``review_low_confidence`` path: an unlinked
source row and a pending review. An OSM place whose ``opening_hours`` is exactly
``closed`` or ``off`` (case and surrounding whitespace ignored, ``hours_mean_closed``)
is closed: ``from_osm`` sets its ``operating_status`` to ``closed``, and the OSM rule
also refuses it on its own (task 62); Overture places are not affected. The borough
also comes from the coordinates when there is no NYC postcode (``nyc.borough_for``).
The Overture rule above is unchanged.
"""

from __future__ import annotations

from pipeline.places.candidate import CafeCandidate

CAFE_CATEGORIES = frozenset({"coffee_shop", "cafe", "tea_room", "bubble_tea_shop"})
SECONDARY_CATEGORIES = frozenset({"bakery", "donut_shop", "juice_bar", "dessert_shop"})
COFFEE_ALTERNATES = frozenset({"coffee_shop", "cafe"})
MIN_CONFIDENCE = 0.70
CLOSED_STATUSES = frozenset({"closed", "permanently_closed"})
# OSM tag (key, value) -> primary category, checked in order.
OSM_CATEGORIES: dict[tuple[str, str], str] = {
    ("amenity", "cafe"): "cafe",
    ("shop", "coffee"): "coffee_shop",
}
OSM_SOURCE = "osm"
# OSM ``opening_hours`` values that mean the place is closed (after strip + lower).
CLOSED_OPENING_HOURS = frozenset({"closed", "off"})
NYC_BOROUGHS = frozenset({"Manhattan", "Brooklyn", "Queens", "Bronx", "Staten Island"})


def is_cafe_like(c: CafeCandidate) -> bool:
    """True when the primary category is in the CAFE or SECONDARY set.

    Ignores confidence and alternates, so a bakery-cafe already in ``cafes`` can be
    linked even from a record (such as Alexandria's) that carries no alternates.
    """
    return c.primary_category in CAFE_CATEGORIES | SECONDARY_CATEGORIES


def _has_coffee_alternate(c: CafeCandidate) -> bool:
    return any(cat in COFFEE_ALTERNATES for cat in (*c.alternate_categories, *c.category_hierarchy))


def links_by_coffee_role(c: CafeCandidate) -> bool:
    """True when ``c`` is not cafe-like but its alternates or hierarchy hold a coffee role.

    Such a place (the Book Club Bar case) may only be linked to an existing cafe it
    matches at accept level.
    """
    return not is_cafe_like(c) and _has_coffee_alternate(c)


def _has_coffee_role(c: CafeCandidate) -> bool:
    """CAFE primary, or SECONDARY primary with a coffee alternate or hierarchy entry."""
    if c.primary_category in CAFE_CATEGORIES:
        return True
    return c.primary_category in SECONDARY_CATEGORIES and _has_coffee_alternate(c)


def qualifies_as_new_cafe(c: CafeCandidate) -> bool:
    """True when the candidate may create a new cafe without matching an existing one.

    OSM places use ``qualifies_as_new_osm_cafe``; every other source the Overture rule.
    """
    if c.source == OSM_SOURCE:
        return qualifies_as_new_osm_cafe(c)
    return (
        _has_coffee_role(c)
        and c.confidence is not None
        and c.confidence >= MIN_CONFIDENCE
        and c.operating_status not in CLOSED_STATUSES
    )


def hours_mean_closed(opening_hours: str | None) -> bool:
    """True when ``opening_hours`` is exactly ``closed`` or ``off`` (case and spaces ignored)."""
    return opening_hours is not None and opening_hours.strip().lower() in CLOSED_OPENING_HOURS


def qualifies_as_new_osm_cafe(c: CafeCandidate) -> bool:
    """The OSM rule: coffee role, a name, an NYC borough, an address or a website, not closed."""
    return (
        _has_coffee_role(c)
        and bool(c.name.strip())
        and c.borough in NYC_BOROUGHS
        and bool(c.address or c.website)
        and c.operating_status not in CLOSED_STATUSES
        and not hours_mean_closed(c.opening_hours)
    )
