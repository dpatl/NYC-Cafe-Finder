"""Measure the matchers against hand-labelled pairs (task 116).

Usage::

    python -m pipeline.matching.evaluate sample-mentions --mentions <export> \\
        --cafes <export> --out <labels.json> [--seed N] [--created YYYY-MM-DD] \\
        [--quota auto=110,review_suggested=60,review_candidate=40]
    python -m pipeline.matching.evaluate sample-places --reviews <export> \\
        --accepted <export> --out <labels.json> [--seed N] [--created YYYY-MM-DD] \\
        [--quota review=100,accepted=30] [--min-one-token review=30,accepted=30]
    python -m pipeline.matching.evaluate check <labels.json>... \\
        [--require-labels] [--min-pairs N]
    python -m pipeline.matching.evaluate report --cafes <export> \\
        [--mentions <labels.json>] [--places <labels.json>] [--json] \\
        [--set NAME=VALUE ...]

Pure: no network, no database and no Supabase settings; every input is a JSON file.
The label-file format, the samplers and the checker are in
``pipeline.matching.evalset``.

``sample-mentions`` and ``sample-places`` write a label file whose pairs all have a
null ``label``. The same inputs, ``--seed`` and ``--created`` give a byte-identical
file (``created`` is null unless given: the command reads no clock). A ``--quota`` or
``--min-one-token`` names only the values it changes. A stratum with fewer pairs than
its quota gives all it has; the shortfall is printed on stderr and the exit code is
still 0. One JSON summary line goes to stdout.

``check`` prints every problem, one per line, starting with the ``pair_id``.
``--min-pairs`` counts the ``same`` and ``different`` pairs of all the files together.

``report`` runs the matchers as they are today (the ``stored`` fields of a pair are
never read) and compares the result with the labels.

- Mentions. Each distinct ``mention_id`` is matched once with ``match_mention``
  through ``pipeline.extract.rematch.rematch``; the input (``raw_name``,
  ``location_hint``, ``borough``, ``address_hint``) and the ``split`` are those of its
  first pair in the file. The result is judged against the mention's pair for the
  returned cafe: ``correct`` (labelled ``same``), ``wrong`` (``different``),
  ``unlabelled`` (no such pair, or ``unsure`` / null) or ``no_cafe`` (the matcher
  returned none). ``n`` is the four together. ``precision`` = correct / (correct +
  wrong); ``recall`` = correct / mentions that have a ``same`` pair; null when the
  denominator is 0. ``rules`` counts every mention under the matcher's rule.
  ``auto_accept`` is the mentions the loader would link without review: a cafe, no
  ``needs_review`` and no ``forced_review`` on any of its pairs. ``suggested`` is the
  other mentions with a cafe (a review rule, or an auto rule kept in review by
  ``forced_review``). Both totals add ``precision_wilson_lower`` (the lower end of
  the 95% Wilson interval, z = 1.96) and the same numbers for ``holdout`` mentions.
- Places. Each pair is one unit: ``cafe_match.match`` runs for its place against a
  ``GridIndex`` of the whole ``--cafes`` export and is judged against that pair
  (``unlabelled`` also when another cafe is returned). ``recall`` = correct / pairs
  labelled ``same``. ``one_token`` and ``multi_token`` (by the pair's ``one_token``):
  ``accepts`` (the matcher's decision is ``accept``), ``false_accepts`` (it accepted
  the pair's cafe and the label is ``different``) and ``false_accept_rate`` =
  false_accepts / accepts of the pair's cafe labelled ``same`` or ``different``.
- ``--set NAME=VALUE`` (repeatable; ``OVERRIDABLE`` lists the eight names, such as
  ``cafe_match.ACCEPT_NAME_SCORE``) changes one matcher constant for this run only.
  ``mention_match.SOFT_SUBSET_SCORE`` keeps its distance from
  ``AUTO_MATCH_NAME_SCORE``. The module values are restored afterwards, also when
  the run fails, and the overrides used are echoed in the output.

Exit codes: 0 done (``check``: every pair is well formed); 1 ``check`` found a
problem; 2 usage, a missing or malformed input, a name outside the ``--set``
allowlist, or a label file ``report`` cannot use.

Read-only export queries (run each with ``execute_sql`` and save the JSON).

``--mentions`` of ``sample-mentions`` (active mentions with their document's URL)::

    select coalesce(json_agg(json_build_object('id', m.id,
        'document_id', m.document_id, 'document_url', d.url, 'raw_name', m.raw_name,
        'location_hint', m.location_hint, 'evidence', m.evidence,
        'cafe_id', m.cafe_id, 'needs_review', m.needs_review,
        'match_score', m.match_score, 'match_reasons', m.match_reasons,
        'match_candidates', m.match_candidates) order by m.id), '[]'::json)
    from cafe_mentions m
    join documents d on d.id = m.document_id
    where m.superseded_at is null;

``--cafes`` (the whole table; ``sample-mentions`` and ``report`` take the same file)::

    select coalesce(json_agg(json_build_object('id', id, 'name', name,
        'address', address, 'phone', phone, 'website', website,
        'latitude', latitude, 'longitude', longitude, 'borough', borough,
        'match_exclude', match_exclude) order by id), '[]'::json)
    from cafes;

``--reviews`` (``cafe_match_reviews`` joined to ``cafe_sources``). ``PLACE`` below is
the place object of an ``overture`` row; an ``osm`` row keeps an Overpass element in
``raw`` and needs its own::

    -- PLACE:
    json_build_object('name', s.name,
        'address', s.raw->'addresses'->0->>'freeform',
        'phone', s.raw->'phones'->>0, 'website', s.raw->'websites'->>0,
        'latitude', (s.raw->>'latitude')::float8,
        'longitude', (s.raw->>'longitude')::float8,
        'category', coalesce(s.raw->'taxonomy'->>'primary', s.raw->>'basic_category'),
        'operating_status', s.raw->>'operating_status')
    -- CAFE:
    json_build_object('id', c.id, 'name', c.name, 'address', c.address,
        'phone', c.phone, 'website', c.website, 'latitude', c.latitude,
        'longitude', c.longitude, 'borough', c.borough)

    select coalesce(json_agg(json_build_object('review_id', r.id, 'source', r.source,
        'source_id', r.source_id, 'candidate_cafe_id', r.candidate_cafe_id,
        'status', r.status, 'reasons', r.reasons, 'place', PLACE,
        'cafe', case when c.id is null then null else CAFE end)
        order by r.id), '[]'::json)
    from cafe_match_reviews r
    join cafe_sources s on s.source = r.source and s.source_id = r.source_id
    left join cafes c on c.id = r.candidate_cafe_id;

``--accepted`` (accepted merges: a non-``dohmh`` ``cafe_sources`` row with a
``cafe_id`` whose cafe also has a ``dohmh`` row; ``rule`` is the rule of a review of
that same pair when one exists, else null)::

    select coalesce(json_agg(json_build_object('source', s.source,
        'source_id', s.source_id, 'cafe_id', s.cafe_id,
        'rule', (select r.reasons->>'rule' from cafe_match_reviews r
                 where r.source = s.source and r.source_id = s.source_id
                   and r.candidate_cafe_id = s.cafe_id
                 order by r.id limit 1),
        'place', PLACE, 'cafe', CAFE) order by s.source, s.source_id), '[]'::json)
    from cafe_sources s
    join cafes c on c.id = s.cafe_id
    where s.source <> 'dohmh'
      and exists (select 1 from cafe_sources d
                  where d.cafe_id = s.cafe_id and d.source = 'dohmh');
"""

