"""Label files for measuring the matchers: types, checker and the two samplers (task 116).

A label file is one JSON object, ``{"description", "created", "seed", "pairs"}``. Each
pair asks one question, "is this mention (or this place) that cafe?", and carries the
answer a person gave: ``label`` (null, ``same``, ``different`` or ``unsure``),
``label_evidence`` (how they know) and ``labeller``. ``MentionPair`` and ``PlacePair``
list the fields. Everything here is a pure function over parsed JSON: no file, network
or database access (``pipeline.matching.evaluate`` is the command around it).

Sampling is deterministic and uses no random generator: every choice is an order by
``sha256(seed, key)``, so the same inputs and seed give the same pairs, and ``split``
(``sha256(seed, pair_id)``, about half ``holdout``) does not change for a pair when
other pairs are added.
"""

from __future__ import annotations

import hashlib
from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any, Literal, TypedDict

from pipeline.extract.load import (
    LEGACY_LINK_REASON,
    NEGATION_REASON,
    PROTECTED_RULES,
    WEAK_VENUE_LINE_REASON,
)
from pipeline.matching.normalize import normalize_name

LABEL_SAME = "same"
LABEL_DIFFERENT = "different"
LABEL_UNSURE = "unsure"
LABELS: tuple[str, ...] = (LABEL_SAME, LABEL_DIFFERENT, LABEL_UNSURE)
# The labels that decide a pair; only these need evidence and count for ``--min-pairs``.
DECIDED_LABELS: frozenset[str] = frozenset({LABEL_SAME, LABEL_DIFFERENT})
SPLIT_TUNE = "tune"
SPLIT_HOLDOUT = "holdout"
SPLITS: tuple[str, ...] = (SPLIT_TUNE, SPLIT_HOLDOUT)
MIN_EVIDENCE_CHARS = 20

STRATUM_AUTO = "auto"
STRATUM_SUGGESTED = "review_suggested"
STRATUM_CANDIDATE = "review_candidate"
MENTION_STRATA: tuple[str, ...] = (STRATUM_AUTO, STRATUM_SUGGESTED, STRATUM_CANDIDATE)
MENTION_QUOTA: dict[str, int] = {STRATUM_AUTO: 110, STRATUM_SUGGESTED: 60, STRATUM_CANDIDATE: 40}
KIND_REVIEW = "review"
KIND_ACCEPTED = "accepted"
PLACE_KINDS: tuple[str, ...] = (KIND_REVIEW, KIND_ACCEPTED)
PLACE_QUOTA: dict[str, int] = {KIND_REVIEW: 100, KIND_ACCEPTED: 30}
PLACE_MIN_ONE_TOKEN: dict[str, int] = {KIND_REVIEW: 30, KIND_ACCEPTED: 30}
DEFAULT_SEED = 0
# Stored ``match_reasons`` keys that keep a mention in review whatever the matcher says.
FORCING_REASONS: tuple[str, ...] = (NEGATION_REASON, WEAK_VENUE_LINE_REASON)

MENTION_CAFE_KEYS: tuple[str, ...] = ("id", "name", "address", "borough")
MENTION_STORED_KEYS: tuple[str, ...] = ("rule", "needs_review", "cafe_id")
PLACE_KEYS: tuple[str, ...] = (
    "name",
    "address",
    "phone",
    "website",
    "latitude",
    "longitude",
    "category",
    "operating_status",
)
PLACE_CAFE_KEYS: tuple[str, ...] = (
    "id",
    "name",
    "address",
    "phone",
    "website",
    "latitude",
    "longitude",
    "borough",
)
PLACE_STORED_KEYS: tuple[str, ...] = ("kind", "rule", "review_id")


class MentionCafe(TypedDict):
    """The cafe of a mention pair, copied from the cafes export."""

    id: int
    name: str
    address: str | None
    borough: str | None


class MentionStored(TypedDict):
    """What ``cafe_mentions`` held for the mention when the pair was sampled."""

    rule: str | None
    needs_review: bool
    cafe_id: int | None


