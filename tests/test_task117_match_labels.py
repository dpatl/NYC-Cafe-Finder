"""Task 117 acceptance tests: the labelled match sets, the measured numbers and the docs.

These tests read only committed files and run ``pipeline.matching.evaluate`` in
process: no network, no database. Each test is named after the acceptance criterion
it covers. Until the task's files are committed every test that needs them fails with
"task 117 file not committed yet".

FILES THE TESTS READ

- ``tests/fixtures/match_labels/mention_pairs.json``  (label file, mention pairs)
- ``tests/fixtures/match_labels/place_pairs.json``    (label file, place pairs)
- ``tests/fixtures/match_labels/cafes_snapshot.json`` (the whole ``cafes`` export)
- ``docs/quality/<YYYY-MM-DD>_match_thresholds.md``       (exactly one such file)
- ``docs/quality/<YYYY-MM-DD>_match_labels_spotcheck.md`` (exactly one such file)
- ``factory/CODEBASE.md`` (a heading containing "Measured thresholds")

WHAT THE SPEC LEAVES OPEN AND THESE TESTS PIN DOWN (implement to this)

1. ``cafes_snapshot.json`` is one JSON object::

       {"description": "...", "exported": "YYYY-MM-DD", "md5": "<32 hex>",
        "cafes": [{"id", "name", "address", "phone", "website", "latitude",
                   "longitude", "borough", "match_exclude"}, ...]}

   ``cafes`` is the ``--cafes`` export of ``pipeline/matching/evaluate.py`` (objects,
   ordered by id, the whole table: at least the 4,648 rows it held on 2026-12-08).
   ``md5`` is the md5 of the "Re-extraction loads" query in ``factory/CODEBASE.md``,
   so it can be checked in SQL and locally: the UTF-8 bytes of
   ``id|name|address|borough`` per row (null as the empty string), rows joined with
   ``;`` in id order. ``report --cafes`` takes a plain array, so the tests write the
   ``cafes`` list to a temporary file and pass that.

2. Both label files keep the tooling's top-level keys and ``"seed": 15``; extra
   top-level keys are fine (``check`` and ``report`` read only ``pairs``).
   ``mention_pairs.json`` adds one, for criterion 2::

       "stratum_rule_counts": {
         "auto":             {"address_match": 62, "name_in_neighborhood": 50, ...},
         "review_suggested": {"review_chain": 36, ...},
         "review_candidate": {"review_no_candidates": 127, ...}
       }

   The number of rows of the mentions export per stratum and stored rule, counted
   the way ``sample-mentions`` assigns the stratum (``auto`` = a cafe and not
   ``needs_review``; ``review_suggested`` = a cafe and ``needs_review``;
   ``review_candidate`` = no cafe but a usable candidate), before the one-pair-per
   (name, hint, cafe) de-duplication, rows with a ``PROTECTED_RULES`` rule left out.
   "Every stored auto rule with 5 or more active rows" is read from its ``auto``
   block; such a rule needs 5 pairs of stratum ``auto`` labelled ``same`` or
   ``different``. On 2026-12-08 the live table had ``address_match`` 62,
   ``name_in_neighborhood`` 50 and ``street_match`` 11 such rows, so all three must
   be in the block.

3. Pairs are the sampler's pairs, labelled: ``split`` is ``split_for(pair_id, 15)``,
   the stratum agrees with ``stored``, no pair has a protected stored rule
   (``human``, ``review_document``), one mention pair per (lower-cased raw_name,
   location_hint, cafe), place pairs are all ``overture``. ``labeller`` starts with
   ``agent-``. A mention pair's ``cafe`` name and address equal the snapshot's.

4. ``label_evidence`` (both files, any label): none of ``address_match``,
   ``name_in_neighborhood``, ``street_match``, ``review_``, ``match_score``,
   ``name_score`` (any letter case), nor any rule name stored in either file (so no
   ``accept_name_distance`` either). The 20 characters are counted after removing
   zero-width and other format characters. No more than half of the decided pairs of
   a file may share their evidence text with another pair: evidence names what
   decided THIS pair.

5. Thresholds doc, "measured lines" (criterion 7). Each number is on a line of its
   own in the form ``<key> = <value>``; a fenced code block is the easy way. The
   line may start with list or table decoration (spaces, ``-``, ``*``, ``>``, ``|``),
   key and value may be in backticks, and text may follow the value. A key may be
   repeated only with the same value. Floats are written as ``report`` prints them
   in its text tables, three decimals (``0.971``), and null as ``-``. Required keys::

       mentions.auto_accept.precision = 0.971
       mentions.auto_accept.precision_wilson_lower = 0.918
       mentions.auto_accept.holdout.precision = 0.960
       mentions.auto_accept.holdout.precision_wilson_lower = 0.865
       places.one_token.false_accept_rate = 0.033
       places.multi_token.false_accept_rate = 0.000

   and one line per name in ``evaluate.OVERRIDABLE``, the value as Python prints the
   module constant, followed on the same line by ``kept`` or
   ``changed from X to Y``::

       mention_match.AUTO_MATCH_NAME_SCORE = 92  kept
       mention_match.SUGGEST_NAME_SCORE = 88  changed from 85 to 88

   X must be the value on main before this task (``MAIN_CONSTANTS`` below) and Y the
   value the code holds. Every wrong mention auto-accept (the matcher links the
   mention without review to a cafe whose pair is labelled ``different``) is named
   by its ``pair_id`` somewhere in the doc.

6. Only if a constant changed (criterion 8), the doc adds measured lines for before
   (the main values, ``report --set``) and after (the committed code); ``tune`` is
   all mentions minus the ``holdout`` ones::

       before.mentions.auto_accept.tune.precision = 0.930
       before.mentions.auto_accept.holdout.precision = 0.940
       after.mentions.auto_accept.tune.precision = 0.960
       after.mentions.auto_accept.holdout.precision = 0.970

   and, when a ``cafe_match`` constant changed,
   ``before.places.one_token.false_accept_rate`` and
   ``after.places.one_token.false_accept_rate``. Every other numeric module constant
   of ``mention_match`` and ``cafe_match`` keeps its main value
   (``MAIN_OTHER_CONSTANTS``; ``SOFT_SUBSET_SCORE`` stays 1.0 under
   ``AUTO_MATCH_NAME_SCORE``). A later task that changes one on purpose updates
   those dictionaries and the doc.

7. Spot-check doc (criterion 9): exactly one markdown table whose header has a
   ``pair_id`` cell. Its header cells include, spelled exactly (backticks allowed),
   ``pair_id``, ``label`` and ``label_evidence``, and one cell containing
   ``owner agrees (y/n)``; other columns are free. Every row starts and ends with
   ``|``. Exactly 20 data rows, one pair each, distinct. Values are written verbatim
   with only two changes: a ``|`` inside a value is written ``\\|`` and runs of
   whitespace become one space (a null value is an empty cell). The ``label`` and
   ``label_evidence`` cells equal the label file's; the owner cell is empty; the row
   also carries, in any cells, the pair's ``raw_name``, ``document_url``, cafe name
   and cafe address (spec step 7). At least 8 rows are stratum ``auto`` and at least
   4 are labelled ``different`` when the file has that many. The doc states the pass
   rule with the words "at most 2".

8. ``factory/CODEBASE.md``: under the "Measured thresholds" heading, the thresholds
   doc's path (``docs/quality/<file>``) and the all-pairs auto-accept precision as
   on its measured line.

READINGS OF THE CRITERIA

- Criterion 3, "at least 100 review pairs ... at least 30 accepted pairs": counted
  over pairs labelled ``same`` or ``different`` (the spec: an ``unsure`` pair does
  not count toward the minimums). "All ``one_token``" covers every accepted pair.
- Criterion 6, "a precision (or null with n = 0) for every rule that occurs": a rule
  for which the matcher returns no cafe (``review_no_candidates``, ``new_no_match``)
  has pairs but nothing to judge, so the test asserts ``precision`` is null exactly
  when ``correct + wrong`` is 0 and is ``correct / (correct + wrong)`` otherwise.
  "At least 30 labelled one-token accepts" is measured through ``report`` alone:
  false accepts with the labels as committed plus false accepts with ``same`` and
  ``different`` swapped.

Needs manual or UX check (not asserted here): criterion 10 (no product row written,
no file under ``supabase/`` changed: compare row counts and max ``updated_at``
before and after, and read the diff); criterion 8's "the diff touches only
allowlisted constants" beyond the numeric constants pinned here, and that the two
older matcher test files are unchanged; criterion 11's ruff, mypy and whole-suite
runs; that labels were decided from evidence and task 65's pairs labelled afresh;
the prose of the thresholds doc (per-rule tables, label mix, limits of the set and
the three notes from the task 116 review); that the 20 spot-check pairs were picked
with seed 15.
"""

