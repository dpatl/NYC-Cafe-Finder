"""Match a validated mention to a row of ``cafes`` by name and location hint.

Conservative by design: an uncertain match stays ``needs_review`` with its
candidates recorded, and a mention never creates a cafe.

0. Hints. A parenthesis in the mention name is read first: "Panther Coffee
   (Greenwich Village)" gives the location hint when the mention has none, "Plowshare
   (125th)" a street hint. A street hint is a bare street (``street_name``, no house
   number) from ``address_hint``, else ``location_hint``, else the parenthesis.
1. Names are compared in a matcher form: ``normalize_name`` (number words are digits:
   "Five Flies" is "5 flies") without trailing ``NAME_SUFFIXES`` ("roasters").
   Candidates are cafes whose ``token_set_ratio`` against the mention's form is at
   least ``CANDIDATE_NAME_SCORE``. A strict token subset ("Prince Tea House" /
   "PRINCE COFFEE HOUSE", "frame" / "A-FRAME") scores at most its ``token_sort_ratio``
   and below ``AUTO_MATCH_NAME_SCORE``, and is never auto-matched or suggested. Names
   that both carry digit tokens and differ in them (``numbers_differ``: "Twelve
   Chairs" / "Two Chairs")
   have every score capped below ``SUGGEST_NAME_SCORE``: listed, never strong,
   address or street hits, or suggested.
   Candidates are filtered by the hint: within
   the neighbourhood radius plus ``HINT_SLACK_M`` of its (approximate) centroid, or in
   the same borough when only a borough is known (``ExistingCafe.borough``, else the
   borough of the nearest neighbourhood centroid). The hint is ``location_hint``
   resolved by ``resolve_hint``, else the mention's ``borough``.
2. Auto-match (``needs_review`` false) only when the hint resolved and either
   - ``address_match``: exactly one cafe anywhere (not only inside the hint) has name
     score 100, ``token_sort_ratio`` at least ``AUTO_MATCH_NAME_SCORE`` (both on the
     plain normalised names), the same
     ``street_key`` as ``address_hint`` (a hint without the cafe's house-number letter
     counts: "1039 Fulton St" is "1039A Fulton Street") and a known borough among
     those the hint and ``borough`` name. ``street_key`` carries no borough, so when
     every such hit is in another borough ("774 Broadway" hinted NoHo, but the hit is
     in Brooklyn) the rule is ``review_address_other_borough``. This is the only way a
     chain auto-matches; or
   - ``street_match``: no house number but a street hint, and exactly one non-chain
     cafe with that exact name (as for ``address_match``) is on that street inside the
     hinted area ("Grizzly Coffee", "Coney Island Ave"; a branch on Bedford Ave far
     outside Williamsburg does not count). With a neighbourhood hint it is refused
     when another strong same-name candidate there is off the street; or
   - ``name_in_neighborhood``: the hint is a neighbourhood, the name is not a chain
     and exactly one candidate has (uncapped) name score at least
     ``AUTO_MATCH_NAME_SCORE``; it must not be a subset, and its ``token_sort_ratio``
     on the plain normalised names must also reach it, so "Joe" never auto-matches
     "Joe & The Juice", nor "Plowshare" "PLOWSHARES COFFEE ROASTERS" on the matcher
     form alone. A subset name nearby ("Sunflower" next to "Sunflower Espresso Bar")
     still makes the match ambiguous.
   A chain is a fuzzy name group (space-free ``fuzz.ratio`` at least
   ``CHAIN_NAME_SCORE``, linked transitively: "KUNG FU TEA"/"KUNGFU TEA") holding
   ``CHAIN_MIN_CAFES`` or more cafes. ``name_in_neighborhood`` is refused, in this
   order, with:
   - ``review_hint_conflict``: the areas the hint names (``resolve_all``) plus the
     mention's ``borough`` lie in more than one borough ("Koreatown" with borough
     Brooklyn, "Williamsburg Bridge, NoHo"); candidates are then searched in every one
     of those areas;
   - ``review_address_conflict``: ``address_hint`` has a street key and the
     candidate's differs;
   - ``review_street_conflict``: a bare street hint names another street of the same
     kind as the candidate's (two numbered streets, or two avenues); a numbered street
     against an avenue may be a cross street, so it is no conflict either way;
   - ``review_borough_mismatch``: the candidate's own borough is not the
     neighbourhood's (a Ridgewood, Queens cafe inside the Bushwick circle);
   - ``review_other_branch``: another branch (a strong name match, or the same fuzzy
     name group) is in the same borough or one that is unknown, or anywhere when the
     neighbourhood's name exists in several boroughs (Chinatown, Little Italy). It
     carries a suggestion only when that cafe is the one branch inside the
     neighbourhood (every other branch has coordinates outside it) and the
     neighbourhood's name is not one of several boroughs' (task 65, rule d).
   A name made only of stop tokens ("Coffee", "The Cafe") is ``review_generic_name``
   and never suggested, unless exactly one cafe in the hinted boroughs has that same
   normalised name at the hinted address (``address_match``). A one-word name from
   ``DESCRIPTIVE_WORDS`` ("Roast", "Corner Cafe", "The Bean") is held to the same
   address rule (``review_descriptive_name``) but may still be suggested.
   - ``review_outside_area`` (task 199): a neighbourhood hint left no candidate at
     all, and in the neighbourhood's borough exactly one cafe reaches
     ``CANDIDATE_NAME_SCORE`` (subset and longer names count), and it is a near-exact
     name (name score, ``token_sort_ratio`` and the plain-name score all at least
     ``AUTO_MATCH_NAME_SCORE``, not a subset; "18.5 gram coffee" hinted Flushing,
     2.2 km from its centroid). It is the only candidate added and is a suggestion,
     never an auto-match. Not for a chain name, with a bare street hint or any
     ``address_hint``, or when the name has no distinctive word outside
     neighbourhood and borough names ("Astoria Coffee"). Generic and descriptive
     names never reach it: their rules come first.
3. Otherwise ``needs_review`` is true and ``cafe_id`` is the best candidate only when
   both its ``token_set_ratio`` and ``token_sort_ratio`` are at least
   ``SUGGEST_NAME_SCORE`` and it beats the next by at least ``SUGGEST_MARGIN`` points.
   A numbered street hint ("125th St") is a cross street: Manhattan candidates rank by
   the streets between it and their grid position (``_grid_street``), and the nearest
   same-name branch is also clear when every close name is a Manhattan branch at least
   ``CROSS_STREET_MARGIN`` streets farther. With a street hint, strong same-name
   branches outside the area (in the hinted boroughs) are listed as candidates too,
   but never suggested; a candidate on the hinted street ranks first among equal names
   and is clear of same-name branches off it ("Broadway" picks the Broadway branch).
   No resolvable hint at all always means review. Task 65 adds, for suggestions only
   (auto-match is unchanged):
   - (a) with a street or address hint and no inside candidate of the exact name, the
     one local candidate on that street whose name holds every distinctive token of
     the mention is suggested over higher fuzzy scores ("Mud" -> MUD SPOT, E 9th St).
     That candidate may be a chain branch or a strict subset of the mention's name:
     it is only ever a suggestion, never an auto-match;
   - (b) below ``TOKEN_GATE_SCORE`` a distinctive token of the mention must be an exact
     token of the cafe name, and a name of ``SHORT_NAME_CHARS`` or fewer always needs an
     exact token ("Mud" is not "Maud", "Moka" not "MOA"); joined spellings ("Bcup" /
     "B-CUP") and a possessive or plural "s" ("Joe's" / JOE) count as exact;
   - (c) a soft subset, where the cafe name only adds ``GENERIC_SUFFIX_WORDS`` ("& goods",
     "bar") or the hinted neighbourhood's name ("CAFE GRUMPY CHELSEA") to a mention name
     with a distinctive token, scores ``SOFT_SUBSET_SCORE`` and may be suggested, except
     for a chain name; it stays a subset for every auto-match rule;
   - names that differ only in a plural "s" ("The Cloisters" / "The Cloister Cafe") are
     not suggested on a borough-only hint with no street or address: nothing local
     corroborates them.
4. Flagged ``cafes`` rows (``ExistingCafe.match_exclude``, task 71): a ``not_a_cafe``
   row is left out of the index, so it is never a candidate; a ``generic_name`` row is
   never auto-matched: a rule that would choose it gives ``review_flagged_generic`` with
   that cafe as the suggestion.
5. ``candidates`` holds the best ``MAX_CANDIDATES``; ``reasons`` always has
   ``name_score``, ``hint``, ``resolved_area``, ``areas`` (every area named),
   ``distance_m``, ``chain`` and ``rule`` (plus ``name_hint``, ``street`` and
   ``street_gap`` when there is one), and both are strict-JSON serialisable.
"""