class MentionPair(TypedDict):
    """One mention against one cafe. ``pair_id`` is ``m<mention id>-c<cafe id>``."""

    pair_id: str
    mention_id: int
    document_id: int | None
    document_url: str | None
    raw_name: str
    location_hint: str | None
    borough: str | None
    address_hint: str | None
    evidence: str | None
    forced_review: bool
    cafe: MentionCafe
    stored: MentionStored
    stratum: str
    split: str
    label: str | None
    label_evidence: str | None
    labeller: str | None


class PlaceStored(TypedDict):
    """Where a place pair came from: a review row or an accepted merge."""

    kind: str
    rule: str | None
    review_id: int | None


class PlacePair(TypedDict):
    """One source place against one cafe. ``pair_id`` is ``<source>:<source_id>-c<cafe id>``.

    ``place`` has ``PLACE_KEYS`` and ``cafe`` has ``PLACE_CAFE_KEYS``.
    """

    pair_id: str
    source: str
    source_id: str
    place: dict[str, Any]
    cafe: dict[str, Any]
    stored: PlaceStored
    one_token: bool
    split: str
    label: str | None
    label_evidence: str | None
    labeller: str | None


class LabelFile(TypedDict):
    """A label file: mention pairs or place pairs, never both."""

    description: str
    created: str | None
    seed: int
    pairs: list[dict[str, Any]]


MENTION_PAIR_KEYS: tuple[str, ...] = tuple(MentionPair.__annotations__)
PLACE_PAIR_KEYS: tuple[str, ...] = tuple(PlacePair.__annotations__)
# Keys only a place pair has: how ``pair_kind`` tells the two apart.
_PLACE_ONLY_KEYS: frozenset[str] = frozenset({"source", "source_id", "place", "one_token"})

PairKind = Literal["mention", "place"]


class EvalInputError(Exception):
    """An export or label file is not in the documented shape."""


@dataclass(frozen=True)
class Sample:
    """The pairs a sampler chose and, per stratum or kind, how many its quota lacks."""

    pairs: list[dict[str, Any]]
    shortfall: dict[str, int]
    # sample-places only: how many one-token pairs each kind lacks of its minimum.
    one_token_shortfall: dict[str, int]
    # Rows left out because their cafe is not in the cafes export.
    unknown_cafe: int = 0


def one_token(place_name: str, cafe_name: str) -> bool:
    """Whether either name is exactly one token after ``normalize_name``."""
    return (
        len(normalize_name(place_name).split()) == 1 or len(normalize_name(cafe_name).split()) == 1
    )


def _digest(seed: int, *parts: str) -> str:
    return hashlib.sha256("\x1f".join((str(seed), *parts)).encode("utf-8")).hexdigest()


def split_for(pair_id: str, seed: int) -> str:
    """``holdout`` or ``tune`` from a hash of the pair id and the seed (about half each)."""
    return SPLIT_HOLDOUT if int(_digest(seed, "split", pair_id)[:8], 16) % 2 == 0 else SPLIT_TUNE


def pair_kind(pair: Mapping[str, Any]) -> PairKind:
    """``place`` when the pair has a key only place pairs have, else ``mention``."""
    return "place" if _PLACE_ONLY_KEYS & pair.keys() else "mention"


def _pick(
    pool: Sequence[dict[str, Any]],
    count: int,
    seed: int,
    taken: Counter[str],
) -> list[dict[str, Any]]:
    """Up to ``count`` pairs of ``pool``, round-robin across stored rules.

    Each turn takes the next pair of the rule with the fewest pairs taken so far
    (``taken``, updated here, so a second call keeps the balance), so every rule gets
    one pair before any gets a second. Order inside a rule and between tied rules is
    by seeded hash.
    """
    groups: dict[str, list[dict[str, Any]]] = {}
    for pair in pool:
        groups.setdefault(str(pair["stored"]["rule"]), []).append(pair)
    for group in groups.values():
        group.sort(key=lambda p: _digest(seed, "pair", p["pair_id"]), reverse=True)
    chosen: list[dict[str, Any]] = []
    while len(chosen) < count and groups:
        rule = min(groups, key=lambda r: (taken[r], _digest(seed, "rule", r)))
        chosen.append(groups[rule].pop())
        taken[rule] += 1
        if not groups[rule]:
            del groups[rule]
    return chosen