from __future__ import annotations

import contextlib
import copy
import functools
import hashlib
import importlib
import io
import json
import re
import tempfile
import time
import unicodedata
from collections import Counter
from pathlib import Path
from typing import Any

import pytest

from pipeline.extract.load import PROTECTED_RULES
from pipeline.extract.rematch import MatchFields, StoredMention, read_cafe_export, rematch
from pipeline.matching import cafe_match, evalset, mention_match
from pipeline.matching.normalize import normalize_name

REPO_ROOT = Path(__file__).resolve().parent.parent
LABELS_DIR = REPO_ROOT / "tests" / "fixtures" / "match_labels"
MENTION_PAIRS = LABELS_DIR / "mention_pairs.json"
PLACE_PAIRS = LABELS_DIR / "place_pairs.json"
SNAPSHOT = LABELS_DIR / "cafes_snapshot.json"
QUALITY_DOCS = REPO_ROOT / "docs" / "quality"
CODEBASE = REPO_ROOT / "factory" / "CODEBASE.md"

SEED = 15
DECIDED = ("same", "different")
PRECISION_FLOOR = 0.95
MIN_LABELLED_AUTO_ACCEPTS = 80
MIN_LABELLED_ONE_TOKEN_ACCEPTS = 30
# Rows of ``cafes`` on 2026-12-08; the table is never deleted from.
MIN_SNAPSHOT_CAFES = 4648
# Auto rules with 5 or more active, unprotected rows on 2026-12-08 (62, 50 and 11).
LIVE_AUTO_RULES = ("address_match", "name_in_neighborhood", "street_match")
SNAPSHOT_CAFE_KEYS = (
    "id",
    "name",
    "address",
    "phone",
    "website",
    "latitude",
    "longitude",
    "borough",
    "match_exclude",
)
BANNED_IN_EVIDENCE = (
    "address_match",
    "name_in_neighborhood",
    "street_match",
    "review_",
    "match_score",
    "name_score",
)

# The eight ``--set`` constants as main held them before this task.
MAIN_CONSTANTS: dict[str, float] = {
    "mention_match.AUTO_MATCH_NAME_SCORE": 92,
    "mention_match.SUGGEST_NAME_SCORE": 85,
    "cafe_match.ACCEPT_NAME_SCORE": 90,
    "cafe_match.ACCEPT_NAME_DISTANCE_M": 75,
    "cafe_match.ACCEPT_PHONE_NAME_SCORE": 70,
    "cafe_match.ACCEPT_PHONE_DISTANCE_M": 150,
    "cafe_match.ACCEPT_ADDRESS_NAME_SCORE": 80,
    "cafe_match.ACCEPT_ADDRESS_DISTANCE_M": 100,
}
# Every other numeric module constant of the two matchers on main (criterion 8).
MAIN_OTHER_CONSTANTS: dict[str, float] = {
    "mention_match.CANDIDATE_NAME_SCORE": 80,
    "mention_match.EXACT_NAME_SCORE": 100,
    "mention_match.SUGGEST_MARGIN": 8,
    "mention_match.HINT_SLACK_M": 300,
    "mention_match.MAX_CANDIDATES": 5,
    "mention_match.CHAIN_MIN_CAFES": 3,
    "mention_match.CHAIN_NAME_SCORE": 85,
    "mention_match.TOKEN_GATE_SCORE": 90,
    "mention_match.SHORT_NAME_CHARS": 4,
    "mention_match.CROSS_STREET_MARGIN": 5,
    "cafe_match.REVIEW_NAME_SCORE": 70,
    "cafe_match.REVIEW_NAME_DISTANCE_M": 200,
    "cafe_match.REVIEW_PHONE_DISTANCE_M": 2000,
    "cafe_match.ADDRESS_MAX_DISTANCE_M": 2000,
    "cafe_match.SHARED_PHONE_MIN_CAFES": 3,
    "cafe_match.AMBIGUITY_MARGIN": 10,
}
_MODULES: dict[str, Any] = {"mention_match": mention_match, "cafe_match": cafe_match}