from __future__ import annotations

import argparse
import json
import math
import re
import sys
from collections.abc import Iterator, Mapping, Sequence
from contextlib import contextmanager
from dataclasses import dataclass, field
from pathlib import Path
from types import ModuleType
from typing import Any

from pipeline.extract.prepare import InputError
from pipeline.extract.rematch import MatchFields, StoredMention, read_cafe_export, rematch
from pipeline.matching import cafe_match, evalset, mention_match
from pipeline.matching.cafe_match import ExistingCafe
from pipeline.matching.evalset import EvalInputError
from pipeline.matching.geo import GridIndex
from pipeline.places.candidate import CafeCandidate

EXIT_OK = 0
EXIT_PROBLEMS = 1
EXIT_USAGE = 2
WILSON_Z = 1.96

_MODULES: dict[str, ModuleType] = {"mention_match": mention_match, "cafe_match": cafe_match}
# The matcher constants ``report --set`` may change, as ``module.NAME``.
OVERRIDABLE: tuple[str, ...] = (
    "mention_match.AUTO_MATCH_NAME_SCORE",
    "mention_match.SUGGEST_NAME_SCORE",
    "cafe_match.ACCEPT_NAME_SCORE",
    "cafe_match.ACCEPT_NAME_DISTANCE_M",
    "cafe_match.ACCEPT_PHONE_NAME_SCORE",
    "cafe_match.ACCEPT_PHONE_DISTANCE_M",
    "cafe_match.ACCEPT_ADDRESS_NAME_SCORE",
    "cafe_match.ACCEPT_ADDRESS_DISTANCE_M",
)
# Constants a module computes from an overridable one when it is imported. An override
# moves them by the same amount, so they keep their distance from the base constant.
DERIVED: dict[str, tuple[str, ...]] = {
    "mention_match.AUTO_MATCH_NAME_SCORE": ("SOFT_SUBSET_SCORE",),
}
_NUMBER = re.compile(r"-?[0-9]+(\.[0-9]+)?")
_COUNT = re.compile(r"[0-9]+")