from __future__ import annotations

import re
from collections import Counter
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field, replace

from rapidfuzz import fuzz, process

from pipeline.extract.mentions import ValidMention
from pipeline.matching.cafe_match import GENERIC_NAME, NOT_A_CAFE, ExistingCafe
from pipeline.matching.geo import GridIndex, haversine_m
from pipeline.matching.neighborhoods import (
    MANHATTAN,
    MULTI_BOROUGH_NAMES,
    Borough,
    Neighborhood,
    area_borough,
    nearest_borough,
    resolve_all,
    resolve_hint,
    without_area_names,
)
from pipeline.matching.normalize import (
    is_generic_name,
    normalize_name,
    numbered_street,
    numbers_differ,
    street_key,
    street_name,
)

CANDIDATE_NAME_SCORE = 80
AUTO_MATCH_NAME_SCORE = 92
EXACT_NAME_SCORE = 100
SUGGEST_NAME_SCORE = 85
SUGGEST_MARGIN = 8
HINT_SLACK_M = 300
MAX_CANDIDATES = 5
CHAIN_MIN_CAFES = 3
# Names this similar (fuzz.ratio without spaces) belong to one chain group.
CHAIN_NAME_SCORE = 85

RULE_ADDRESS = "address_match"
RULE_NAME_IN_NEIGHBORHOOD = "name_in_neighborhood"
RULE_NO_HINT = "review_no_hint"
RULE_NO_CANDIDATES = "review_no_candidates"
RULE_BOROUGH_ONLY = "review_borough_only"
RULE_CHAIN = "review_chain"
RULE_AMBIGUOUS = "review_ambiguous"
RULE_HINT_CONFLICT = "review_hint_conflict"
RULE_ADDRESS_CONFLICT = "review_address_conflict"
RULE_ADDRESS_OTHER_BOROUGH = "review_address_other_borough"
RULE_BOROUGH_MISMATCH = "review_borough_mismatch"
RULE_OTHER_BRANCH = "review_other_branch"
RULE_GENERIC_NAME = "review_generic_name"
RULE_STREET = "street_match"
RULE_DESCRIPTIVE_NAME = "review_descriptive_name"
RULE_STREET_CONFLICT = "review_street_conflict"
RULE_FLAGGED_GENERIC = "review_flagged_generic"
RULE_OUTSIDE_AREA = "review_outside_area"