MEASURED_FLOAT_KEYS = (
    "mentions.auto_accept.precision",
    "mentions.auto_accept.precision_wilson_lower",
    "mentions.auto_accept.holdout.precision",
    "mentions.auto_accept.holdout.precision_wilson_lower",
    "places.one_token.false_accept_rate",
    "places.multi_token.false_accept_rate",
)


# --- helpers --------------------------------------------------------------------------


def _evaluate() -> Any:
    return importlib.import_module("pipeline.matching.evaluate")


def _need(path: Path) -> Path:
    assert path.is_file(), f"task 117 file not committed yet: {path.relative_to(REPO_ROOT)}"
    return path


def _doc(suffix: str) -> Path:
    """The one ``docs/quality/<YYYY-MM-DD>_<suffix>.md``."""
    pattern = re.compile(rf"\d{{4}}-\d{{2}}-\d{{2}}_{re.escape(suffix)}\.md")
    found = sorted(p for p in QUALITY_DOCS.glob(f"*_{suffix}.md") if pattern.fullmatch(p.name))
    assert found, f"task 117 file not committed yet: docs/quality/<date>_{suffix}.md"
    assert len(found) == 1, f"expected one *_{suffix}.md, found {[p.name for p in found]}"
    return found[0]


@functools.cache
def _json(path: Path) -> Any:
    return json.loads(_need(path).read_text(encoding="utf-8"))


def _pairs(path: Path) -> list[dict[str, Any]]:
    data = _json(path)
    assert isinstance(data, dict) and isinstance(data.get("pairs"), list), f"{path.name}: no pairs"
    pairs: list[dict[str, Any]] = data["pairs"]
    return pairs


