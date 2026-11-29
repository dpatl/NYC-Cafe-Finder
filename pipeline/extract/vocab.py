"""The versioned cafe attribute vocabulary.

``VOCABULARIES`` maps each version to its attributes. ``VOCAB_VERSION`` is the
version new mentions files declare, and ``ATTRIBUTES`` is its vocabulary.
``pipeline.extract.mentions.validate`` checks each file against the version it
declares and rejects any attribute not listed there.

Published versions are frozen: changing an attribute's name, kind, allowed
values or constraints (bounds, lengths, list sizes) means adding a new version,
never editing an old one. ``v1`` is task 31's vocabulary. ``v2`` (task 52) is a
superset of ``v1``: it adds ``outlets = "some"``, ``wifi = "weekdays_only"`` and
``"booths"`` in ``seating_types``, and raises ``seating_types`` ``max_items``
from 5 to 6 so every seating value fits. Every stored ``v1`` attribute is
therefore also a valid ``v2`` attribute.

The per-attribute ``scope`` field (task 51, ``"venue"`` or ``"list"``) says how
an attribute's evidence applies, not what values it may take. It sits beside
``value`` and ``evidence`` in a mentions file, outside this vocabulary, so adding
it does not need a new version.
"""

from __future__ import annotations

from collections.abc import Mapping
from dataclasses import dataclass, replace
from enum import StrEnum

VOCAB_VERSION = "v2"
"""The version new mentions files declare."""


class Kind(StrEnum):
    """The value kinds an attribute can have."""

    ENUM = "enum"
    """One of ``values``."""
    BOOL = "bool"
    """``true`` or ``false``."""
    INT = "int"
    """An integer within ``bounds`` (inclusive)."""
    TIME = "time"
    """``"HH:MM"``; ``bounds`` gives the allowed range in minutes after midnight.

    ``closes`` allows ``"24:00"`` to ``"29:59"`` for after-midnight closes."""
    TEXT = "text"
    """A non-empty string of at most ``max_length`` characters."""
    ENUM_LIST = "enum_list"
    """A list of distinct ``values``, at most ``max_items`` long."""
    TEXT_LIST = "text_list"
    """A list of non-empty strings, at most ``max_items`` long, each at most ``max_length``."""


@dataclass(frozen=True)
class AttributeSpec:
    """One attribute: its name, kind, constraints and a description for the agent."""

    name: str
    kind: Kind
    description: str
    values: tuple[str, ...] = ()
    bounds: tuple[int, int] | None = None
    """Inclusive ``(min, max)``: the value for ``int``, minutes after midnight for ``time``."""
    max_length: int | None = None
    max_items: int | None = None


def _enum(name: str, values: tuple[str, ...], description: str) -> AttributeSpec:
    return AttributeSpec(name, Kind.ENUM, description, values=values)


_V1_SPECS: tuple[AttributeSpec, ...] = (
    _enum("laptop_friendly", ("yes", "limited", "no"), "Whether working on a laptop is welcome."),
    _enum(
        "laptop_policy",
        ("allowed", "time_limit", "weekends_no_laptops", "no_laptops"),
        "The cafe's stated laptop rule.",
    ),
    AttributeSpec(
        "time_limit_minutes",
        Kind.INT,
        "Stated seating or laptop time limit, in minutes.",
        bounds=(15, 480),
    ),
    _enum("wifi", ("none", "available", "good", "unreliable"), "Wifi availability and quality."),
    AttributeSpec(
        "wifi_password_required", Kind.BOOL, "Whether the wifi needs a password or a receipt code."
    ),
    _enum("outlets", ("none", "few", "many"), "How many power outlets customers can use."),
    _enum("seating", ("very_limited", "limited", "ample"), "How much seating there is."),
    AttributeSpec(
        "seating_types",
        Kind.ENUM_LIST,
        "Kinds of seating available.",
        values=("bar", "communal_table", "small_tables", "couches", "outdoor"),
        max_items=5,
    ),
    _enum("noise", ("quiet", "moderate", "loud"), "Typical noise level."),
    _enum("crowding", ("usually_empty", "moderate", "busy", "packed"), "How crowded it gets."),
    AttributeSpec(
        "best_times",
        Kind.TEXT,
        "When to go for a seat or a quiet spot, in a few words.",
        max_length=80,
    ),
    AttributeSpec("opens", Kind.TIME, "Opening time, HH:MM 24h.", bounds=(0, 23 * 60 + 59)),
    AttributeSpec(
        "closes",
        Kind.TIME,
        "Closing time, HH:MM 24h; 24:00-29:59 for after-midnight closes.",
        bounds=(0, 29 * 60 + 59),
    ),
    AttributeSpec("open_late", Kind.BOOL, "Whether it closes at or after 21:00."),
    _enum("price", ("$", "$$", "$$$"), "Relative price level."),
    AttributeSpec(
        "what_to_order",
        Kind.TEXT_LIST,
        "Recommended items, as named in the document.",
        max_items=5,
        max_length=60,
    ),
    _enum(
        "food",
        ("none", "pastries", "light_menu", "full_menu"),
        "How much food is served.",
    ),
    AttributeSpec(
        "vibe",
        Kind.ENUM_LIST,
        "The atmosphere, as up to four tags.",
        values=(
            "cozy",
            "minimal",
            "bright",
            "dim",
            "aesthetic",
            "study",
            "social",
            "plants",
            "music",
            "historic",
        ),
        max_items=4,
    ),
    _enum("bathroom", ("yes", "no", "customers_only"), "Whether there is a bathroom to use."),
)

_V1: Mapping[str, AttributeSpec] = {spec.name: spec for spec in _V1_SPECS}


def _extend(base: AttributeSpec, values: tuple[str, ...], description: str) -> AttributeSpec:
    return replace(base, values=base.values + values, description=description)


_V2: Mapping[str, AttributeSpec] = {
    **_V1,
    "outlets": _extend(
        _V1["outlets"],
        ("some",),
        'How many power outlets customers can use; "some" when outlets are'
        " mentioned but not how many.",
    ),
    "wifi": _extend(
        _V1["wifi"],
        ("weekdays_only",),
        'Wifi availability and quality; "weekdays_only" when it is offered on'
        " weekdays but not weekends.",
    ),
    "seating_types": replace(
        _extend(_V1["seating_types"], ("booths",), "Kinds of seating available."),
        max_items=6,
    ),
}

VOCABULARIES: Mapping[str, Mapping[str, AttributeSpec]] = {"v1": _V1, "v2": _V2}
"""Every published vocabulary, by version."""

ATTRIBUTES: Mapping[str, AttributeSpec] = VOCABULARIES[VOCAB_VERSION]
"""Every attribute in the current vocabulary, by name."""