# One ordinary word that many unrelated cafes are called ("Corner Cafe", "The Bean",
# "Roast"): such a name only auto-matches at its address.
DESCRIPTIVE_WORDS: frozenset[str] = frozenset(
    {
        "bar", "bean", "beans", "bakery", "bistro", "brew", "brews", "corner", "cup",
        "daily", "east", "espresso", "garden", "grind", "grounds", "house", "kitchen",
        "local", "lounge", "market", "north", "park", "place", "roast", "roasters",
        "shop", "south", "spot", "station", "street", "tea", "village", "west",
    }
)  # fmt: skip
# Trailing words a branch may or may not carry ("PLOWSHARES COFFEE ROASTERS" and
# "PLOWSHARES COFFEE"): dropped from the matcher's comparison form, never from
# ``normalize_name``, and never enough on their own for an auto-match.
NAME_SUFFIXES: frozenset[str] = frozenset({"roasters", "roaster", "roastery", "roasting"})
# Words a branch name may add to the shared name without naming another place ("ANEW
# CAFE & GOODS" for "Anew Cafe"; "cafe" and "coffee" are already stop tokens). A strict
# subset whose extra tokens are all such words (or the hinted neighbourhood's name,
# "CAFE GRUMPY CHELSEA") is a soft subset: suggested at ``SOFT_SUBSET_SCORE``, never
# auto-matched.
GENERIC_SUFFIX_WORDS: frozenset[str] = frozenset(
    {"and", "goods", "bakery", "bakeshop", "bar", "espresso", "kitchen", "eatery"}
)
SOFT_SUBSET_SCORE = AUTO_MATCH_NAME_SCORE - 1.0
# Below this fuzzy score a suggestion needs a distinctive token of the mention as an
# exact token of the cafe name; names of ``SHORT_NAME_CHARS`` or fewer always do.
TOKEN_GATE_SCORE = 90
SHORT_NAME_CHARS = 4
# Tokens that say nothing about which cafe is meant.
_PLAIN_TOKENS: frozenset[str] = DESCRIPTIVE_WORDS | GENERIC_SUFFIX_WORDS
# Manhattan grid: street number = a + b * east_m + c * north_m from (40.74, -73.99),
# fitted on snapshot cafes with numbered-street addresses (within a street or so
# between 1st and 158th St).
_GRID_A, _GRID_B, _GRID_C = 21.04, 0.005784, 0.010946
_M_PER_DEG_LAT, _M_PER_DEG_LON = 111_195.0, 84_300.0
# A cross-street hint suggests the nearest same-name branch only when the next one is
# at least this many streets farther.
CROSS_STREET_MARGIN = 5


@dataclass(frozen=True)
class MentionMatch:
    """The match for one mention; ``reasons`` and ``candidates`` are strict JSON."""

    cafe_id: int | None
    score: float
    needs_review: bool
    reasons: dict[str, object] = field(hash=False)
    candidates: list[dict[str, object]] = field(hash=False)


class MentionIndex:
    """Cafes with precomputed normalised names, chain counts and boroughs."""

    def __init__(self, cafes: Iterable[ExistingCafe]) -> None:
        # A ``not_a_cafe`` row (task 71) is never a candidate, a branch or a chain member.
        self.cafes: tuple[ExistingCafe, ...] = tuple(
            sorted((c for c in cafes if c.match_exclude != NOT_A_CAFE), key=lambda c: c.id)
        )
        self.names: dict[int, str] = {c.id: normalize_name(c.name) for c in self.cafes}
        self.forms: dict[int, str] = {i: _match_form(n) for i, n in self.names.items()}
        self.streets: dict[int, str | None] = {c.id: street_name(c.address) for c in self.cafes}
        self.name_counts: Counter[str] = Counter(self.names.values())
        self.boroughs: dict[int, str | None] = {c.id: _borough_of(c) for c in self.cafes}
        self.groups: dict[str, int] = _chain_groups(self.names.values())
        self.members: dict[int, list[int]] = {}
        for c in self.cafes:
            self.members.setdefault(self.groups[self.names[c.id]], []).append(c.id)

    def chain_size(self, normalized: str) -> int:
        """Cafes in the fuzzy name group of ``normalized`` (its own count if unindexed)."""
        group = self.groups.get(normalized)
        return self.name_counts[normalized] if group is None else len(self.members[group])

    def branches_of(self, cafe_id: int) -> list[int]:
        """Other cafes in the same fuzzy name group as ``cafe_id``."""
        group = self.groups[self.names[cafe_id]]
        return [i for i in self.members[group] if i != cafe_id]