def _decided(pairs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [p for p in pairs if p.get("label") in DECIDED]


def _snapshot_cafes() -> list[dict[str, Any]]:
    data = _json(SNAPSHOT)
    assert isinstance(data, dict), "cafes_snapshot.json must be an object (docstring, point 1)"
    cafes = data.get("cafes")
    assert isinstance(cafes, list) and cafes, "cafes_snapshot.json has no cafes list"
    return cafes


def _run(*argv: str) -> tuple[int, str]:
    """Run the evaluate command in process; ``(exit code, stdout)``."""
    out = io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(io.StringIO()):
        try:
            code = _evaluate().main(list(argv))
        except SystemExit as exc:
            code = exc.code if isinstance(exc.code, int) else 1
    return (0 if code is None else code), out.getvalue()


def _report_on(
    mentions: object | None, places: object | None, sets: tuple[str, ...] = ()
) -> dict[str, Any]:
    """``report --json`` on the given label-file objects and the committed snapshot."""
    with tempfile.TemporaryDirectory() as folder:
        cafes_path = Path(folder) / "cafes.json"
        cafes_path.write_text(json.dumps(_snapshot_cafes()), encoding="utf-8")
        argv = ["report", "--cafes", str(cafes_path), "--json"]
        for flag, value in (("--mentions", mentions), ("--places", places)):
            if value is not None:
                path = Path(folder) / f"{flag.strip('-')}.json"
                path.write_text(json.dumps(value), encoding="utf-8")
                argv += [flag, str(path)]
        for item in sets:
            argv += ["--set", item]
        code, out = _run(*argv)
    assert code == 0, f"report exited {code}: {out[-500:]}"
    report: dict[str, Any] = json.loads(out)
    return report


@functools.cache
def _report() -> dict[str, Any]:
    """The report on the committed files with the committed constants."""
    return _report_on(_json(MENTION_PAIRS), _json(PLACE_PAIRS))


def _fmt(value: float | None) -> str:
    """A number as ``report`` prints it in its text tables."""
    return "-" if value is None else f"{value:.3f}"


def _dig(report: dict[str, Any], key: str) -> Any:
    value: Any = report
    for part in key.split("."):
        value = value[part]
    return value


def measured_lines(text: str, key: str) -> list[tuple[str, str]]:
    """``(value, rest of the line)`` for every ``<key> = <value>`` line (docstring, 5)."""
    pattern = re.compile(
        rf"^[ \t>*|`-]*{re.escape(key)}`?[ \t]*=[ \t]*`?([^\s`|]+)`?(.*)$", re.MULTILINE
    )
    return [(m.group(1), m.group(2)) for m in pattern.finditer(text)]


def _measured(text: str, key: str) -> tuple[str, str]:
    found = measured_lines(text, key)
    assert found, f"no measured line `{key} = <value>` in the doc"
    values = {value for value, _ in found}
    assert len(values) == 1, f"`{key}` is given with different values: {sorted(values)}"
    return found[0]


def collapse(value: object) -> str:
    """A value as the spot-check table writes it, before ``|`` is escaped."""
    return "" if value is None else " ".join(str(value).split())


def split_row(line: str) -> list[str]:
    """The cells of one markdown table row: ``\\|`` is a literal pipe."""
    body = line.strip()
    assert body.startswith("|") and body.endswith("|"), f"row must start and end with |: {line!r}"
    assert not body.endswith("\\|"), f"row must end with an unescaped |: {line!r}"
    cells = re.split(r"(?<!\\)\|", body[1:-1])
    return [collapse(cell.replace("\\|", "|")) for cell in cells]


def spotcheck_table(text: str) -> tuple[list[str], list[list[str]]]:
    """``(header cells, data rows)`` of the one table with a ``pair_id`` header cell."""
    tables: list[list[str]] = []
    block: list[str] = []
    for line in [*text.splitlines(), ""]:
        if line.strip().startswith("|"):
            block.append(line)
        elif block:
            tables.append(block)
            block = []
    found = []
    for table in tables:
        header = [cell.strip("`").lower() for cell in split_row(table[0])]
        if "pair_id" in header:
            rows = [split_row(line) for line in table[1:]]
            rows = [r for r in rows if not all(re.fullmatch(r":?-+:?", c) for c in r)]
            found.append((header, rows))
    assert len(found) == 1, f"expected one table with a pair_id header cell, found {len(found)}"
    return found[0]


def _visible_length(text: str) -> int:
    kept = "".join(ch for ch in text if unicodedata.category(ch) not in ("Cf", "Cc"))
    return len(kept.strip())


def _mention_auto_accepts() -> tuple[list[str], list[str]]:
    """``(correct, wrong)`` pair_ids of the mentions the matcher links without review.

    The same steps as ``report`` (CODEBASE.md, "Match evaluation"): one match per
    mention from its first pair, judged against the pair for the returned cafe.
    """
    index = mention_match.build_index(read_cafe_export(_snapshot_cafes()))
    groups: dict[int, list[dict[str, Any]]] = {}
    for pair in _pairs(MENTION_PAIRS):
        groups.setdefault(pair["mention_id"], []).append(pair)
    correct: list[str] = []
    wrong: list[str] = []
    for mention_id, group in sorted(groups.items()):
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
        if fields.cafe_id is None or fields.needs_review:
            continue
        if any(p["forced_review"] for p in group):
            continue
        for pair in group:
            if pair["cafe"]["id"] == fields.cafe_id and pair["label"] in DECIDED:
                (correct if pair["label"] == "same" else wrong).append(pair["pair_id"])
    return correct, wrong


def _constant(name: str) -> Any:
    module, attr = name.split(".")
    return getattr(_MODULES[module], attr)


def _changed_constants() -> list[str]:
    return [name for name, before in MAIN_CONSTANTS.items() if _constant(name) != before]


def _tune_precision(total: dict[str, Any]) -> float | None:
    correct = total["correct"] - total["holdout"]["correct"]
    wrong = total["wrong"] - total["holdout"]["wrong"]
    return None if correct + wrong == 0 else correct / (correct + wrong)


# --- the helpers themselves (these pass before the task is built) ------------------------

# Names as the live tables hold them (read-only sample, 2026-12-08): accents, a
# typographic apostrophe, an ellipsis, CJK and Bengali script, a doubled space, an
# underscore and an ampersand. Public business names only.
REAL_NAMES = (
    "Café Kitsuné Boerum Hill",
    "La Farine Pâtisserie et Café",
    "Enoch’s",
    "Julie & … Coffee and Juice",
    "NYC Manhattan Chinatown -  紐約 華埠 唐人街",
    "Apnar Cha Ghor আপনার চা ঘর",
    "Amiras_cafe",
    "Smør Bakery",
)


@pytest.mark.parametrize("name", REAL_NAMES)
def test_helper_split_row_keeps_real_names_verbatim(name: str) -> None:
    line = f"| `m1-c2` | {name} | same | 12 Main St on the page | |"
    cells = split_row(line)
    assert cells == ["`m1-c2`", collapse(name), "same", "12 Main St on the page", ""]


def test_helper_split_row_reads_an_escaped_pipe_as_text_and_keeps_empty_cells() -> None:
    assert split_row(r"| a \| b |  | c\|d |") == ["a | b", "", "c|d"]
    assert split_row("|a|b|") == ["a", "b"]
    assert split_row("| a\tb   c | |") == ["a b c", ""]


@pytest.mark.parametrize("line", ["a | b", "| a | b", r"| a | b \|", ""])
def test_helper_split_row_refuses_a_row_without_both_outer_pipes(line: str) -> None:
    with pytest.raises(AssertionError):
        split_row(line)


def test_helper_spotcheck_table_ignores_other_tables_and_the_separator_row() -> None:
    text = "\n".join(
        [
            "| rule | n |",
            "|---|---|",
            "| x | 1 |",
            "",
            "| `pair_id` | label | label_evidence | Owner agrees (y/n) |",
            "| :--- | --- | --- | ---: |",
            "| m1-c2 | same | the page gives 12 Main St | |",
            "| m3-c4 | different | another borough \\| see map |  |",
        ]
    )
    header, rows = spotcheck_table(text)
    assert header == ["pair_id", "label", "label_evidence", "owner agrees (y/n)"]
    assert [r[0] for r in rows] == ["m1-c2", "m3-c4"]
    assert rows[1][2] == "another borough | see map"
    with pytest.raises(AssertionError):
        spotcheck_table("| rule | n |\n|---|---|\n| x | 1 |")
    with pytest.raises(AssertionError):
        spotcheck_table(text + "\n\ntext\n\n| pair_id | label |\n|---|---|\n| m9-c9 | same |")


@pytest.mark.parametrize(
    ("line", "expected"),
    [
        ("mentions.auto_accept.precision = 0.971", [("0.971", "")]),
        ("- `mentions.auto_accept.precision` = `0.971` on 104 mentions", None),
        ("| mentions.auto_accept.precision = 0.971 |", [("0.971", " |")]),
        ("    mentions.auto_accept.precision=-", [("-", "")]),
        # A longer key, a sentence and another key's line are not this key.
        ("mentions.auto_accept.precision_wilson_lower = 0.918", []),
        ("mentions.auto_accept.holdout.precision = 0.960", []),
        ("The mentions.auto_accept.precision = 0.971 holds.", []),
        ("mentions.auto_accept.precision is 0.971", []),
        ("mentions.auto_accept.precision = ", []),
    ],
)
def test_helper_measured_lines(line: str, expected: list[tuple[str, str]] | None) -> None:
    found = measured_lines(f"intro\n{line}\noutro", "mentions.auto_accept.precision")
    if expected is None:
        assert found == [("0.971", " on 104 mentions")]
    else:
        assert found == expected


def test_helper_fmt_matches_the_report_text_cells() -> None:
    assert [_fmt(v) for v in (None, 0.0, 1.0, 0.9705, 0.94949)] == [
        "-",
        "0.000",
        "1.000",
        f"{0.9705:.3f}",
        "0.949",
    ]
    assert _visible_length("​‍  ﻿") == 0
    assert _visible_length(" 12 Main St ​") == len("12 Main St")


# --- criterion 1 --------------------------------------------------------------------------


def test_criterion_1_mention_pairs_pass_check_with_200_decided_pairs() -> None:
    code, out = _run("check", str(_need(MENTION_PAIRS)), "--require-labels", "--min-pairs", "200")
    assert code == 0, out[-1500:]
    pairs = _pairs(MENTION_PAIRS)
    assert len(_decided(pairs)) >= 200
    assert all(evalset.pair_kind(p) == "mention" for p in pairs)


def test_criterion_1_check_tolerates_the_extra_top_level_key() -> None:
    """``stratum_rule_counts`` must not make ``check`` or ``report`` refuse the file."""
    data = _json(MENTION_PAIRS)
    assert "stratum_rule_counts" in data
    assert _report()["mentions"] is not None


@pytest.mark.parametrize("path", [MENTION_PAIRS, PLACE_PAIRS], ids=["mentions", "places"])
def test_criterion_1_every_decided_pair_has_real_evidence_and_an_agent_labeller(
    path: Path,
) -> None:
    problems = []
    for pair in _decided(_pairs(path)):
        evidence, labeller = pair.get("label_evidence"), pair.get("labeller")
        if not isinstance(evidence, str) or _visible_length(evidence) < 20:
            problems.append(f"{pair['pair_id']}: evidence under 20 visible characters")
        if not isinstance(labeller, str) or not re.fullmatch(r"agent-\S+", labeller):
            problems.append(f"{pair['pair_id']}: labeller {labeller!r} is not agent-<model>")
    assert not problems, "\n".join(problems[:20])


@pytest.mark.parametrize("path", [MENTION_PAIRS, PLACE_PAIRS], ids=["mentions", "places"])
def test_criterion_1_no_evidence_cites_a_matcher_rule_or_score(path: Path) -> None:
    """Sweep over every pair of the file, whatever its label."""
    stored_rules = {
        p["stored"]["rule"]
        for file in (MENTION_PAIRS, PLACE_PAIRS)
        for p in _pairs(file)
        if isinstance(p["stored"].get("rule"), str)
    }
    banned = sorted({*BANNED_IN_EVIDENCE, *stored_rules})
    leaks = []
    for pair in _pairs(path):
        evidence = pair.get("label_evidence")
        if not isinstance(evidence, str):
            continue
        folded = unicodedata.normalize("NFKC", evidence).casefold()
        hits = [word for word in banned if word in folded]
        if hits:
            leaks.append(f"{pair['pair_id']}: {hits}")
    assert not leaks, "\n".join(leaks[:20])


@pytest.mark.parametrize("path", [MENTION_PAIRS, PLACE_PAIRS], ids=["mentions", "places"])
def test_criterion_1_evidence_is_written_per_pair_not_copied(path: Path) -> None:
    decided = _decided(_pairs(path))
    counts = Counter(collapse(p["label_evidence"]).casefold() for p in decided)
    repeated = sum(n for n in counts.values() if n > 1)
    assert repeated <= len(decided) / 2, counts.most_common(3)


# --- criterion 2 --------------------------------------------------------------------------


def test_criterion_2_decided_pairs_per_stratum() -> None:
    counts = Counter(p["stratum"] for p in _decided(_pairs(MENTION_PAIRS)))
    assert counts["auto"] >= 90, counts
    assert counts["review_suggested"] >= 50, counts
    assert counts["review_candidate"] >= 30, counts


def test_criterion_2_both_labels_occur_and_at_most_a_tenth_is_unsure() -> None:
    pairs = _pairs(MENTION_PAIRS)
    labels = Counter(p["label"] for p in pairs)
    assert labels["same"] > 0 and labels["different"] > 0, labels
    assert labels["unsure"] * 10 <= len(pairs), labels
    assert set(labels) <= {"same", "different", "unsure"}, labels


def _rule_counts() -> dict[str, dict[str, int]]:
    block = _json(MENTION_PAIRS).get("stratum_rule_counts")
    assert isinstance(block, dict), "mention_pairs.json has no stratum_rule_counts object"
    assert set(block) == set(evalset.MENTION_STRATA), sorted(block)
    for stratum, rules in block.items():
        assert isinstance(rules, dict) and rules, f"stratum_rule_counts.{stratum} is empty"
        for rule, count in rules.items():
            assert isinstance(count, int) and not isinstance(count, bool) and count > 0, (
                stratum,
                rule,
                count,
            )
    counts: dict[str, dict[str, int]] = block
    return counts


def test_criterion_2_export_rule_counts_are_recorded_and_fit_the_pairs() -> None:
    counts = _rule_counts()
    assert not {r for rules in counts.values() for r in rules} & PROTECTED_RULES
    for rule in LIVE_AUTO_RULES:
        assert counts["auto"].get(rule, 0) >= 5, f"auto rule {rule} had 5+ rows on 2026-12-08"
    assert not [r for r in counts["auto"] if r.startswith("review_")], counts["auto"]
    sampled = Counter((p["stratum"], p["stored"]["rule"]) for p in _pairs(MENTION_PAIRS))
    for (stratum, rule), n in sampled.items():
        assert n <= counts[stratum].get(rule, 0), (
            f"{n} pairs of {stratum} / {rule}, but the export count is "
            f"{counts[stratum].get(rule, 0)}"
        )


def test_criterion_2_every_auto_rule_with_5_rows_has_5_decided_pairs() -> None:
    counts = _rule_counts()["auto"]
    have = Counter(
        p["stored"]["rule"] for p in _decided(_pairs(MENTION_PAIRS)) if p["stratum"] == "auto"
    )
    short = {rule: have[rule] for rule, rows in counts.items() if rows >= 5 and have[rule] < 5}
    assert not short, f"auto rules with 5+ rows but under 5 decided pairs: {short}"


def test_criterion_2_pairs_are_the_samplers_pairs() -> None:
    """Sweep: stratum agrees with ``stored``, split is the seeded one, no protected rule."""
    assert _json(MENTION_PAIRS).get("seed") == SEED
    problems = []
    seen: set[tuple[str, str | None, int]] = set()
    for pair in _pairs(MENTION_PAIRS):
        pid, stored, cafe_id = pair["pair_id"], pair["stored"], pair["cafe"]["id"]
        if pid != f"m{pair['mention_id']}-c{cafe_id}":
            problems.append(f"{pid}: pair_id is not m<mention>-c<cafe>")
        if stored["rule"] in PROTECTED_RULES:
            problems.append(f"{pid}: protected rule {stored['rule']}")
        expected = (
            "review_candidate"
            if stored["cafe_id"] is None
            else ("review_suggested" if stored["needs_review"] else "auto")
        )
        if pair["stratum"] != expected:
            problems.append(f"{pid}: stratum {pair['stratum']}, stored says {expected}")
        if stored["cafe_id"] is not None and stored["cafe_id"] != cafe_id:
            problems.append(f"{pid}: paired with a cafe other than the stored one")
        if pair["split"] != evalset.split_for(pid, SEED):
            problems.append(f"{pid}: split is not split_for(pair_id, {SEED})")
        key = (pair["raw_name"].lower(), pair["location_hint"], cafe_id)
        if key in seen:
            problems.append(f"{pid}: second pair for {key}")
        seen.add(key)
    assert not problems, "\n".join(problems[:20])


# --- criterion 3 --------------------------------------------------------------------------


def test_criterion_3_place_pairs_pass_check_with_130_decided_pairs() -> None:
    code, out = _run("check", str(_need(PLACE_PAIRS)), "--require-labels", "--min-pairs", "130")
    assert code == 0, out[-1500:]
    pairs = _pairs(PLACE_PAIRS)
    assert len(_decided(pairs)) >= 130
    assert all(evalset.pair_kind(p) == "place" for p in pairs)


def test_criterion_3_review_and_accepted_minimums() -> None:
    pairs = _pairs(PLACE_PAIRS)
    decided = _decided(pairs)
    review = [p for p in decided if p["stored"]["kind"] == "review"]
    accepted = [p for p in decided if p["stored"]["kind"] == "accepted"]
    assert len(review) >= 100, len(review)
    assert sum(1 for p in review if p["one_token"]) >= 30
    assert len(accepted) >= 30, len(accepted)
    not_one_token = [
        p["pair_id"] for p in pairs if p["stored"]["kind"] == "accepted" and not p["one_token"]
    ]
    assert not not_one_token, not_one_token[:10]
    assert {p["stored"]["kind"] for p in pairs} == {"review", "accepted"}


def test_criterion_3_one_token_flag_is_the_toolings_rule_for_every_pair() -> None:
    """Sweep, against the tooling's function and against ``normalize_name`` directly."""
    wrong = []
    for pair in _pairs(PLACE_PAIRS):
        place, cafe = pair["place"]["name"], pair["cafe"]["name"]
        direct = len(normalize_name(place).split()) == 1 or len(normalize_name(cafe).split()) == 1
        assert evalset.one_token(place, cafe) is direct
        if pair["one_token"] is not direct:
            wrong.append(f"{pair['pair_id']}: {place!r} / {cafe!r} one_token should be {direct}")
    assert not wrong, "\n".join(wrong[:20])


def test_criterion_3_place_pairs_are_the_samplers_pairs() -> None:
    assert _json(PLACE_PAIRS).get("seed") == SEED
    problems = []
    for pair in _pairs(PLACE_PAIRS):
        pid, stored = pair["pair_id"], pair["stored"]
        if pid != f"{pair['source']}:{pair['source_id']}-c{pair['cafe']['id']}":
            problems.append(f"{pid}: pair_id is not <source>:<source_id>-c<cafe>")
        if pair["source"] != "overture":
            problems.append(f"{pid}: source {pair['source']} (OSM pairs are out of scope)")
        if pair["split"] != evalset.split_for(pid, SEED):
            problems.append(f"{pid}: split is not split_for(pair_id, {SEED})")
        has_review = isinstance(stored["review_id"], int)
        if has_review is not (stored["kind"] == "review"):
            problems.append(f"{pid}: review_id does not fit kind {stored['kind']}")
    assert not problems, "\n".join(problems[:20])


# --- criterion 4 --------------------------------------------------------------------------


def test_criterion_4_snapshot_md5_matches_its_content() -> None:
    data = _json(SNAPSHOT)
    cafes = _snapshot_cafes()
    assert re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(data.get("exported"))), data.get("exported")
    assert re.fullmatch(r"[0-9a-f]{32}", str(data.get("md5"))), data.get("md5")
    ids = [c["id"] for c in cafes]
    assert ids == sorted(set(ids)), "cafes must be ordered by id, each id once"
    text = ";".join(
        f"{c['id']}|{c['name']}|{c['address'] or ''}|{c['borough'] or ''}" for c in cafes
    )
    assert hashlib.md5(text.encode("utf-8")).hexdigest() == data["md5"]


