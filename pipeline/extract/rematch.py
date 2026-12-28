"""Re-match stored ``cafe_mentions`` under the current matcher (task 63).

Usage::

    python -m pipeline.extract.rematch --mentions <mentions.json> \\
        --cafes <cafes.json> --sql <rematch.sql> --report <report.json> \\
        [--revert-sql <revert.sql>] [--rows-per-statement N]

Pure: no network and no database access. ``--mentions`` is the export below (every
active mention); ``--cafes`` is prepare's ``--cafes`` export of the **whole** table
(objects, or the ``[id, name, address, latitude, longitude, borough]`` arrays of the
query below). Not the name-token subset of CODEBASE "Re-extraction loads": the matcher
lists every cafe whose ``token_set_ratio`` reaches ``CANDIDATE_NAME_SCORE``, and fuzzy
or generic-name candidates share no token with the mention ("La Bombiniera" /
"LA BOMBONIERA", "Pause Cafe" / "PULSE COFFEE", "T Shop", "Cafe 57"), so a subset gave
other candidates, rules or suggestions for 16 of 510 rows in task 63. Each mention that is not
protected is matched again with ``pipeline.matching.mention_match.match_mention``,
exactly as ``pipeline.extract.load.build_mention_rows`` would match it today:

- the matcher input is the stored ``raw_name`` (the mention's ``cafe_name``) and
  ``location_hint``, plus ``borough`` and ``address_hint`` from
  ``match_reasons.hint`` (every row the loader wrote carries it);
- ``match_reasons`` is the matcher's, plus the stored ``negation_nearby``,
  ``weak_venue_line`` and ``name_from_handle`` (task 67) entries (they come from the
  document body, not the match); either of the first two keeps ``needs_review`` true;
- ``match_candidates`` keeps the stored ``legacy_link`` entries (task 35) first, then
  the fresh candidates for other cafes. A ``legacy_link`` entry for a ``not_a_cafe``
  cafe is dropped here (task 73) and the loader's upsert drops it too (task 75), so
  both keep the same ``legacy_link`` entries.

A row is protected when its ``match_reasons->>'rule'`` is in
``pipeline.extract.load.PROTECTED_RULES``: ``human`` (a human decision, the loader's
guard) or ``review_document`` (a mention of a review document, whose cafe is the
document's own, task 38). Protected rows are never in the SQL, and the SQL repeats the
guard with one ``is distinct from`` line per protected rule.

``--sql`` receives one ``update`` per ``--rows-per-statement`` changed rows (default
``ROWS_PER_STATEMENT``), separated by blank lines. Each sets ``cafe_id``,
``match_score``, ``match_reasons``, ``match_candidates``, ``needs_review`` and
``updated_at`` only where the row is still active, not protected, still holds its
exported values (task 186) and some value differs, so a second run updates 0 rows.
Nothing is deleted or inserted. ``--revert-sql`` (optional) receives the same
statements with old and new swapped: they restore the exported values where the row
still holds the new ones.

``--report`` receives counts (considered, skipped as human-reviewed, skipped as review
documents, changed, by field,
by rule transition ``old -> new``, before/after linked and needs_review) and one entry
per changed row: id, old and new ``cafe_id``, rule and ``needs_review``, the fields
that changed, and ``values``: the old (stored, before the update) and new value of each
changed field (``changed_values``). Run it on the export taken before applying the SQL,
or the old values are gone. No evidence or names. One JSON summary line goes to stdout.

Export the mentions with::

    select coalesce(json_agg(json_build_object('id', id, 'raw_name', raw_name,
        'location_hint', location_hint, 'cafe_id', cafe_id,
        'needs_review', needs_review, 'match_score', match_score,
        'match_reasons', match_reasons, 'match_candidates', match_candidates)
        order by id), '[]'::json)
    from cafe_mentions
    where superseded_at is null;

Export the cafes (about 0.5 MB; add ``repeat('#', 70000)`` as a column so
``execute_sql`` saves the result to a file, and check the md5 locally)::

    select md5(string_agg(id||'|'||name||'|'||coalesce(address,'')||'|'||
                          coalesce(borough,''), ';' order by id)),
           json_agg(json_build_array(id, name, address, latitude, longitude, borough,
                                     match_exclude)
                    order by id)
    from cafes;

The seventh value, ``match_exclude`` (task 71), may be left out (six-value arrays):
every row then counts as a cafe.

Exit codes: 0 written; 2 an input is missing or not in the shape described here.
"""

from __future__ import annotations