_TRAILING_DIGITS = re.compile(r"\d+$")
_NAME_HINT = re.compile(r"\(([^)]*)\)?")


def _match_form(normalized: str) -> str:
    """``normalized`` without trailing ``NAME_SUFFIXES`` (kept when nothing else is left)."""
    tokens = normalized.split()
    while len(tokens) > 1 and tokens[-1] in NAME_SUFFIXES:
        tokens.pop()
    return " ".join(tokens)


def _grid_street(cafe: ExistingCafe) -> float | None:
    """The Manhattan street number at the cafe's coordinates (approximate)."""
    if cafe.latitude is None or cafe.longitude is None:
        return None
    east = (cafe.longitude + 73.99) * _M_PER_DEG_LON
    north = (cafe.latitude - 40.74) * _M_PER_DEG_LAT
    return _GRID_A + _GRID_B * east + _GRID_C * north


def _name_hint(cafe_name: str) -> str | None:
    """The text inside the first parenthesis of a mention name ("Plowshare (125th)")."""
    found = _NAME_HINT.search(cafe_name)
    if found is None:
        return None
    return found.group(1).strip() or None


def _chain_key(normalized: str) -> str:
    """Space-free name without a trailing branch number ("frisson espresso 44"). A
    trailing decimal ("cafe 1.5") is part of the name, not a branch number."""
    compact = normalized.replace(" ", "")
    if "." in normalized.rsplit(" ", 1)[-1]:
        return compact
    return _TRAILING_DIGITS.sub("", compact) or compact


def _chain_groups(names: Iterable[str]) -> dict[str, int]:
    """Fuzzy name group id per normalised name: names whose ``_chain_key`` forms score at
    least ``CHAIN_NAME_SCORE`` (``fuzz.ratio``) are linked, transitively, so "KUNG FU TEA"
    and "KUNGFU TEA", "MOGE TEE"/"MOGE TEA"/"MOGEE TEA", or "FRISSON ESPRESSO" and
    "FRISSON ESPRESSO 44" are one group. Names whose decimals differ are never linked
    ("1.5 GRAM" / "15 GRAM").
    """
    ordered = sorted(set(names))
    keys = [_chain_key(n) for n in ordered]
    decimals = [[t for t in n.split() if "." in t] for n in ordered]
    parent = list(range(len(ordered)))

    def find(i: int) -> int:
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i, query in enumerate(keys):
        for _match, _score, j in process.extract(
            query, keys, scorer=fuzz.ratio, score_cutoff=CHAIN_NAME_SCORE, limit=None
        ):
            if decimals[i] != decimals[j]:
                continue
            ri, rj = find(i), find(j)
            if ri != rj:
                parent[max(ri, rj)] = min(ri, rj)
    return {name: find(i) for i, name in enumerate(ordered)}


def _borough_of(cafe: ExistingCafe) -> str | None:
    if cafe.borough:
        return cafe.borough
    if cafe.latitude is None or cafe.longitude is None:
        return None
    return nearest_borough(cafe.latitude, cafe.longitude)


def build_index(cafes: Iterable[ExistingCafe]) -> MentionIndex:
    """Index ``cafes`` for ``match_mention``."""
    return MentionIndex(cafes)


@dataclass(frozen=True)
class _Candidate:
    cafe: ExistingCafe
    name_score: float
    sort_score: float
    distance_m: float | None
    # min(token_set_ratio, token_sort_ratio) on the plain normalised names, without
    # dropping NAME_SUFFIXES: what an auto-match by name needs.
    raw_score: float = 0.0
    # One name's tokens are a strict subset of the other's: a distinctive token is
    # missing ("Prince Tea House" / "PRINCE COFFEE HOUSE").
    subset: bool = False
    # Streets between the cafe and a numbered cross-street hint (Manhattan only).
    street_gap: float | None = None
    # token_set_ratio without the subset cap: a subset name nearby still makes a
    # name-only match ambiguous ("Sunflower Espresso Bar" next to a "Sunflower").
    set_score: float = 0.0
    # The cafe's own street is the hinted bare street.
    on_street: bool = False
    # Inside the hinted area (or at the hinted address): only such a cafe is suggested.
    inside: bool = True
    # A subset whose extra tokens are only generic suffixes or the hinted neighbourhood:
    # may be suggested (scored ``SOFT_SUBSET_SCORE``), never auto-matched.
    soft: bool = False

    def as_json(self) -> dict[str, object]:
        return {
            "cafe_id": self.cafe.id,
            "name": self.cafe.name,
            "name_score": round(self.name_score, 2),
            "distance_m": None if self.distance_m is None else round(self.distance_m, 1),
        }


def _area_json(area: Neighborhood | Borough | None) -> dict[str, object] | None:
    if isinstance(area, Neighborhood):
        return {"kind": "neighborhood", "name": area.name, "borough": area.borough}
    if isinstance(area, Borough):
        return {"kind": "borough", "name": area.name}
    return None