def _rows(data: object, what: str) -> list[Mapping[str, Any]]:
    if not isinstance(data, list) or not all(isinstance(r, Mapping) for r in data):
        raise EvalInputError(f"{what}: expected a JSON array of objects")
    return list(data)


def _is_int(value: object) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)


def _first_candidate(candidates: object) -> int | None:
    """The first ``match_candidates`` entry with a cafe that is not a ``legacy_link``."""
    for entry in candidates if isinstance(candidates, list) else []:
        if not isinstance(entry, Mapping) or entry.get("reason") == LEGACY_LINK_REASON:
            continue
        cafe_id = entry.get("cafe_id")
        if _is_int(cafe_id):
            assert isinstance(cafe_id, int)
            return cafe_id
    return None


def _opt_str(row: Mapping[str, Any], key: str) -> str | None:
    value = row.get(key)
    return value if isinstance(value, str) else None


def sample_mentions(
    mentions: object,
    cafes: object,
    *,
    seed: int = DEFAULT_SEED,
    quota: Mapping[str, int] = MENTION_QUOTA,
) -> Sample:
    """Mention pairs from the mentions export, at most ``quota`` per stratum.

    - ``auto``: not ``needs_review``, ``cafe_id`` set;
    - ``review_suggested``: ``needs_review`` with a ``cafe_id``;
    - ``review_candidate``: no ``cafe_id``, paired with its first ``match_candidates``
      entry that has a cafe and is not a ``legacy_link``.

    A row whose stored rule is in ``PROTECTED_RULES`` is never sampled. Of several rows
    with the same lower-cased ``raw_name``, ``location_hint`` and cafe, the one with
    the lowest id is kept.
    """
    cafe_by_id: dict[int, Mapping[str, Any]] = {}
    for cafe in _rows(cafes, "cafes"):
        if not _is_int(cafe.get("id")) or not isinstance(cafe.get("name"), str):
            raise EvalInputError("cafes: a cafe without an integer id or a name")
        cafe_by_id[cafe["id"]] = cafe
    rows = _rows(mentions, "mentions")
    for row in rows:
        if not _is_int(row.get("id")) or not isinstance(row.get("raw_name"), str):
            raise EvalInputError("mentions: a row without an integer id or a raw_name")
        if not isinstance(row.get("match_reasons"), Mapping):
            raise EvalInputError("mentions: a row without match_reasons")
        if not isinstance(row.get("needs_review"), bool):
            raise EvalInputError("mentions: a row without needs_review")
        if row.get("cafe_id") is not None and not _is_int(row["cafe_id"]):
            raise EvalInputError("mentions: cafe_id is not an integer")

    pools: dict[str, list[dict[str, Any]]] = {s: [] for s in MENTION_STRATA}
    seen: set[tuple[str, str | None, int]] = set()
    unknown_cafe = 0
    for row in sorted(rows, key=lambda r: int(r["id"])):
        reasons: Mapping[str, Any] = row["match_reasons"]
        rule = reasons.get("rule")
        if rule in PROTECTED_RULES:
            continue
        stored_cafe: int | None = row.get("cafe_id")
        if stored_cafe is not None:
            cafe_id: int | None = stored_cafe
            stratum = STRATUM_SUGGESTED if row["needs_review"] else STRATUM_AUTO
        else:
            cafe_id = _first_candidate(row.get("match_candidates"))
            stratum = STRATUM_CANDIDATE
        if cafe_id is None:
            continue
        found = cafe_by_id.get(cafe_id)
        if found is None:
            unknown_cafe += 1
            continue
        cafe = found
        location_hint = _opt_str(row, "location_hint")
        key = (row["raw_name"].lower(), location_hint, cafe_id)
        if key in seen:
            continue
        seen.add(key)
        hint = reasons.get("hint")
        hint = hint if isinstance(hint, Mapping) else {}
        pair_id = f"m{row['id']}-c{cafe_id}"
        pair: MentionPair = {
            "pair_id": pair_id,
            "mention_id": row["id"],
            "document_id": row.get("document_id"),
            "document_url": row.get("document_url"),
            "raw_name": row["raw_name"],
            "location_hint": location_hint,
            "borough": _opt_str(hint, "borough"),
            "address_hint": _opt_str(hint, "address_hint"),
            "evidence": row.get("evidence"),
            "forced_review": any(k in reasons for k in FORCING_REASONS),
            "cafe": {
                "id": cafe_id,
                "name": cafe["name"],
                "address": cafe.get("address"),
                "borough": cafe.get("borough"),
            },
            "stored": {
                "rule": rule if isinstance(rule, str) else None,
                "needs_review": row["needs_review"],
                "cafe_id": stored_cafe,
            },
            "stratum": stratum,
            "split": split_for(pair_id, seed),
            "label": None,
            "label_evidence": None,
            "labeller": None,
        }
        pools[stratum].append(dict(pair))

    pairs: list[dict[str, Any]] = []
    shortfall: dict[str, int] = {}
    for stratum in MENTION_STRATA:
        chosen = _pick(pools[stratum], quota[stratum], seed, Counter())
        if len(chosen) < quota[stratum]:
            shortfall[stratum] = quota[stratum] - len(chosen)
        pairs += sorted(chosen, key=lambda p: int(p["mention_id"]))
    return Sample(pairs, shortfall, {}, unknown_cafe)