import argparse
import json
import struct
import sys
from collections import Counter
from collections.abc import Iterable, Mapping, Sequence
from collections.abc import Set as AbstractSet
from dataclasses import dataclass, field
from pathlib import Path

from pipeline.extract.load import (
    HUMAN_RULE,
    LEGACY_LINK_REASON,
    NAME_FROM_HANDLE_REASON,
    NEGATION_REASON,
    PROTECTED_RULES,
    REVIEW_DOCUMENT_RULE,
    WEAK_VENUE_LINE_REASON,
)
from pipeline.extract.mentions import ValidMention
from pipeline.extract.prepare import InputError, read_cafes
from pipeline.matching.cafe_match import NOT_A_CAFE, ExistingCafe
from pipeline.matching.mention_match import MentionIndex, build_index, match_mention
from pipeline.places.sql import float_literal, int_literal, jsonb_literal

EXIT_OK = 0
EXIT_USAGE = 2
ROWS_PER_STATEMENT = 50
# Reasons the loader adds from the document body; a re-match keeps them as stored.
PRESERVED_REASONS: tuple[str, ...] = (
    NEGATION_REASON,
    WEAK_VENUE_LINE_REASON,
    NAME_FROM_HANDLE_REASON,
)
# Of those, the ones that keep ``needs_review`` true (``name_from_handle`` does not).
REVIEW_REASONS: frozenset[str] = frozenset({NEGATION_REASON, WEAK_VENUE_LINE_REASON})
FIELDS: tuple[str, ...] = (
    "cafe_id",
    "match_score",
    "match_reasons",
    "match_candidates",
    "needs_review",
)


@dataclass(frozen=True)
class MatchFields:
    """The match columns of one ``cafe_mentions`` row."""

    cafe_id: int | None
    match_score: float | None
    match_reasons: dict[str, object] = field(hash=False)
    match_candidates: list[object] = field(hash=False)
    needs_review: bool

    @property
    def rule(self) -> str | None:
        rule = self.match_reasons.get("rule")
        return rule if isinstance(rule, str) else None


@dataclass(frozen=True)
class StoredMention:
    """One active row of the mentions export."""

    id: int
    raw_name: str
    location_hint: str | None
    borough: str | None
    address_hint: str | None
    stored: MatchFields

    @property
    def human_reviewed(self) -> bool:
        return self.stored.rule == HUMAN_RULE

    @property
    def protected(self) -> bool:
        """Whether a re-match must leave this row alone (``PROTECTED_RULES``)."""
        return self.stored.rule in PROTECTED_RULES


@dataclass(frozen=True)
class Change:
    """A row whose recomputed match differs from the stored one."""

    id: int
    old: MatchFields
    new: MatchFields
    fields: tuple[str, ...]

    @property
    def transition(self) -> str:
        return f"{self.old.rule} -> {self.new.rule}"


@dataclass(frozen=True)
class RematchPlan:
    """What a re-match would change."""

    considered: int
    skipped_human: int
    changes: list[Change]
    before: dict[str, int]
    after: dict[str, int]
    skipped_review_document: int = 0


def _str(row: Mapping[str, object], key: str) -> str | None:
    value = row.get(key)
    return value if isinstance(value, str) else None


def _id(value: object, what: str) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise InputError(f"mentions: {what} is not an integer")
    return value


def read_stored(data: object) -> list[StoredMention]:
    """``StoredMention`` rows from the mentions export (see the module docstring)."""
    if not isinstance(data, list) or not all(isinstance(r, Mapping) for r in data):
        raise InputError("mentions: expected a JSON array of objects")
    out: list[StoredMention] = []
    seen: set[int] = set()
    for row in data:
        mention_id = _id(row.get("id"), "id")
        if mention_id in seen:
            raise InputError("mentions: repeated id")
        seen.add(mention_id)
        raw_name = _str(row, "raw_name")
        reasons = row.get("match_reasons")
        candidates = row.get("match_candidates")
        needs_review = row.get("needs_review")
        score = row.get("match_score")
        if raw_name is None or not isinstance(reasons, Mapping):
            raise InputError("mentions: row without raw_name or match_reasons")
        if not isinstance(candidates, list) or not isinstance(needs_review, bool):
            raise InputError("mentions: row without match_candidates or needs_review")
        if score is not None and (isinstance(score, bool) or not isinstance(score, int | float)):
            raise InputError("mentions: match_score is not a number")
        hint = reasons.get("hint")
        hint = hint if isinstance(hint, Mapping) else {}
        cafe_id = row.get("cafe_id")
        out.append(
            StoredMention(
                id=mention_id,
                raw_name=raw_name,
                location_hint=_str(row, "location_hint"),
                borough=_str(hint, "borough"),
                address_hint=_str(hint, "address_hint"),
                stored=MatchFields(
                    cafe_id=None if cafe_id is None else _id(cafe_id, "cafe_id"),
                    match_score=None if score is None else float(score),
                    match_reasons=dict(reasons),
                    match_candidates=list(candidates),
                    needs_review=needs_review,
                ),
            )
        )
    return out