def test_criterion_4_snapshot_is_the_whole_cafes_table_in_the_export_shape() -> None:
    cafes = _snapshot_cafes()
    assert len(cafes) >= MIN_SNAPSHOT_CAFES, len(cafes)
    missing = [c.get("id") for c in cafes if any(k not in c for k in SNAPSHOT_CAFE_KEYS)]
    assert not missing, f"cafes without the nine export keys: {missing[:10]}"
    assert len(read_cafe_export(copy.deepcopy(cafes))) == len(cafes)


@pytest.mark.parametrize("path", [MENTION_PAIRS, PLACE_PAIRS], ids=["mentions", "places"])
def test_criterion_4_every_cafe_id_is_in_the_snapshot(path: Path) -> None:
    known = {c["id"] for c in _snapshot_cafes()}
    unknown = [p["pair_id"] for p in _pairs(path) if p["cafe"]["id"] not in known]
    assert not unknown, unknown[:20]


def test_criterion_4_mention_pair_cafes_are_copied_from_the_snapshot() -> None:
    by_id = {c["id"]: c for c in _snapshot_cafes()}
    differ = [
        p["pair_id"]
        for p in _pairs(MENTION_PAIRS)
        if p["cafe"]["id"] in by_id
        and (
            p["cafe"]["name"] != by_id[p["cafe"]["id"]]["name"]
            or p["cafe"]["address"] != by_id[p["cafe"]["id"]]["address"]
        )
    ]
    assert not differ, differ[:20]