def _place_pair(
    row: Mapping[str, Any], kind: str, cafe_id: object, rule: object, review_id: object, seed: int
) -> dict[str, Any] | None:
    """The pair for one export row, or None when it names no cafe."""
    cafe, place = row.get("cafe"), row.get("place")
    source, source_id = row.get("source"), row.get("source_id")
    if cafe_id is None or cafe is None:
        return None
    if not isinstance(source, str) or not isinstance(source_id, str):
        raise EvalInputError(f"{kind}: a row without source or source_id")
    if not isinstance(place, Mapping) or not isinstance(place.get("name"), str):
        raise EvalInputError(f"{kind}: {source}:{source_id} has no place name")
    if not isinstance(cafe, Mapping) or not isinstance(cafe.get("name"), str):
        raise EvalInputError(f"{kind}: {source}:{source_id} has no cafe name")
    if not _is_int(cafe.get("id")) or cafe["id"] != cafe_id:
        raise EvalInputError(f"{kind}: {source}:{source_id} cafe.id is not the row's cafe id")
    pair_id = f"{source}:{source_id}-c{cafe_id}"
    pair: PlacePair = {
        "pair_id": pair_id,
        "source": source,
        "source_id": source_id,
        "place": dict(place),
        "cafe": dict(cafe),
        "stored": {
            "kind": kind,
            "rule": rule if isinstance(rule, str) else None,
            "review_id": review_id if isinstance(review_id, int) else None,
        },
        "one_token": one_token(place["name"], cafe["name"]),
        "split": split_for(pair_id, seed),
        "label": None,
        "label_evidence": None,
        "labeller": None,
    }
    return dict(pair)