def _fail(message: str) -> int:
    print(f"error: {message}", file=sys.stderr)
    return EXIT_USAGE


def _load(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise EvalInputError(f"{path.name}: {type(exc).__name__}") from exc


def _numbers(text: str | None, defaults: Mapping[str, int], flag: str) -> dict[str, int]:
    """``name=N,name=N`` over ``defaults``; only names of ``defaults`` are allowed."""
    out = dict(defaults)
    if text is None:
        return out
    for part in text.split(","):
        name, sep, value = part.partition("=")
        if not sep or name not in defaults or not _COUNT.fullmatch(value):
            names = ", ".join(defaults)
            raise EvalInputError(f"{flag}: expected name=N with a name of {names}; got {part!r}")
        out[name] = int(value)
    return out


def _write(path: Path, value: object) -> None:
    path.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def _finish_sample(args: argparse.Namespace, sample: evalset.Sample, description: str) -> int:
    _write(args.out, evalset.label_file(description, args.created, args.seed, sample.pairs))
    for name, missing in sample.shortfall.items():
        print(f"shortfall: {name} is {missing} pairs short of its quota", file=sys.stderr)
    for name, missing in sample.one_token_shortfall.items():
        print(
            f"shortfall: one_token {name} is {missing} pairs short of its minimum",
            file=sys.stderr,
        )
    if sample.unknown_cafe:
        print(
            f"warning: {sample.unknown_cafe} mentions left out, their cafe is not in --cafes",
            file=sys.stderr,
        )
    summary = {
        "pairs": len(sample.pairs),
        "seed": args.seed,
        "shortfall": sample.shortfall,
        "one_token_shortfall": sample.one_token_shortfall,
    }
    print(json.dumps(summary, sort_keys=True))
    return EXIT_OK


def _sample_mentions(args: argparse.Namespace) -> int:
    try:
        quota = _numbers(args.quota, evalset.MENTION_QUOTA, "--quota")
        sample = evalset.sample_mentions(
            _load(args.mentions), _load(args.cafes), seed=args.seed, quota=quota
        )
    except EvalInputError as exc:
        return _fail(str(exc))
    description = (
        "Mention pairs sampled by pipeline.matching.evaluate sample-mentions. "
        "Label each pair same, different or unsure, with label_evidence and labeller."
    )
    return _finish_sample(args, sample, description)


def _sample_places(args: argparse.Namespace) -> int:
    try:
        quota = _numbers(args.quota, evalset.PLACE_QUOTA, "--quota")
        minimum = _numbers(args.min_one_token, evalset.PLACE_MIN_ONE_TOKEN, "--min-one-token")
        sample = evalset.sample_places(
            _load(args.reviews),
            _load(args.accepted),
            seed=args.seed,
            quota=quota,
            min_one_token=minimum,
        )
    except EvalInputError as exc:
        return _fail(str(exc))
    description = (
        "Place pairs sampled by pipeline.matching.evaluate sample-places. "
        "Label each pair same, different or unsure, with label_evidence and labeller."
    )
    return _finish_sample(args, sample, description)


def _check(args: argparse.Namespace) -> int:
    problems = 0
    unreadable = 0
    decided = 0
    for path in args.files:
        try:
            pairs = evalset.pairs_of(_load(path))
        except EvalInputError as exc:
            print(f"{path}: {exc}")
            unreadable += 1
            continue
        found = evalset.check_pairs(pairs, require_labels=args.require_labels)
        for problem in found:
            print(f"{path}: {problem}")
        problems += len(found)
        decided += evalset.decided_count(pairs)
    if args.min_pairs is not None and decided < args.min_pairs:
        print(f"only {decided} pairs are labelled same or different; --min-pairs {args.min_pairs}")
        problems += 1
    if unreadable:
        return EXIT_USAGE
    if problems:
        print(f"{problems} problems")
        return EXIT_PROBLEMS
    print(f"ok: {len(args.files)} files, {decided} pairs labelled same or different")
    return EXIT_OK


# --- report ---------------------------------------------------------------------------


def wilson_lower(correct: int, total: int, z: float = WILSON_Z) -> float | None:
    """Lower end of the Wilson score interval for ``correct`` of ``total``; None for 0."""
    if total == 0:
        return None
    p = correct / total
    centre = p + z * z / (2 * total)
    margin = z * math.sqrt(p * (1 - p) / total + z * z / (4 * total * total))
    return (centre - margin) / (1 + z * z / total)


def _ratio(numerator: int, denominator: int) -> float | None:
    return None if denominator == 0 else numerator / denominator


@dataclass
class Tally:
    """Results judged against labels; see the module docstring for the four verdicts."""

    correct: int = 0
    wrong: int = 0
    unlabelled: int = 0
    no_cafe: int = 0

    def add(self, verdict: str) -> None:
        setattr(self, verdict, getattr(self, verdict) + 1)

    def counts(self, with_same: int, *, wilson: bool = False) -> dict[str, Any]:
        """The numbers of the report; ``with_same`` is the recall denominator."""
        out: dict[str, Any] = {
            "n": self.correct + self.wrong + self.unlabelled + self.no_cafe,
            "correct": self.correct,
            "wrong": self.wrong,
            "unlabelled": self.unlabelled,
            "no_cafe": self.no_cafe,
            "precision": _ratio(self.correct, self.correct + self.wrong),
            "recall": _ratio(self.correct, with_same),
        }
        if wilson:
            out["precision_wilson_lower"] = wilson_lower(self.correct, self.correct + self.wrong)
        return out


@dataclass
class Total:
    """A tally over all results and one over the holdout results only."""

    every: Tally = field(default_factory=Tally)
    holdout: Tally = field(default_factory=Tally)

    def add(self, verdict: str, holdout: bool) -> None:
        self.every.add(verdict)
        if holdout:
            self.holdout.add(verdict)

    def counts(self, with_same: int, holdout_with_same: int) -> dict[str, Any]:
        out = self.every.counts(with_same, wilson=True)
        out["holdout"] = self.holdout.counts(holdout_with_same, wilson=True)
        return out


def _verdict(returned: int | None, label_by_cafe: Mapping[int, object]) -> str:
    """How a returned cafe stands against the labels of the pairs that name a cafe."""
    if returned is None:
        return "no_cafe"
    label = label_by_cafe.get(returned)
    if label == evalset.LABEL_SAME:
        return "correct"
    if label == evalset.LABEL_DIFFERENT:
        return "wrong"
    return "unlabelled"


def _rules(tallies: Mapping[str, Tally], with_same: int) -> dict[str, Any]:
    return {rule: tallies[rule].counts(with_same) for rule in sorted(tallies)}


def report_mentions(
    pairs: Sequence[Mapping[str, Any]], cafes: Sequence[ExistingCafe]
) -> dict[str, Any]:
    """The mention section of the report (module docstring) for checked mention pairs."""
    index = mention_match.build_index(cafes)
    by_mention: dict[int, list[Mapping[str, Any]]] = {}
    for pair in pairs:
        by_mention.setdefault(pair["mention_id"], []).append(pair)
    rules: dict[str, Tally] = {}
    auto, suggested = Total(), Total()
    with_same = holdout_with_same = 0
    for mention_id in sorted(by_mention):
        group = by_mention[mention_id]
        first = group[0]
        fields = rematch(
            StoredMention(
                id=mention_id,
                raw_name=first["raw_name"],
                location_hint=first["location_hint"],
                borough=first["borough"],
                address_hint=first["address_hint"],
                stored=MatchFields(None, None, {}, [], False),
            ),
            index,
        )
        holdout = first["split"] == evalset.SPLIT_HOLDOUT
        if any(p["label"] == evalset.LABEL_SAME for p in group):
            with_same += 1
            holdout_with_same += holdout
        verdict = _verdict(fields.cafe_id, {p["cafe"]["id"]: p["label"] for p in group})
        rules.setdefault(fields.rule or "unknown", Tally()).add(verdict)
        if fields.cafe_id is None:
            continue
        forced = any(p["forced_review"] for p in group)
        total = suggested if fields.needs_review or forced else auto
        total.add(verdict, holdout)
    return {
        "mentions": len(by_mention),
        "with_same_pair": with_same,
        "rules": _rules(rules, with_same),
        "auto_accept": auto.counts(with_same, holdout_with_same),
        "suggested": suggested.counts(with_same, holdout_with_same),
    }


def _opt_str(row: Mapping[str, Any], key: str) -> str | None:
    value = row.get(key)
    return value if isinstance(value, str) else None


def _candidate(pair: Mapping[str, Any]) -> CafeCandidate:
    place: Mapping[str, Any] = pair["place"]
    return CafeCandidate(
        source=pair["source"],
        source_id=pair["source_id"],
        name=place["name"],
        address=_opt_str(place, "address"),
        zipcode=None,
        borough=None,
        phone=_opt_str(place, "phone"),
        website=_opt_str(place, "website"),
        latitude=float(place["latitude"]),
        longitude=float(place["longitude"]),
        primary_category=_opt_str(place, "category"),
        alternate_categories=(),
        confidence=None,
        operating_status=_opt_str(place, "operating_status"),
        brand=None,
        opening_hours=None,
        raw={},
    )


@dataclass
class _Accepts:
    accepts: int = 0
    labelled: int = 0
    false_accepts: int = 0

    def counts(self) -> dict[str, Any]:
        return {
            "accepts": self.accepts,
            "false_accepts": self.false_accepts,
            "false_accept_rate": _ratio(self.false_accepts, self.labelled),
        }


def report_places(
    pairs: Sequence[Mapping[str, Any]], cafes: Sequence[ExistingCafe]
) -> dict[str, Any]:
    """The place section of the report (module docstring) for checked place pairs."""
    index = GridIndex(cafes)
    rules: dict[str, Tally] = {}
    buckets = {True: _Accepts(), False: _Accepts()}
    with_same = sum(1 for p in pairs if p["label"] == evalset.LABEL_SAME)
    for pair in pairs:
        decision = cafe_match.match(_candidate(pair), index)
        verdict = _verdict(decision.cafe_id, {pair["cafe"]["id"]: pair["label"]})
        rules.setdefault(str(decision.reasons.get("rule")), Tally()).add(verdict)
        if decision.kind == "accept":
            bucket = buckets[pair["one_token"]]
            bucket.accepts += 1
            bucket.labelled += verdict in ("correct", "wrong")
            bucket.false_accepts += verdict == "wrong"
    return {
        "pairs": len(pairs),
        "with_same_label": with_same,
        "rules": _rules(rules, with_same),
        "one_token": buckets[True].counts(),
        "multi_token": buckets[False].counts(),
    }


def parse_overrides(values: Sequence[str]) -> dict[str, float]:
    """``--set`` values as ``{module.NAME: number}``; ``EvalInputError`` on anything else.

    Only ``OVERRIDABLE`` names, each at most once, with a plain decimal value.
    """
    out: dict[str, float] = {}
    for item in values:
        name, sep, value = item.partition("=")
        if not sep or name not in OVERRIDABLE:
            raise EvalInputError(f"--set: {item!r} is not one of {', '.join(OVERRIDABLE)}")
        if name in out:
            raise EvalInputError(f"--set: {name} is given twice")
        if not _NUMBER.fullmatch(value):
            raise EvalInputError(f"--set: the value of {name} is not a number")
        out[name] = float(value) if "." in value else int(value)
    return out


@contextmanager
def overridden(overrides: Mapping[str, float]) -> Iterator[None]:
    """Apply ``overrides`` to the matcher modules and put every value back afterwards."""
    saved: list[tuple[ModuleType, str, object]] = []
    try:
        for name, value in overrides.items():
            module_name, attr = name.split(".")
            module = _MODULES[module_name]
            base = getattr(module, attr)
            changes = [(attr, value)]
            changes += [(d, value + (getattr(module, d) - base)) for d in DERIVED.get(name, ())]
            for target, new in changes:
                saved.append((module, target, getattr(module, target)))
                setattr(module, target, new)
        yield
    finally:
        for module, target, old in reversed(saved):
            setattr(module, target, old)


def _label_pairs(path: Path, kind: evalset.PairKind) -> list[Mapping[str, Any]]:
    """The pairs of a label file ``report`` can use: well formed and all of ``kind``."""
    pairs = evalset.pairs_of(_load(path))
    problems = evalset.check_pairs(pairs)
    problems += [
        f"{p['pair_id']}: not a {kind} pair"
        for p in pairs
        if isinstance(p, Mapping) and "pair_id" in p and evalset.pair_kind(p) != kind
    ]
    if problems:
        shown = "; ".join(problems[:5])
        more = f" (and {len(problems) - 5} more)" if len(problems) > 5 else ""
        raise EvalInputError(f"{path.name}: {shown}{more}; run check")
    return list(pairs)


def _cell(value: object) -> str:
    if value is None:
        return "-"
    if isinstance(value, float):
        return f"{value:.3f}"
    return str(value)


def _table(title: str, columns: Sequence[str], rows: Mapping[str, Mapping[str, Any]]) -> str:
    """A plain text table: one line per entry of ``rows``, one column per key."""
    table = [["", *columns]]
    table += [[name, *(_cell(row.get(c)) for c in columns)] for name, row in rows.items()]
    widths = [max(len(line[i]) for line in table) for i in range(len(columns) + 1)]
    lines = [title]
    for line in table:
        cells = [line[0].ljust(widths[0])]
        cells += [c.rjust(w) for c, w in zip(line[1:], widths[1:], strict=True)]
        lines.append("  ".join(cells).rstrip())
    return "\n".join(lines)


_COUNT_COLUMNS = ("n", "correct", "wrong", "unlabelled", "no_cafe", "precision", "recall")
_TOTAL_COLUMNS = (*_COUNT_COLUMNS, "precision_wilson_lower")


def render_text(report: Mapping[str, Any]) -> str:
    """The report as text: the overrides, then one table per set."""
    overrides: Mapping[str, Any] = report["overrides"]
    used = ", ".join(f"{k}={v}" for k, v in overrides.items()) or "none"
    blocks = [f"overrides: {used}"]
    mentions = report.get("mentions")
    if mentions is not None:
        title = (
            f"mentions by rule ({mentions['mentions']} mentions, "
            f"{mentions['with_same_pair']} with a same pair)"
        )
        blocks.append(_table(title, _COUNT_COLUMNS, mentions["rules"]))
        totals = {}
        for name in ("auto_accept", "suggested"):
            totals[name] = mentions[name]
            totals[f"{name} (holdout)"] = mentions[name]["holdout"]
        blocks.append(_table("mention totals", _TOTAL_COLUMNS, totals))
    places = report.get("places")
    if places is not None:
        title = (
            f"places by rule ({places['pairs']} pairs, {places['with_same_label']} labelled same)"
        )
        blocks.append(_table(title, _COUNT_COLUMNS, places["rules"]))
        accepts = {name: places[name] for name in ("one_token", "multi_token")}
        columns = ("accepts", "false_accepts", "false_accept_rate")
        blocks.append(_table("place accepts by name length", columns, accepts))
    return "\n\n".join(blocks)


def _report(args: argparse.Namespace) -> int:
    if args.mentions is None and args.places is None:
        return _fail("report needs --mentions, --places or both")
    try:
        overrides = parse_overrides(args.set or [])
        cafes = read_cafe_export(_load(args.cafes))
        mentions = None if args.mentions is None else _label_pairs(args.mentions, "mention")
        places = None if args.places is None else _label_pairs(args.places, "place")
    except (EvalInputError, InputError) as exc:
        return _fail(str(exc))
    report: dict[str, Any] = {"overrides": overrides, "mentions": None, "places": None}
    with overridden(overrides):
        if mentions is not None:
            report["mentions"] = report_mentions(mentions, cafes)
        if places is not None:
            report["places"] = report_places(places, cafes)
    print(json.dumps(report, indent=2) if args.json else render_text(report))
    return EXIT_OK


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m pipeline.matching.evaluate",
        description="Sample, check and report on labelled matcher pairs.",
    )
    commands = parser.add_subparsers(dest="command", required=True)

    def sampler(name: str, text: str) -> argparse.ArgumentParser:
        sub = commands.add_parser(name, help=text)
        sub.add_argument("--out", type=Path, required=True)
        sub.add_argument("--seed", type=int, default=evalset.DEFAULT_SEED)
        sub.add_argument("--created", default=None, help="date written to the file")
        sub.add_argument("--quota", default=None, help="name=N,name=N")
        return sub

    sub = sampler("sample-mentions", "write an unlabelled file of mention pairs")
    sub.add_argument("--mentions", type=Path, required=True)
    sub.add_argument("--cafes", type=Path, required=True)
    sub.set_defaults(run=_sample_mentions)

    sub = sampler("sample-places", "write an unlabelled file of place pairs")
    sub.add_argument("--reviews", type=Path, required=True)
    sub.add_argument("--accepted", type=Path, required=True)
    sub.add_argument("--min-one-token", default=None, help="name=N,name=N")
    sub.set_defaults(run=_sample_places)

    sub = commands.add_parser("check", help="check label files")
    sub.add_argument("files", type=Path, nargs="+")
    sub.add_argument("--require-labels", action="store_true")
    sub.add_argument("--min-pairs", type=int, default=None)
    sub.set_defaults(run=_check)

    sub = commands.add_parser("report", help="precision and recall per matcher rule")
    sub.add_argument("--mentions", type=Path, default=None)
    sub.add_argument("--places", type=Path, default=None)
    sub.add_argument("--cafes", type=Path, required=True)
    sub.add_argument("--json", action="store_true")
    sub.add_argument("--set", action="append", metavar="NAME=VALUE")
    sub.set_defaults(run=_report)
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Run the command; returns the exit code."""
    args = _parser().parse_args(argv)
    code: int = args.run(args)
    return code


if __name__ == "__main__":
    sys.exit(main())