def test_criterion_4_every_mention_id_appears_once_per_cafe() -> None:
    pairs = _pairs(MENTION_PAIRS)
    keys = Counter((p["mention_id"], p["cafe"]["id"]) for p in pairs)
    assert not [k for k, n in keys.items() if n > 1]
    ids = Counter(p["pair_id"] for p in [*pairs, *_pairs(PLACE_PAIRS)])
    assert not [k for k, n in ids.items() if n > 1]


# --- criterion 5 --------------------------------------------------------------------------


def test_criterion_5_auto_accept_precision_is_at_least_095_on_all_pairs() -> None:
    auto = _report()["mentions"]["auto_accept"]
    assert _report()["overrides"] == {}
    assert auto["correct"] + auto["wrong"] >= MIN_LABELLED_AUTO_ACCEPTS, auto
    assert auto["precision"] is not None and auto["precision"] >= PRECISION_FLOOR, auto
    assert auto["precision_wilson_lower"] is not None


def test_criterion_5_auto_accept_precision_is_at_least_095_on_holdout() -> None:
    holdout = _report()["mentions"]["auto_accept"]["holdout"]
    assert holdout["correct"] + holdout["wrong"] > 0, holdout
    assert holdout["precision"] is not None and holdout["precision"] >= PRECISION_FLOOR, holdout
    assert holdout["precision_wilson_lower"] is not None


