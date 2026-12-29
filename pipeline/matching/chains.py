"""Which chain-null cafes are branches of a chain already in ``cafes.chain`` (task 135).

Pure and exact: no fuzzy scores and no new chains. A cafe is a branch when its name
compares equal to a chain value, or to the name of a cafe already labelled with it.
"""

from __future__ import annotations

from collections import defaultdict
from collections.abc import Iterable, Mapping, Sequence
from dataclasses import dataclass

from pipeline.matching.normalize import leading_stop_words, normalize_name

RULE_CHAIN_NAME = "chain_name"
RULE_BRANCH_NAME = "branch_name"


@dataclass(frozen=True)
class ChainCafe:
    """One ``cafes`` row."""

    id: int
    name: str
    chain: str | None


@dataclass(frozen=True)
class ReviewedSkip:
    """A cafe whose name points at a chain but that is left alone, and why."""

    name: str
    reason: str


# Cafes judged by review not to be branches, by cafe id. A skip holds only while the
# cafe keeps this name. 347 also fails the name comparison (``chain_key``).
REVIEWED_SKIPS: Mapping[int, ReviewedSkip] = {
    347: ReviewedSkip(
        "CAFE COCO",
        "Queens coffee shop (category coffee), not the CoCo bubble tea chain: its name "
        "opens with 'Cafe', which no CoCo chain or branch name does.",
    ),
    3000: ReviewedSkip(
        "Joe Coffee Shop",
        "name matches the Joe Coffee chain but the listing's website is not Joe Coffee's "
        "and no labelled Joe Coffee branch shares its address or phone; likely not a branch",
    ),
}


@dataclass(frozen=True)
class ChainUpdate:
    """One ``cafes.chain`` value to set, and the rule that matched."""

    cafe_id: int
    name: str
    chain: str
    rule: str


def chain_key(name: str) -> str:
    """``normalize_name``, keeping the stop words the name opens with.

    "Cafe" tells "Cafe Coco" (a coffee shop) from the chain CoCo, and "Coffee" tells
    "Coffee Project" from "The Project".
    """
    return f"{leading_stop_words(name)}|{normalize_name(name)}"


def plan_chain_updates(
    cafes: Iterable[ChainCafe], skips: Mapping[int, ReviewedSkip] = REVIEWED_SKIPS
) -> list[ChainUpdate]:
    """The chain-null rows that match exactly one chain, sorted by cafe id.

    Rows in ``skips`` are left out.
    """
    rows = list(cafes)
    chain_names: defaultdict[str, set[str]] = defaultdict(set)
    branch_names: defaultdict[str, set[str]] = defaultdict(set)
    for cafe in rows:
        if cafe.chain and cafe.chain.strip():
            chain_names[chain_key(cafe.chain)].add(cafe.chain)
            branch_names[chain_key(cafe.name)].add(cafe.chain)

    updates: list[ChainUpdate] = []
    for cafe in sorted(rows, key=lambda c: c.id):
        if cafe.chain is not None or not normalize_name(cafe.name):
            continue
        skip = skips.get(cafe.id)
        if skip is not None and skip.name == cafe.name:
            continue
        key = chain_key(cafe.name)
        named = chain_names.get(key, set())
        found = named | branch_names.get(key, set())
        if len(found) != 1:
            continue
        rule = RULE_CHAIN_NAME if named else RULE_BRANCH_NAME
        updates.append(ChainUpdate(cafe.id, cafe.name, found.pop(), rule))
    return updates


def _literal(value: str) -> str:
    return "'" + value.replace("'", "''") + "'"


def render_chain_sql(updates: Sequence[ChainUpdate]) -> str:
    """One re-runnable statement setting ``chain`` where id and name still match."""
    if not updates:
        return "-- no chain updates\n"
    values = ",\n".join(
        f"  ({u.cafe_id}, {_literal(u.name)}, {_literal(u.chain)})" for u in updates
    )
    return (
        "update cafes\n"
        "set chain = v.chain\n"
        f"from (values\n{values}\n) as v(id, name, chain)\n"
        "where cafes.id = v.id and cafes.name = v.name and cafes.chain is null;\n"
    )