def _in_any(
    cafe: ExistingCafe, areas: Sequence[Neighborhood | Borough], index: MentionIndex
) -> tuple[bool, float | None]:
    """Whether ``cafe`` is in any of ``areas``, and its nearest matching centroid distance."""
    inside = False
    distances: list[float] = []
    for area in areas:
        hit, d = _in_area(cafe, area, index)
        if hit:
            inside = True
            if d is not None:
                distances.append(d)
    return inside, min(distances) if distances else None


def _in_area(
    cafe: ExistingCafe, area: Neighborhood | Borough | None, index: MentionIndex
) -> tuple[bool, float | None]:
    """Whether ``cafe`` passes the hint filter, and its distance to the centroid."""
    if isinstance(area, Neighborhood):
        if cafe.latitude is None or cafe.longitude is None:
            return False, None
        d = haversine_m(area.lat, area.lon, cafe.latitude, cafe.longitude)
        return d <= area.radius_m + HINT_SLACK_M, d
    if isinstance(area, Borough):
        return index.boroughs[cafe.id] == area.name, None
    return True, None


def _rank(c: _Candidate) -> tuple[float, float, float, float, int]:
    gap = float("inf") if c.street_gap is None else c.street_gap
    distance = float("inf") if c.distance_m is None else c.distance_m
    return (-c.name_score, 0.0 if c.on_street else 1.0, gap, distance, c.cafe.id)


def _street_contradicts(street: str | None, cafe_street: str | None) -> bool:
    """A bare street hint names another street of the same kind as the cafe's: two
    numbered streets, or two avenues or other named streets. A numbered street and an
    avenue may be cross streets ("125th St" for a cafe on Amsterdam Ave, "8th Ave" for
    one on W 47th St), so that is no contradiction."""
    if street is None or cafe_street is None or street == cafe_street:
        return False
    return (numbered_street(street) is None) == (numbered_street(cafe_street) is None)


def _scores(
    name: str, cafe_name: str, area_tokens: frozenset[str] = frozenset()
) -> tuple[float, float, bool, bool]:
    """``(name score, token_sort_ratio, subset, soft)`` of two comparison forms.

    The name score is ``token_set_ratio``, except that a strict token subset scores at
    most ``token_sort_ratio`` and below ``AUTO_MATCH_NAME_SCORE``. A soft subset (the
    cafe name adds only ``GENERIC_SUFFIX_WORDS`` or ``area_tokens`` to a mention name
    with a distinctive token) scores ``SOFT_SUBSET_SCORE`` for both. A mention that adds
    words to the cafe name ("City Coffee Bar" / "City Cafe") is never soft.
    """
    score = float(fuzz.token_set_ratio(name, cafe_name))
    sort_score = float(fuzz.token_sort_ratio(name, cafe_name))
    a, b = set(name.split()), set(cafe_name.split())
    subset = a != b and (a < b or b < a)
    soft = False
    if subset:
        soft = a < b and bool(a - _PLAIN_TOKENS) and b - a <= GENERIC_SUFFIX_WORDS | area_tokens
        if soft:
            score = sort_score = SOFT_SUBSET_SCORE
        else:
            score = min(score, sort_score, AUTO_MATCH_NAME_SCORE - 1.0)
    return score, sort_score, subset, soft


def _distinctive(form: str) -> frozenset[str]:
    """Tokens of a comparison form that are not ``_PLAIN_TOKENS``."""
    return frozenset(form.split()) - _PLAIN_TOKENS


def _token_hits(form: str, cafe_form: str) -> frozenset[str]:
    """Tokens of ``form`` that are exact tokens of ``cafe_form``, also when one side
    joins what the other spells apart ("bcup" / "b cup", "sou sou" / "sousou") or the
    mention adds a possessive or plural "s" ("joes" / "joe")."""
    ours, theirs = form.split(), cafe_form.split()
    hits = {t for t in ours if t in theirs or (t.endswith("s") and t[:-1] in theirs)}
    for x, y, into in ((ours, theirs, False), (theirs, ours, True)):
        whole = set(x)
        for n in (2, 3):
            for i in range(len(y) - n + 1):
                if "".join(y[i : i + n]) in whole:
                    if into:
                        hits.update(y[i : i + n])
                    else:
                        hits.add("".join(y[i : i + n]))
    return frozenset(hits)


def _token_gate(form: str, cafe_form: str, score: float) -> bool:
    """Rule (b): below ``TOKEN_GATE_SCORE`` a distinctive token of the mention must be an
    exact token of the cafe name; a mention name of ``SHORT_NAME_CHARS`` or fewer needs
    an exact token match ("The Bean" / "THE BEAN", not "Moka" / "MOA COFFEE")."""
    hits = _token_hits(form, cafe_form)
    if len(form.replace(" ", "")) <= SHORT_NAME_CHARS and not hits:
        return False
    return score >= TOKEN_GATE_SCORE or bool(_distinctive(form) & hits)


def _plural_only(form: str, cafe_form: str) -> bool:
    """The names differ only in a plural "s" ("cloisters" / "cloister")."""
    a, b = form.split(), cafe_form.split()
    if a == b or len(a) != len(b):
        return False
    return [t.removesuffix("s") for t in a] == [t.removesuffix("s") for t in b]


_HOUSE_SUFFIX = re.compile(r"^(\d+(?:-\d+)?)[a-z] ")