def sample_places(
    reviews: object,
    accepted: object,
    *,
    seed: int = DEFAULT_SEED,
    quota: Mapping[str, int] = PLACE_QUOTA,
    min_one_token: Mapping[str, int] = PLACE_MIN_ONE_TOKEN,
) -> Sample:
    """Place pairs from the reviews and accepted-merges exports.

    Per kind (``review``, ``accepted``): first up to ``min_one_token`` pairs with
    ``one_token`` true, then the rest of ``quota`` from every remaining pair, both
    round-robin across the stored rule. A minimum above the quota is cut to the quota.
    A review with no ``candidate_cafe_id`` is never sampled.
    """
    pools: dict[str, list[dict[str, Any]]] = {k: [] for k in PLACE_KINDS}
    seen: set[str] = set()
    for row in _rows(reviews, "reviews"):
        reasons = row.get("reasons")
        rule = reasons.get("rule") if isinstance(reasons, Mapping) else None
        pair = _place_pair(
            row, KIND_REVIEW, row.get("candidate_cafe_id"), rule, row.get("review_id"), seed
        )
        if pair is not None and pair["pair_id"] not in seen:
            seen.add(pair["pair_id"])
            pools[KIND_REVIEW].append(pair)
    for row in _rows(accepted, "accepted"):
        pair = _place_pair(row, KIND_ACCEPTED, row.get("cafe_id"), row.get("rule"), None, seed)
        if pair is not None and pair["pair_id"] not in seen:
            seen.add(pair["pair_id"])
            pools[KIND_ACCEPTED].append(pair)

    pairs: list[dict[str, Any]] = []
    shortfall: dict[str, int] = {}
    one_token_shortfall: dict[str, int] = {}
    for kind in PLACE_KINDS:
        taken: Counter[str] = Counter()
        wanted = min(min_one_token[kind], quota[kind])
        chosen = _pick([p for p in pools[kind] if p["one_token"]], wanted, seed, taken)
        if len(chosen) < wanted:
            one_token_shortfall[kind] = wanted - len(chosen)
        ids = {p["pair_id"] for p in chosen}
        rest = [p for p in pools[kind] if p["pair_id"] not in ids]
        chosen += _pick(rest, quota[kind] - len(chosen), seed, taken)
        if len(chosen) < quota[kind]:
            shortfall[kind] = quota[kind] - len(chosen)
        pairs += sorted(chosen, key=lambda p: str(p["pair_id"]))
    return Sample(pairs, shortfall, one_token_shortfall)


def label_file(
    description: str, created: str | None, seed: int, pairs: list[dict[str, Any]]
) -> Any:
    """The label-file object for freshly sampled ``pairs``."""
    out: LabelFile = {"description": description, "created": created, "seed": seed, "pairs": pairs}
    return out


def pairs_of(data: object) -> list[Any]:
    """The ``pairs`` list of a parsed label file; ``EvalInputError`` when it has none."""
    if not isinstance(data, Mapping) or not isinstance(data.get("pairs"), list):
        raise EvalInputError("not a label file: expected a JSON object with a pairs list")
    pairs: list[Any] = data["pairs"]
    return pairs


def _missing(value: object, keys: Sequence[str], prefix: str = "") -> list[str]:
    if not isinstance(value, Mapping):
        return [f"{prefix.rstrip('.')} is not an object"]
    return [f"missing field {prefix}{k}" for k in keys if k not in value]


def _is_number(value: object) -> bool:
    return isinstance(value, int | float) and not isinstance(value, bool)


