"""Which candidates are cafes, and which may create a new ``cafes`` row on their own.

Recommendation adopted for task 23 (change the constants here if the owner disagrees):
a new cafe needs a CAFE primary category, or a SECONDARY primary category with a
coffee category among its alternates or taxonomy hierarchy; confidence of at least
``MIN_CONFIDENCE``; and an operating status that is not closed. A missing
confidence never qualifies; a missing status does not block. ``is_cafe_like``
(used for linking to existing cafes) is looser: any CAFE or SECONDARY primary
category.
"""

from __future__ import annotations

from pipeline.places.candidate import CafeCandidate

CAFE_CATEGORIES = frozenset({"coffee_shop", "cafe", "tea_room", "bubble_tea_shop"})
SECONDARY_CATEGORIES = frozenset({"bakery", "donut_shop", "juice_bar", "dessert_shop"})
COFFEE_ALTERNATES = frozenset({"coffee_shop", "cafe"})
MIN_CONFIDENCE = 0.70
CLOSED_STATUSES = frozenset({"closed", "permanently_closed"})


def is_cafe_like(c: CafeCandidate) -> bool:
    """True when the primary category is in the CAFE or SECONDARY set.

    Ignores confidence and alternates, so a bakery-cafe already in ``cafes`` can be
    linked even from a record (such as Alexandria's) that carries no alternates.
    """
    return c.primary_category in CAFE_CATEGORIES | SECONDARY_CATEGORIES


def _has_coffee_role(c: CafeCandidate) -> bool:
    """CAFE primary, or SECONDARY primary with a coffee alternate or hierarchy entry."""
    if c.primary_category in CAFE_CATEGORIES:
        return True
    return c.primary_category in SECONDARY_CATEGORIES and any(
        cat in COFFEE_ALTERNATES for cat in (*c.alternate_categories, *c.category_hierarchy)
    )


def qualifies_as_new_cafe(c: CafeCandidate) -> bool:
    """True when the candidate may create a new cafe without matching an existing one."""
    return (
        _has_coffee_role(c)
        and c.confidence is not None
        and c.confidence >= MIN_CONFIDENCE
        and c.operating_status not in CLOSED_STATUSES
    )