def _same_address(hint_key: str, cafe_key: str | None) -> bool:
    """Equal street keys; a hint without the cafe's house-number letter also counts
    ("1039 Fulton St" is "1039A Fulton Street")."""
    if cafe_key is None:
        return False
    return cafe_key == hint_key or _HOUSE_SUFFIX.sub(r"\1 ", cafe_key) == hint_key


def _other_branch(
    index: MentionIndex, cafe_id: int, branches: Sequence[_Candidate], area: Neighborhood
) -> bool:
    """Another branch (a strong name match, or the same fuzzy name group) may be the one
    meant: it is in the neighbourhood's borough, or its borough is unknown, or the
    neighbourhood's name exists in several boroughs (Chinatown, Little Italy).
    """
    others = {b.cafe.id for b in branches} | set(index.branches_of(cafe_id))
    others.discard(cafe_id)
    if area.name in MULTI_BOROUGH_NAMES:
        return bool(others)
    return any(index.boroughs[i] in (None, area.borough) for i in others)


def _address_differs(hint_key: str | None, cafe: ExistingCafe) -> bool:
    """Both the hint and the cafe have a street key, and they differ."""
    cafe_key = street_key(cafe.address)
    return hint_key is not None and cafe_key is not None and not _same_address(hint_key, cafe_key)


def _hints(mention: ValidMention) -> tuple[str | None, str | None, str | None]:
    """``(location hint, street hint, name hint)`` for ``mention``.

    A parenthesis in the name ("Panther Coffee (Greenwich Village)", "Plowshare
    (125th)") is the location hint when it names an area and the mention has none, else
    a street hint. The street hint is the bare street of ``address_hint`` (no house
    number), else of the location hint, else of the parenthesis.
    """
    location = mention.location_hint
    name_hint = _name_hint(mention.cafe_name)
    paren_street: str | None = None
    if name_hint is not None:
        if location is None and resolve_hint(name_hint) is not None:
            location = name_hint
        else:
            paren_street = street_name(name_hint)
    street: str | None = None
    if street_key(mention.address_hint) is None:
        street = street_name(mention.address_hint)
    if street is None:
        street = street_name(mention.location_hint)
    if street is None:
        street = paren_street
    return location, street, name_hint