def _pair_problems(pair: Mapping[str, Any]) -> list[str]:
    """What is wrong with one pair's own fields (not its id)."""
    out: list[str] = []
    if pair_kind(pair) == "place":
        out += _missing(pair, [k for k in PLACE_PAIR_KEYS if k != "pair_id"])
        for key, keys in (
            ("place", PLACE_KEYS),
            ("cafe", PLACE_CAFE_KEYS),
            ("stored", PLACE_STORED_KEYS),
        ):
            if key in pair:
                out += _missing(pair[key], keys, f"{key}.")
        place, stored = pair.get("place"), pair.get("stored")
        if isinstance(place, Mapping):
            if "name" in place and not isinstance(place["name"], str):
                out.append("place.name is not a string")
            for key in ("latitude", "longitude"):
                if key in place and not _is_number(place[key]):
                    out.append(f"place.{key} is not a number")
        if isinstance(stored, Mapping) and "kind" in stored and stored["kind"] not in PLACE_KINDS:
            out.append(f"stored.kind is not one of {', '.join(PLACE_KINDS)}")
        for key in ("source", "source_id"):
            if key in pair and not isinstance(pair[key], str):
                out.append(f"{key} is not a string")
        if "one_token" in pair and not isinstance(pair["one_token"], bool):
            out.append("one_token is not true or false")
    else:
        out += _missing(pair, [k for k in MENTION_PAIR_KEYS if k != "pair_id"])
        for key, keys in (("cafe", MENTION_CAFE_KEYS), ("stored", MENTION_STORED_KEYS)):
            if key in pair:
                out += _missing(pair[key], keys, f"{key}.")
        if "mention_id" in pair and not _is_int(pair["mention_id"]):
            out.append("mention_id is not an integer")
        if "raw_name" in pair and not isinstance(pair["raw_name"], str):
            out.append("raw_name is not a string")
        if "forced_review" in pair and not isinstance(pair["forced_review"], bool):
            out.append("forced_review is not true or false")
        if "stratum" in pair and pair["stratum"] not in MENTION_STRATA:
            out.append(f"stratum is not one of {', '.join(MENTION_STRATA)}")
    cafe = pair.get("cafe")
    if isinstance(cafe, Mapping) and "id" in cafe and not _is_int(cafe["id"]):
        out.append("cafe.id is not an integer")
    if "split" in pair and pair["split"] not in SPLITS:
        out.append(f"split is not one of {', '.join(SPLITS)}")
    if "label" not in pair:
        return out
    label = pair["label"]
    if label is not None and not (isinstance(label, str) and label in LABELS):
        out.append(f"unknown label {label!r} (use null, {', '.join(LABELS)})")
    elif label in DECIDED_LABELS:
        evidence, labeller = pair.get("label_evidence"), pair.get("labeller")
        if not isinstance(evidence, str) or len(evidence.strip()) < MIN_EVIDENCE_CHARS:
            out.append(
                f"label {label} needs label_evidence of at least {MIN_EVIDENCE_CHARS} characters"
            )
        if not isinstance(labeller, str) or not labeller.strip():
            out.append(f"label {label} needs a labeller")
    return out


def check_pairs(pairs: Sequence[Any], *, require_labels: bool = False) -> list[str]:
    """Every problem in ``pairs``, one line each, starting with the ``pair_id``.

    A duplicate ``pair_id``, an unknown ``label``, a ``same`` / ``different`` label
    whose ``label_evidence`` is shorter than ``MIN_EVIDENCE_CHARS`` characters (after
    stripping) or whose ``labeller`` is blank, and a missing required field (a key
    that is present with a null value is not missing). With ``require_labels`` a null
    label is a problem too.
    """
    problems: list[str] = []
    seen: set[str] = set()
    for position, pair in enumerate(pairs):
        if not isinstance(pair, Mapping):
            problems.append(f"pair {position}: not an object")
            continue
        pair_id = pair.get("pair_id")
        if not isinstance(pair_id, str) or not pair_id:
            problems.append(f"pair {position}: missing field pair_id")
            name = f"pair {position}"
        else:
            name = pair_id
            if pair_id in seen:
                problems.append(f"{pair_id}: duplicate pair_id")
            seen.add(pair_id)
        problems += [f"{name}: {problem}" for problem in _pair_problems(pair)]
        if require_labels and "label" in pair and pair["label"] is None:
            problems.append(f"{name}: label is null")
    return problems


def decided_count(pairs: Sequence[Any]) -> int:
    """How many pairs are labelled ``same`` or ``different``."""
    return sum(
        1
        for p in pairs
        if isinstance(p, Mapping)
        and isinstance(p.get("label"), str)
        and p["label"] in DECIDED_LABELS
    )