def test_criterion_5_both_splits_are_used() -> None:
    splits = Counter(p["split"] for p in _decided(_pairs(MENTION_PAIRS)))
    assert splits["tune"] >= 50 and splits["holdout"] >= 50, splits


# --- criterion 6 --------------------------------------------------------------------------


def test_criterion_6_one_token_false_accept_rate_has_30_labelled_accepts_behind_it() -> None:
    one_token = _report()["places"]["one_token"]
    assert one_token["false_accept_rate"] is not None, one_token
    swapped = copy.deepcopy(_json(PLACE_PAIRS))
    for pair in swapped["pairs"]:
        if pair["label"] in DECIDED:
            pair["label"] = "same" if pair["label"] == "different" else "different"
    other = _report_on(None, swapped)["places"]["one_token"]
    labelled = one_token["false_accepts"] + other["false_accepts"]
    assert labelled >= MIN_LABELLED_ONE_TOKEN_ACCEPTS, (one_token, other)
    assert one_token["false_accept_rate"] == pytest.approx(one_token["false_accepts"] / labelled)


@pytest.mark.parametrize("section", ["mentions", "places"])
def test_criterion_6_every_rule_that_occurs_has_a_precision_or_nothing_to_judge(
    section: str,
) -> None:
    rules = _report()[section]["rules"]
    assert rules, f"no rule in the {section} report"
    for rule, counts in rules.items():
        assert "precision" in counts, rule
        judged = counts["correct"] + counts["wrong"]
        if judged == 0:
            assert counts["precision"] is None, (rule, counts)
        else:
            assert counts["precision"] == pytest.approx(counts["correct"] / judged), rule
    assert any(c["precision"] is not None for c in rules.values())


def test_criterion_6_report_counts_every_mention_and_every_place_pair() -> None:
    report = _report()
    mentions = {p["mention_id"] for p in _pairs(MENTION_PAIRS)}
    assert sum(c["n"] for c in report["mentions"]["rules"].values()) == len(mentions)
    assert sum(c["n"] for c in report["places"]["rules"].values()) == len(_pairs(PLACE_PAIRS))


# --- criterion 7 --------------------------------------------------------------------------


def _thresholds_text() -> str:
    return _doc("match_thresholds").read_text(encoding="utf-8")


@pytest.mark.parametrize("key", MEASURED_FLOAT_KEYS)
def test_criterion_7_doc_number_equals_the_report(key: str) -> None:
    text = _thresholds_text()
    value, _ = _measured(text, key)
    assert value == _fmt(_dig(_report(), key)), f"{key}: doc {value}, report differs"


@pytest.mark.parametrize("name", sorted(MAIN_CONSTANTS))
def test_criterion_7_doc_constant_equals_the_code_and_says_kept_or_changed(name: str) -> None:
    assert set(_evaluate().OVERRIDABLE) == set(MAIN_CONSTANTS)
    text = _thresholds_text()
    value, rest = _measured(text, name)
    now, before = _constant(name), MAIN_CONSTANTS[name]
    assert value == str(now), f"{name}: doc {value}, code {now}"
    number = r"`?(-?[0-9]+(?:\.[0-9]+)?)`?"
    changed = re.search(rf"changed\s+from\s+{number}\s+to\s+{number}", rest, re.IGNORECASE)
    kept = re.search(r"\bkept\b", rest, re.IGNORECASE)
    if now == before:
        assert kept and not changed, f"{name} is unchanged: the line must say kept ({rest!r})"
    else:
        assert changed and not kept, f"{name} changed: 'changed from X to Y' ({rest!r})"
        assert float(changed.group(1)) == before and float(changed.group(2)) == now, rest


def test_criterion_7_doc_names_every_wrong_auto_accept_by_pair_id() -> None:
    text = _thresholds_text()
    correct, wrong = _mention_auto_accepts()
    auto = _report()["mentions"]["auto_accept"]
    assert (len(correct), len(wrong)) == (auto["correct"], auto["wrong"])
    missing = [pid for pid in wrong if not re.search(rf"(?<![\w-]){re.escape(pid)}(?!\d)", text)]
    assert not missing, f"wrong auto-accepts not named in the doc: {missing}"


def test_criterion_7_codebase_has_a_measured_thresholds_section() -> None:
    doc = _doc("match_thresholds")
    text = CODEBASE.read_text(encoding="utf-8")
    found = re.search(
        r"^#{2,4} [^\n]*Measured thresholds[^\n]*\n(.*?)(?=^#{1,4} |\Z)",
        text,
        re.MULTILINE | re.DOTALL,
    )
    assert found, "factory/CODEBASE.md has no 'Measured thresholds' heading"
    section = found.group(1)
    assert f"docs/quality/{doc.name}" in section
    assert _fmt(_report()["mentions"]["auto_accept"]["precision"]) in section


