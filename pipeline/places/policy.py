"""Which candidates are cafes, and which may create a new ``cafes`` row on their own.

Recommendation adopted for task 23 (change the constants here if the owner disagrees):
a new cafe needs a CAFE primary category, or a SECONDARY primary category with a
coffee alternate; confidence of at least ``MIN_CONFIDENCE``; and an operating
status that is not closed. A missing confidence never qualifies; a missing
status does not block.
"""

from __future__ import annotations

from pipeline.places.candidate import CafeCandidate

CAFE_CATEGORIES = frozenset({"coffee_shop", "cafe", "tea_room", "bubble_tea_shop"})
SECONDARY_CATEGORIES = frozenset({"bakery", "donut_shop", "juice_bar", "dessert_shop"})
COFFEE_ALTERNATES = frozenset({"coffee_shop", "cafe"})
MIN_CONFIDENCE = 0.70
CLOSED_STATUSES = frozenset({"closed", "permanently_closed"})


def is_cafe_like(c: CafeCandidate) -> bool:
    """True for a CAFE primary category, or SECONDARY with a coffee alternate."""
    if c.primary_category in CAFE_CATEGORIES:
        return True
    return c.primary_category in SECONDARY_CATEGORIES and any(
        alt in COFFEE_ALTERNATES for alt in c.alternate_categories
    )


def qualifies_as_new_cafe(c: CafeCandidate) -> bool:
    """True when the candidate may create a new cafe without matching an existing one."""
    return (
        is_cafe_like(c)
        and c.confidence is not None
        and c.confidence >= MIN_CONFIDENCE
        and c.operating_status not in CLOSED_STATUSES
    )