def match_mention(
    mention: ValidMention, index: MentionIndex | GridIndex[ExistingCafe]
) -> MentionMatch:
    """Match ``mention`` against the indexed cafes; see the module docstring."""
    if isinstance(index, GridIndex):
        index = build_index(index.cafes)
    location, street, name_hint = _hints(mention)
    area = resolve_hint(location)
    if area is None and mention.borough is not None:
        area = resolve_hint(mention.borough)
    areas = resolve_all(location)
    stated = resolve_hint(mention.borough) if mention.borough is not None else None
    if stated is not None and stated not in areas:
        areas.append(stated)
    if area is not None and area not in areas:
        areas.insert(0, area)
    conflict = len({area_borough(a) for a in areas}) > 1
    # A conflicting hint widens the search to every area it names, for the reviewer.
    search: list[Neighborhood | Borough] = areas if conflict else [area] if area else []
    name = normalize_name(mention.cafe_name)
    form = _match_form(name)
    cross = numbered_street(street)
    # street_key has no borough: "774 Broadway" exists in Manhattan and Brooklyn, so a
    # hit only counts when the cafe's borough is one the hint names.
    hint_boroughs = {area_borough(a) for a in areas}
    # A branch suffix naming the hinted neighbourhood is generic ("CAFE GRUMPY CHELSEA").
    area_tokens = (
        frozenset(normalize_name(area.name).split())
        if isinstance(area, Neighborhood)
        else frozenset()
    )

    hint_key = street_key(mention.address_hint)
    candidates: list[_Candidate] = []
    address_hits: list[_Candidate] = []
    street_hits: list[_Candidate] = []
    extra: list[_Candidate] = []  # same-name branches outside the hint, for the reviewer
    branches: list[_Candidate] = []  # strong name matches anywhere, for the branch rule
    nearby: list[_Candidate] = []  # every name match in the borough, outside the area
    for cafe in index.cafes:
        cafe_name = index.names[cafe.id]
        set_score = float(fuzz.token_set_ratio(form, index.forms[cafe.id]))
        if set_score < CANDIDATE_NAME_SCORE:
            continue
        score, sort_score, subset, soft = _scores(form, index.forms[cafe.id], area_tokens)
        if search:
            inside, distance = _in_any(cafe, search, index)
        else:
            inside, distance = True, None
        raw_set = float(fuzz.token_set_ratio(name, cafe_name))
        raw_sort = float(fuzz.token_sort_ratio(name, cafe_name))
        if numbers_differ(name, cafe_name):
            # "Twelve Chairs" is not "Two Chairs": listed, never strong or suggested.
            cap = SUGGEST_NAME_SCORE - 1.0
            score, sort_score, set_score = (
                min(score, cap),
                min(sort_score, cap),
                min(set_score, cap),
            )
            raw_set, raw_sort = min(raw_set, cap), min(raw_sort, cap)
        on_street = street is not None and index.streets[cafe.id] == street
        gap: float | None = None
        if cross is not None and index.boroughs[cafe.id] == MANHATTAN:
            grid = _grid_street(cafe)
            gap = None if grid is None else abs(grid - cross)
        candidate = _Candidate(
            cafe,
            score,
            sort_score,
            distance,
            min(raw_set, raw_sort),
            subset,
            gap,
            set_score,
            on_street,
            inside,
            soft,
        )
        if min(score, sort_score) >= AUTO_MATCH_NAME_SCORE:
            branches.append(candidate)
        exact = raw_set >= EXACT_NAME_SCORE and raw_sort >= AUTO_MATCH_NAME_SCORE
        # A street hit must be inside the hinted area: Bedford Ave runs for miles.
        if exact and on_street and inside and index.boroughs[cafe.id] in hint_boroughs:
            street_hits.append(candidate)
        # Address hits are looked for among every name match, not only inside the hint.
        if exact and hint_key is not None and _same_address(hint_key, street_key(cafe.address)):
            address_hits.append(candidate)
            if not inside:
                candidates.append(replace(candidate, inside=True))
                continue
        if (
            not inside
            and isinstance(area, Neighborhood)
            and index.boroughs[cafe.id] == area.borough
        ):
            distance = _in_area(cafe, area, index)[1]
            nearby.append(replace(candidate, distance_m=distance, inside=False))
        if inside:
            candidates.append(candidate)
        elif (
            street is not None
            and min(score, sort_score) >= AUTO_MATCH_NAME_SCORE
            and (not hint_boroughs or index.boroughs[cafe.id] in hint_boroughs)
        ):
            extra.append(replace(candidate, inside=False))
    candidates.sort(key=_rank)

    best = candidates[0] if candidates else None
    chain = index.chain_size(name) >= CHAIN_MIN_CAFES or (
        best is not None and index.chain_size(index.names[best.cafe.id]) >= CHAIN_MIN_CAFES
    )
    strong = [c for c in candidates if c.set_score >= AUTO_MATCH_NAME_SCORE]
    local_hits = [c for c in address_hits if index.boroughs[c.cafe.id] in hint_boroughs]

    generic = is_generic_name(mention.cafe_name)
    descriptive = len(name.split()) == 1 and name in DESCRIPTIVE_WORDS
    exact_local_hits = [c for c in local_hits if index.names[c.cafe.id] == name]
    # Another strong same-name cafe inside a neighbourhood but off the hinted street
    # could be the one meant (the street may be a cross street): no street_match then.
    # A borough-wide hint has only the street to go on.
    off_street = [
        c for c in strong if not c.on_street and not c.subset and isinstance(area, Neighborhood)
    ]
    chosen: _Candidate | None = None
    # Rule (d): a review_other_branch cafe is still suggested when it is the only branch
    # inside the neighbourhood.
    lone_branch = False
    if area is None:
        rule = RULE_NO_HINT
    elif generic or descriptive:
        # "Coffee" names no cafe and "Roast" too many; only the same bare name at the
        # given address counts.
        if len(exact_local_hits) == 1:
            rule, chosen = RULE_ADDRESS, exact_local_hits[0]
        else:
            rule = RULE_GENERIC_NAME if generic else RULE_DESCRIPTIVE_NAME
    elif len(local_hits) == 1:
        rule, chosen = RULE_ADDRESS, local_hits[0]
    elif address_hits and not local_hits:
        rule = RULE_ADDRESS_OTHER_BOROUGH
    elif conflict:
        rule = RULE_HINT_CONFLICT
    elif len(street_hits) == 1 and not chain and hint_key is None and not off_street:
        rule, chosen = RULE_STREET, street_hits[0]
    elif not candidates:
        rule = RULE_NO_CANDIDATES
    elif isinstance(area, Borough):
        rule = RULE_BOROUGH_ONLY
    elif chain:
        rule = RULE_CHAIN
    elif (
        len(strong) != 1
        or strong[0].subset
        or min(strong[0].name_score, strong[0].raw_score) < AUTO_MATCH_NAME_SCORE
    ):
        rule = RULE_AMBIGUOUS
    elif _address_differs(hint_key, strong[0].cafe):
        rule = RULE_ADDRESS_CONFLICT
    elif _street_contradicts(street, index.streets[strong[0].cafe.id]):
        rule = RULE_STREET_CONFLICT
    elif index.boroughs[strong[0].cafe.id] not in (None, area_borough(area)):
        rule = RULE_BOROUGH_MISMATCH
    elif _other_branch(index, strong[0].cafe.id, branches, area):
        rule = RULE_OTHER_BRANCH
        lone_branch = _lone_branch(index, strong[0].cafe.id, branches, area)
    else:
        rule, chosen = RULE_NAME_IN_NEIGHBORHOOD, strong[0]

    needs_review = chosen is None
    if chosen is not None and chosen.cafe.match_exclude == GENERIC_NAME:
        # A generic-name row (task 71) is only ever a suggestion, whatever matched it.
        needs_review, rule = True, RULE_FLAGGED_GENERIC
    if (
        rule == RULE_NO_CANDIDATES
        and street is None  # outside-area branches on a street hint are never suggested
        and not (mention.address_hint or "").strip()  # a match is ``address_match``
        and not chain
        and len(nearby) == 1
        and _near_exact(nearby[0])
        and index.chain_size(index.names[nearby[0].cafe.id]) < CHAIN_MIN_CAFES
        and set(without_area_names(form)) - _PLAIN_TOKENS
    ):
        # Suggestion only: ``needs_review`` stays true.
        rule, chosen = RULE_OUTSIDE_AREA, nearby[0]
        candidates = [chosen]
        extra = [c for c in extra if c.cafe.id != chosen.cafe.id]
    if extra:
        # Every same-name branch is listed when a street hint may point outside the area.
        candidates = sorted([*candidates, *extra], key=_rank)
        best = candidates[0]
    if (
        chosen is None
        and best is not None
        and not generic
        and (rule != RULE_OTHER_BRANCH or lone_branch)
    ):

        def local(c: _Candidate) -> bool:
            return (
                c.inside
                and not _address_differs(hint_key, c.cafe)
                and (not hint_boroughs or index.boroughs[c.cafe.id] in hint_boroughs)
            )

        street_pick = _street_pick(
            index, form, name, street or street_name(mention.address_hint), candidates, local
        )
        if street_pick is not None:
            chosen = street_pick
        elif (
            min(best.name_score, best.sort_score) >= SUGGEST_NAME_SCORE
            and (not best.subset or (best.soft and not chain))
            and local(best)
            and _clear(best, candidates[1:])
            and _token_gate(form, index.forms[best.cafe.id], best.name_score)
            and not (
                isinstance(area, Borough)
                and street is None
                and hint_key is None
                and _plural_only(form, index.forms[best.cafe.id])
            )
        ):
            chosen = best
    top = chosen if chosen is not None else best
    reasons: dict[str, object] = {
        "name_score": 0.0 if top is None else round(top.name_score, 2),
        "hint": {
            "location_hint": mention.location_hint,
            "borough": mention.borough,
            "address_hint": mention.address_hint,
        },
        "resolved_area": _area_json(area),
        "areas": [_area_json(a) for a in areas],
        "distance_m": None if top is None or top.distance_m is None else round(top.distance_m, 1),
        "chain": chain,
        "rule": rule,
    }
    if name_hint is not None:
        reasons["name_hint"] = name_hint
    if street is not None:
        reasons["street"] = street
        reasons["street_gap"] = (
            None if top is None or top.street_gap is None else round(top.street_gap, 1)
        )
    return MentionMatch(
        cafe_id=None if chosen is None else chosen.cafe.id,
        score=0.0 if top is None else round(top.name_score, 2),
        needs_review=needs_review,
        reasons=reasons,
        candidates=[c.as_json() for c in candidates[:MAX_CANDIDATES]],
    )