def _legacy_first(
    stored: Sequence[object],
    fresh: Sequence[object],
    excluded: AbstractSet[int] = frozenset(),
) -> list[object]:
    """Stored ``legacy_link`` entries first, then fresh ones for other cafes (the
    loader's ``match_candidates`` merge). A ``legacy_link`` entry for an ``excluded``
    (``not_a_cafe``, task 73) cafe is dropped: such a row is never a candidate."""
    legacy = [
        c
        for c in stored
        if isinstance(c, Mapping)
        and c.get("reason") == LEGACY_LINK_REASON
        and c.get("cafe_id") not in excluded
    ]
    named = {c.get("cafe_id") for c in legacy if isinstance(c, Mapping)}
    return [
        *legacy,
        *(c for c in fresh if not (isinstance(c, Mapping) and c.get("cafe_id") in named)),
    ]


def rematch(
    mention: StoredMention, index: MentionIndex, excluded: AbstractSet[int] = frozenset()
) -> MatchFields:
    """The match fields the loader would write for ``mention`` today. ``excluded`` holds
    the ids of ``not_a_cafe`` cafes, whose stored ``legacy_link`` entries are dropped."""
    result = match_mention(
        ValidMention(
            document_url="",
            cafe_name=mention.raw_name,
            location_hint=mention.location_hint,
            borough=mention.borough,
            address_hint=mention.address_hint,
            sentiment="neutral",
            attributes={},
        ),
        index,
    )
    reasons = dict(result.reasons)
    stored = mention.stored.match_reasons
    kept = {k: stored[k] for k in PRESERVED_REASONS if k in stored}
    reasons.update(kept)
    return MatchFields(
        cafe_id=result.cafe_id,
        match_score=float(result.score),
        match_reasons=reasons,
        match_candidates=_legacy_first(
            mention.stored.match_candidates, result.candidates, excluded
        ),
        needs_review=result.needs_review or bool(REVIEW_REASONS & kept.keys()),
    )


def _real(value: float | None) -> float | None:
    """``value`` as Postgres ``real`` stores it."""
    if value is None:
        return None
    return float(struct.unpack("f", struct.pack("f", value))[0])


def differing_fields(old: MatchFields, new: MatchFields) -> tuple[str, ...]:
    """The ``FIELDS`` whose values differ, comparing ``match_score`` as ``real`` and
    the jsonb columns by value."""
    out: list[str] = []
    if old.cafe_id != new.cafe_id:
        out.append("cafe_id")
    if _real(old.match_score) != _real(new.match_score):
        out.append("match_score")
    if old.match_reasons != new.match_reasons:
        out.append("match_reasons")
    if old.match_candidates != new.match_candidates:
        out.append("match_candidates")
    if old.needs_review != new.needs_review:
        out.append("needs_review")
    return tuple(out)


def _counts(fields: Iterable[MatchFields]) -> dict[str, int]:
    rows = list(fields)
    return {
        "rows": len(rows),
        "linked": sum(1 for f in rows if f.cafe_id is not None),
        "needs_review": sum(1 for f in rows if f.needs_review),
        "auto_matched": sum(1 for f in rows if not f.needs_review and f.cafe_id is not None),
    }


def plan_rematch(mentions: Sequence[StoredMention], cafes: Iterable[ExistingCafe]) -> RematchPlan:
    """Re-match every mention that is not protected; list the ones that change."""
    cafe_list = list(cafes)
    index = build_index(cafe_list)
    excluded = frozenset(c.id for c in cafe_list if c.match_exclude == NOT_A_CAFE)
    changes: list[Change] = []
    after: list[MatchFields] = []
    skipped: Counter[str] = Counter()
    for mention in sorted(mentions, key=lambda m: m.id):
        if mention.protected:
            skipped[mention.stored.rule or ""] += 1
            after.append(mention.stored)
            continue
        new = rematch(mention, index, excluded)
        after.append(new)
        diff = differing_fields(mention.stored, new)
        if diff:
            changes.append(Change(mention.id, mention.stored, new, diff))
    return RematchPlan(
        considered=len(mentions) - sum(skipped.values()),
        skipped_human=skipped[HUMAN_RULE],
        skipped_review_document=skipped[REVIEW_DOCUMENT_RULE],
        changes=changes,
        before=_counts(m.stored for m in mentions),
        after=_counts(after),
    )