# --- criterion 8 --------------------------------------------------------------------------


def test_criterion_8_no_other_matcher_constant_moved() -> None:
    _doc("match_thresholds")
    moved = {
        name: _constant(name)
        for name, before in MAIN_OTHER_CONSTANTS.items()
        if _constant(name) != before
    }
    assert not moved, f"constants outside the --set allowlist changed: {moved}"
    assert mention_match.SOFT_SUBSET_SCORE == mention_match.AUTO_MATCH_NAME_SCORE - 1.0


def test_criterion_8_if_a_constant_changed_the_doc_shows_before_and_after() -> None:
    text = _thresholds_text()
    changed = _changed_constants()
    if not changed:
        assert not re.search(r"changed\s+from\s+`?-?[0-9]", text, re.IGNORECASE), (
            "no constant differs from main, but the doc says one changed"
        )
        return
    sets = tuple(f"{name}={MAIN_CONSTANTS[name]}" for name in changed)
    reports = {
        "before": _report_on(_json(MENTION_PAIRS), _json(PLACE_PAIRS), sets),
        "after": _report(),
    }
    for when, report in reports.items():
        auto = report["mentions"]["auto_accept"]
        expected = {
            f"{when}.mentions.auto_accept.tune.precision": _tune_precision(auto),
            f"{when}.mentions.auto_accept.holdout.precision": auto["holdout"]["precision"],
        }
        if any(name.startswith("cafe_match.") for name in changed):
            key = f"{when}.places.one_token.false_accept_rate"
            expected[key] = report["places"]["one_token"]["false_accept_rate"]
        for key, number in expected.items():
            value, _ = _measured(text, key)
            assert value == _fmt(number), f"{key}: doc {value}, measured {_fmt(number)}"
    # The constants are back at the committed values after the --set run.
    assert _changed_constants() == changed


# --- criterion 9 --------------------------------------------------------------------------


def _spotcheck() -> tuple[list[str], list[list[str]], str]:
    text = _doc("match_labels_spotcheck").read_text(encoding="utf-8")
    header, rows = spotcheck_table(text)
    for row in rows:
        assert len(row) == len(header), f"row has {len(row)} cells, header {len(header)}: {row}"
    return header, rows, text


def _column(header: list[str], name: str) -> int:
    assert header.count(name) == 1, f"the table needs exactly one `{name}` header cell: {header}"
    return header.index(name)


def test_criterion_9_spotcheck_lists_exactly_20_distinct_pairs_of_the_label_file() -> None:
    header, rows, _ = _spotcheck()
    by_id = {p["pair_id"]: p for p in _pairs(MENTION_PAIRS)}
    ids = [row[_column(header, "pair_id")].strip("`") for row in rows]
    assert len(ids) == 20, f"{len(ids)} rows"
    assert len(set(ids)) == 20, [i for i, n in Counter(ids).items() if n > 1]
    assert not [i for i in ids if i not in by_id], [i for i in ids if i not in by_id]


def test_criterion_9_spotcheck_has_at_least_8_auto_pairs_and_4_different() -> None:
    header, rows, _ = _spotcheck()
    by_id = {p["pair_id"]: p for p in _pairs(MENTION_PAIRS)}
    picked = [by_id[row[_column(header, "pair_id")].strip("`")] for row in rows]
    assert sum(1 for p in picked if p["stratum"] == "auto") >= 8
    available = sum(1 for p in by_id.values() if p["label"] == "different")
    assert sum(1 for p in picked if p["label"] == "different") >= min(4, available)


def test_criterion_9_spotcheck_label_and_evidence_equal_the_label_file() -> None:
    header, rows, _ = _spotcheck()
    by_id = {p["pair_id"]: p for p in _pairs(MENTION_PAIRS)}
    id_at, label_at = _column(header, "pair_id"), _column(header, "label")
    evidence_at = _column(header, "label_evidence")
    problems = []
    for row in rows:
        pair = by_id[row[id_at].strip("`")]
        if row[label_at].strip("`") != pair["label"]:
            problems.append(f"{pair['pair_id']}: label {row[label_at]!r} != {pair['label']!r}")
        if row[evidence_at] != collapse(pair["label_evidence"]):
            problems.append(f"{pair['pair_id']}: label_evidence differs from the file's")
    assert not problems, "\n".join(problems)


def test_criterion_9_spotcheck_rows_carry_the_mention_and_the_cafe() -> None:
    header, rows, _ = _spotcheck()
    by_id = {p["pair_id"]: p for p in _pairs(MENTION_PAIRS)}
    id_at = _column(header, "pair_id")
    problems = []
    for row in rows:
        pair = by_id[row[id_at].strip("`")]
        whole = " ".join(row)
        wanted = {
            "raw_name": pair["raw_name"],
            "document_url": pair["document_url"],
            "cafe name": pair["cafe"]["name"],
            "cafe address": pair["cafe"]["address"],
        }
        for what, value in wanted.items():
            if collapse(value) not in whole:
                problems.append(f"{pair['pair_id']}: {what} {value!r} is not in the row")
    assert not problems, "\n".join(problems)


def test_criterion_9_spotcheck_owner_column_is_empty_and_the_pass_rule_is_stated() -> None:
    header, rows, text = _spotcheck()
    owner = [i for i, cell in enumerate(header) if "owner agrees (y/n)" in cell]
    assert len(owner) == 1, header
    filled = [row for row in rows if _visible_length(row[owner[0]]) != 0]
    assert not filled, f"the owner column must be left empty: {filled[:3]}"
    assert len(rows) == 20
    assert re.search(r"at most\s+(2|two)\b", text, re.IGNORECASE), "pass rule: at most 2"


# --- criterion 11 -------------------------------------------------------------------------


def test_criterion_11_the_report_on_the_committed_files_runs_well_inside_30_seconds() -> None:
    mentions, places = _json(MENTION_PAIRS), _json(PLACE_PAIRS)
    started = time.monotonic()
    report = _report_on(mentions, places)
    assert time.monotonic() - started < 12, "one report run must stay far under the 30 s budget"
    assert report == _report(), "the same files and constants must give the same report"