def _near_exact(c: _Candidate) -> bool:
    """Every name score reaches ``AUTO_MATCH_NAME_SCORE`` and neither name is a subset."""
    return not c.subset and min(c.name_score, c.sort_score, c.raw_score) >= AUTO_MATCH_NAME_SCORE


def _street_pick(
    index: MentionIndex,
    form: str,
    name: str,
    street: str | None,
    candidates: Sequence[_Candidate],
    local: Callable[[_Candidate], bool],
) -> _Candidate | None:
    """Rule (a): with a street (or address) hint and no inside candidate of the exact
    name, the one local candidate on that street whose name holds every distinctive
    token of the mention ("Mud" / "MUD SPOT" on E 9th St) beats higher fuzzy scores."""
    wanted = _distinctive(form)
    if street is None or not wanted:
        return None
    if any(c.inside and index.forms[c.cafe.id] == form for c in candidates):
        return None
    picks = [
        c
        for c in candidates
        if index.streets[c.cafe.id] == street
        and local(c)
        and not numbers_differ(name, index.names[c.cafe.id])
        and wanted <= _token_hits(form, index.forms[c.cafe.id])
    ]
    return picks[0] if len(picks) == 1 else None


def _lone_branch(
    index: MentionIndex, cafe_id: int, branches: Sequence[_Candidate], area: Neighborhood
) -> bool:
    """No other branch of ``cafe_id`` is (or may be, with no coordinates) inside ``area``,
    and ``area`` names one place (not Chinatown or Little Italy)."""
    if area.name in MULTI_BOROUGH_NAMES:
        return False
    others = {b.cafe.id for b in branches} | set(index.branches_of(cafe_id))
    others.discard(cafe_id)
    by_id = {c.id: c for c in index.cafes if c.id in others}
    for other in by_id.values():
        inside, _d = _in_area(other, area, index)
        if inside or other.latitude is None or other.longitude is None:
            return False
    return True


def _clear(best: _Candidate, others: Sequence[_Candidate]) -> bool:
    """``best`` beats every other candidate: by ``SUGGEST_MARGIN`` name points, or, for a
    cross-street hint, by being ``CROSS_STREET_MARGIN`` streets nearer (a close name
    with no grid position, outside Manhattan, is never beaten that way)."""
    for other in others:
        if best.name_score - other.name_score >= SUGGEST_MARGIN:
            continue
        if best.on_street and not other.on_street and other.name_score <= best.name_score:
            continue
        if (
            best.street_gap is not None
            and other.name_score <= best.name_score
            and other.street_gap is not None
            and other.street_gap - best.street_gap >= CROSS_STREET_MARGIN
        ):
            continue
        return False
    return True