def _columns(fields: MatchFields) -> str:
    return (
        f"{int_literal(fields.cafe_id)}::bigint, {float_literal(fields.match_score)}::real, "
        f"{jsonb_literal(fields.match_reasons)}, {jsonb_literal(fields.match_candidates)}, "
        f"{'true' if fields.needs_review else 'false'}"
    )


def _values(mention_id: int, target: MatchFields, expected: MatchFields) -> str:
    return f"({int_literal(mention_id)}, {_columns(target)}, {_columns(expected)})"


def _update_statement(values: Sequence[str]) -> str:
    names = ", ".join(FIELDS)
    expected = ", ".join(f"v.old_{f}" for f in FIELDS)
    current = ", ".join(f"m.{f}" for f in FIELDS)
    targets = ", ".join(f"v.{f}" for f in FIELDS)
    return (
        f"with v (id, {names}, {', '.join(f'old_{f}' for f in FIELDS)}) as (\n"
        "  values\n  " + ",\n  ".join(values) + "\n)\nupdate cafe_mentions m\n"
        "set cafe_id = v.cafe_id,\n"
        "    match_score = v.match_score,\n"
        "    match_reasons = v.match_reasons,\n"
        "    match_candidates = v.match_candidates,\n"
        "    needs_review = v.needs_review,\n"
        "    updated_at = now()\n"
        "from v\n"
        "where m.id = v.id\n"
        "  and m.superseded_at is null\n"
        + "".join(
            f"  and m.match_reasons->>'rule' is distinct from '{rule}'\n"
            for rule in sorted(PROTECTED_RULES)
        )
        + f"  and ({current})\n"
        "      is not distinct from\n"
        f"      ({expected})\n"
        f"  and ({current})\n"
        "      is distinct from\n"
        f"      ({targets});"
    )


def _render(values: Sequence[str], rows_per_statement: int) -> list[str]:
    if rows_per_statement < 1:
        raise ValueError("rows_per_statement must be at least 1")
    return [
        _update_statement(values[i : i + rows_per_statement])
        for i in range(0, len(values), rows_per_statement)
    ]


def render_rematch_sql(
    changes: Sequence[Change], rows_per_statement: int = ROWS_PER_STATEMENT
) -> list[str]:
    """One idempotent ``update`` per ``rows_per_statement`` changes, ordered by id. A row
    is updated only while it still holds its exported (old) match columns."""
    ordered = sorted(changes, key=lambda c: c.id)
    return _render([_values(c.id, c.new, c.old) for c in ordered], rows_per_statement)


def render_revert_sql(
    changes: Sequence[Change], rows_per_statement: int = ROWS_PER_STATEMENT
) -> list[str]:
    """The statements that put the old values back, only where the row still holds the
    new ones; same batches and protected-rule guard as ``render_rematch_sql``."""
    ordered = sorted(changes, key=lambda c: c.id)
    return _render([_values(c.id, c.old, c.new) for c in ordered], rows_per_statement)


def _brief(fields: MatchFields) -> dict[str, object]:
    return {"cafe_id": fields.cafe_id, "rule": fields.rule, "needs_review": fields.needs_review}


def _candidates_brief(candidates: Sequence[object]) -> list[dict[str, object]]:
    """Each candidate's ``cafe_id`` with its ``name_score`` (or ``reason``), no names."""
    out: list[dict[str, object]] = []
    for c in candidates:
        if isinstance(c, Mapping):
            entry: dict[str, object] = {"cafe_id": c.get("cafe_id")}
            for key in ("name_score", "reason"):
                if key in c:
                    entry[key] = c[key]
            out.append(entry)
    return out


def changed_values(change: Change) -> dict[str, dict[str, object]]:
    """Old (as stored before the update) and new value of every changed field.

    ``match_candidates`` gives each candidate's ``cafe_id`` and ``name_score`` (or
    ``reason``) without names; ``match_reasons`` gives only the keys whose values
    differ. Matcher output only: no evidence text.
    """
    old, new = change.old, change.new
    out: dict[str, dict[str, object]] = {}
    for name in change.fields:
        if name == "match_candidates":
            out[name] = {
                "old": _candidates_brief(old.match_candidates),
                "new": _candidates_brief(new.match_candidates),
            }
        elif name == "match_reasons":
            keys = sorted(set(old.match_reasons) | set(new.match_reasons))
            out[name] = {
                k: {"old": old.match_reasons.get(k), "new": new.match_reasons.get(k)}
                for k in keys
                if old.match_reasons.get(k) != new.match_reasons.get(k)
            }
        else:
            out[name] = {"old": getattr(old, name), "new": getattr(new, name)}
    return out


def build_report(plan: RematchPlan) -> dict[str, object]:
    """Counts and per-row changes: ids, cafe ids, rule names and the old and new value of
    every changed field (``changed_values``)."""
    transitions = Counter(c.transition for c in plan.changes)
    by_field = Counter(f for c in plan.changes for f in c.fields)
    return {
        "considered": plan.considered,
        "skipped_human_reviewed": plan.skipped_human,
        "skipped_review_document": plan.skipped_review_document,
        "changed": len(plan.changes),
        "changed_by_field": {f: by_field[f] for f in FIELDS if by_field[f]},
        "cafe_id_changed": sum(1 for c in plan.changes if c.old.cafe_id != c.new.cafe_id),
        "rule_changed": sum(1 for c in plan.changes if c.old.rule != c.new.rule),
        "transitions": dict(sorted(transitions.items(), key=lambda kv: (-kv[1], kv[0]))),
        "before": plan.before,
        "after": plan.after,
        "changes": [
            {
                "id": c.id,
                "old": _brief(c.old),
                "new": _brief(c.new),
                "fields": list(c.fields),
                "values": changed_values(c),
            }
            for c in plan.changes
        ],
    }


_CAFE_ARRAY_KEYS = (
    "id",
    "name",
    "address",
    "latitude",
    "longitude",
    "borough",
    "match_exclude",
)


def read_cafe_export(data: object) -> list[ExistingCafe]:
    """Cafes from prepare's object export, or from the arrays of the md5 export query.

    The arrays hold six values, or seven with ``match_exclude`` (task 71).
    """
    if isinstance(data, list) and data and all(isinstance(r, list) for r in data):
        if any(len(r) not in (6, 7) for r in data):
            raise InputError("cafes: expected arrays of six or seven values")
        data = [dict(zip(_CAFE_ARRAY_KEYS, r, strict=False)) for r in data]
    return read_cafes(data)


def _parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="python -m pipeline.extract.rematch",
        description="Re-match stored cafe_mentions under the current matcher.",
    )
    parser.add_argument("--mentions", type=Path, required=True)
    parser.add_argument("--cafes", type=Path, required=True)
    parser.add_argument("--sql", type=Path, required=True)
    parser.add_argument("--report", type=Path, required=True)
    parser.add_argument("--revert-sql", type=Path, help="write the statements that undo --sql")
    parser.add_argument("--rows-per-statement", type=int, default=ROWS_PER_STATEMENT)
    return parser


def _fail(message: str) -> int:
    print(f"error: {message}", file=sys.stderr)
    return EXIT_USAGE


def _sql_file(statements: Sequence[str]) -> str:
    return "\n\n".join(statements) + ("\n" if statements else "")


def _load(path: Path) -> object:
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise InputError(f"{path.name}: {type(exc).__name__}") from exc


def main(argv: Sequence[str] | None = None) -> int:
    """Run the tool; returns the exit code."""
    args = _parser().parse_args(argv)
    if args.rows_per_statement < 1:
        return _fail("--rows-per-statement must be at least 1")
    for flag, path in (("--mentions", args.mentions), ("--cafes", args.cafes)):
        if not path.is_file():
            return _fail(f"{flag} is not a file")
    try:
        mentions = read_stored(_load(args.mentions))
        cafes = read_cafe_export(_load(args.cafes))
    except InputError as exc:
        return _fail(str(exc))
    plan = plan_rematch(mentions, cafes)
    statements = render_rematch_sql(plan.changes, args.rows_per_statement)
    report = build_report(plan)
    args.sql.write_text(_sql_file(statements), encoding="utf-8")
    if args.revert_sql is not None:
        revert = render_revert_sql(plan.changes, args.rows_per_statement)
        args.revert_sql.write_text(_sql_file(revert), encoding="utf-8")
    args.report.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    summary = {k: v for k, v in report.items() if k != "changes"}
    summary["statements"] = len(statements)
    print(json.dumps(summary, sort_keys=True))
    return EXIT_OK


if __name__ == "__main__":
    sys.exit(main())
