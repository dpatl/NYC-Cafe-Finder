"""Task 116 acceptance tests: the samplers and ``check`` (criteria 1 to 5).

The report, the overrides and the documentation (criteria 6 to 11) are in
``tests/test_task116_match_evaluate_report.py``. Fixtures are invented and live in
``tests/fixtures/match_eval/``; ``tests/match_eval_support.py`` holds the helpers.

Everything is driven through the command, in process:
``pipeline.matching.evaluate.main(argv) -> int`` (the repo's ``main`` convention; an
argparse ``SystemExit`` is read as its exit code). No function of
``pipeline.matching.evalset`` is named here, so its API stays the implementer's.

SHAPES THESE TESTS PIN DOWN THAT THE SPEC LEAVES OPEN (implement to these)

1. Mentions export (``sample-mentions --mentions``): a JSON array of objects, the
   ``pipeline.extract.rematch`` export plus three keys: ``id``, ``document_id``,
   ``document_url``, ``raw_name``, ``location_hint``, ``evidence``, ``cafe_id``,
   ``needs_review``, ``match_score``, ``match_reasons``, ``match_candidates``. A
   pair's ``borough`` and ``address_hint`` are ``match_reasons.hint.borough`` and
   ``.address_hint`` (as rematch reads them); ``mention_id`` is ``id``.
2. Cafes export (``--cafes``): an array of objects with ``id``, ``name``,
   ``address``, ``phone``, ``website``, ``latitude``, ``longitude``, ``borough``,
   ``match_exclude``. A mention pair's ``cafe`` is copied from it.
3. Places exports. ``sample-places`` takes no ``--cafes``, so each row carries its
   cafe:
   - ``--reviews``: array of ``{"review_id", "source", "source_id",
     "candidate_cafe_id", "status", "reasons": {"rule", ...}, "place": {name,
     address, phone, website, latitude, longitude, category, operating_status},
     "cafe": {id, name, address, phone, website, latitude, longitude, borough} |
     null}``. ``cafe`` is null exactly when ``candidate_cafe_id`` is.
   - ``--accepted``: array of ``{"source", "source_id", "cafe_id", "rule",
     "place": {...}, "cafe": {...}}`` (``rule`` may be null).
   A review pair's ``stored`` is ``{"kind": "review", "rule": reasons.rule,
   "review_id": review_id}``; an accepted pair's is ``{"kind": "accepted", "rule":
   <the row's rule>, "review_id": null}``. ``place`` and ``cafe`` are copied as given.
4. ``pair_id`` keeps the source id as written: ``osm:node/4412-c430``.
5. A new pair has ``label``, ``label_evidence`` and ``labeller`` all null. The file's
   ``seed`` is the ``--seed`` given.
6. The shortfall line (stdout or stderr) names the stratum and the number of pairs
   missing (quota minus pairs written), each as a whole word.
7. Exit 2 with no ``--out`` written (an existing file left as it was) for: a
   missing or unparseable input, an export that is not a JSON array, and a
   ``--quota`` / ``--min-one-token`` with an unknown name, a non-integer or a
   negative number.
8. ``check``: ``label_evidence`` and ``labeller`` are measured after stripping
   whitespace and in characters, not bytes (20 accented characters pass, 30 spaces
   do not). ``unsure`` and null need no evidence. A key that is present with a null
   value (``location_hint``, ``borough``, ``address_hint``, a place's ``phone``) is
   not a missing field; an absent key is. A label is one of the three exact
   lower-case strings or null; anything else (``"Same"``, ``""``, ``true``, ``1``)
   is unknown. Problems go to stdout or stderr. An unreadable file, invalid JSON or a
   file without a ``pairs`` list exits 1 or 2 (not pinned which).

Not pinned (left to the implementer): which row of a duplicate group is kept, which
stratum a key present in two strata lands in, the text of any message, ``--quota``
smaller than ``--min-one-token``, and ``--min-pairs`` across several files.

Kinds of case that do not apply: writes to a table (the task touches none; the
"same run twice" and "nothing half-written" cases are applied to the output file).
"""

from __future__ import annotations

import copy
import re
import socket
from collections import Counter
from pathlib import Path
from typing import Any

import pytest

from tests.match_eval_support import (
    ACCEPTED_EXPORT,
    ALL_QUOTA,
    CAFES,
    FORCING,
    MENTION_LABELS,
    MENTIONS_EXPORT,
    PLACE_LABELS,
    REVIEWS_EXPORT,
    STRATA,
    dedupe_key,
    expected_stratum,
    first_candidate,
    load,
    one_token,
    run,
    sweep_mentions,
    write,
)

MENTION_PAIR_KEYS = {
    "pair_id",
    "mention_id",
    "document_id",
    "document_url",
    "raw_name",
    "location_hint",
    "borough",
    "address_hint",
    "evidence",
    "forced_review",
    "cafe",
    "stored",
    "stratum",
    "split",
    "label",
    "label_evidence",
    "labeller",
}
PLACE_PAIR_KEYS = {
    "pair_id",
    "source",
    "source_id",
    "place",
    "cafe",
    "stored",
    "one_token",
    "split",
    "label",
    "label_evidence",
    "labeller",
}
SMALL_QUOTA = "auto=2,review_suggested=2,review_candidate=1"
PROTECTED_IDS = {9, 10, 22, 23}
ALL_PLACES = ("--quota", "review=500,accepted=500", "--min-one-token", "review=0,accepted=0")


@pytest.fixture(autouse=True)
def _offline(monkeypatch: pytest.MonkeyPatch) -> None:
    """No network and no Supabase settings: the command must need neither."""

    def _blocked(*_args: Any, **_kwargs: Any) -> Any:
        raise AssertionError("network access attempted in a test")

    monkeypatch.setattr(socket.socket, "connect", _blocked)
    monkeypatch.setattr(socket, "create_connection", _blocked)
    monkeypatch.delenv("SUPABASE_URL", raising=False)
    monkeypatch.delenv("SUPABASE_SERVICE_KEY", raising=False)


def _sample_mentions(
    out: Path, *extra: str, mentions: Path = MENTIONS_EXPORT, expect: int = 0
) -> Any:
    code = run(
        "sample-mentions", "--mentions", str(mentions), "--cafes", str(CAFES),
        "--out", str(out), *extra,
    )  # fmt: skip
    assert code == expect
    return load(out) if expect == 0 else None


def _sample_places(out: Path, *extra: str, expect: int = 0) -> Any:
    code = run(
        "sample-places", "--reviews", str(REVIEWS_EXPORT), "--accepted", str(ACCEPTED_EXPORT),
        "--out", str(out), *extra,
    )  # fmt: skip
    assert code == expect
    return load(out) if expect == 0 else None


def _by_stratum(pairs: list[dict[str, Any]], stratum: str) -> list[dict[str, Any]]:
    return [p for p in pairs if p["stratum"] == stratum]


def _word(text: str, word: str) -> bool:
    return re.search(rf"(?<![\w.]){re.escape(word)}(?![\w.])", text) is not None


# --- Criterion 1: deterministic, labels null, split set ---------------------------------


def test_criterion_1_same_seed_writes_byte_identical_files(tmp_path: Path) -> None:
    first = _sample_mentions(tmp_path / "a.json", "--seed", "11", "--quota", SMALL_QUOTA)
    _sample_mentions(tmp_path / "b.json", "--seed", "11", "--quota", SMALL_QUOTA)
    assert (tmp_path / "a.json").read_bytes() == (tmp_path / "b.json").read_bytes()
    assert set(first) >= {"description", "created", "seed", "pairs"}
    assert first["seed"] == 11
    assert len(first["pairs"]) == 5


def test_criterion_1_running_without_a_seed_is_deterministic_too(tmp_path: Path) -> None:
    _sample_mentions(tmp_path / "a.json", "--quota", SMALL_QUOTA)
    _sample_mentions(tmp_path / "b.json", "--quota", SMALL_QUOTA)
    assert (tmp_path / "a.json").read_bytes() == (tmp_path / "b.json").read_bytes()


def test_criterion_1_a_different_seed_gives_a_different_selection(tmp_path: Path) -> None:
    selections = set()
    for seed in range(8):
        data = _sample_mentions(
            tmp_path / f"s{seed}.json", "--seed", str(seed), "--quota", SMALL_QUOTA
        )
        selections.add(frozenset(p["pair_id"] for p in data["pairs"]))
    assert len(selections) > 1, "eight seeds all chose the same pairs"


def test_criterion_1_every_pair_has_a_null_label_and_a_split(tmp_path: Path) -> None:
    pairs = _sample_mentions(tmp_path / "a.json", "--seed", "3", "--quota", ALL_QUOTA)["pairs"]
    assert len(pairs) == 15
    for pair in pairs:
        assert set(pair) >= MENTION_PAIR_KEYS, pair["pair_id"]
        assert pair["label"] is None
        assert pair["label_evidence"] is None
        assert pair["labeller"] is None
        assert pair["split"] in ("tune", "holdout")
        assert pair["stratum"] in STRATA


def test_criterion_1_pair_fields_are_copied_from_the_exports(tmp_path: Path) -> None:
    pairs = {
        p["mention_id"]: p
        for p in _sample_mentions(tmp_path / "a.json", "--seed", "3", "--quota", ALL_QUOTA)["pairs"]
    }
    rows = {r["id"]: r for r in load(MENTIONS_EXPORT)}
    cafes = {c["id"]: c for c in load(CAFES)}
    for mention_id in (5, 12, 14, 17):
        pair, row = pairs[mention_id], rows[mention_id]
        cafe_id = pair["cafe"]["id"]
        assert pair["pair_id"] == f"m{mention_id}-c{cafe_id}"
        for key in ("document_id", "document_url", "raw_name", "location_hint", "evidence"):
            assert pair[key] == row[key], key
        assert pair["borough"] == row["match_reasons"]["hint"]["borough"]
        assert pair["address_hint"] == row["match_reasons"]["hint"]["address_hint"]
        assert pair["cafe"] == {k: cafes[cafe_id][k] for k in ("id", "name", "address", "borough")}
        assert pair["stored"] == {
            "rule": row["match_reasons"]["rule"],
            "needs_review": row["needs_review"],
            "cafe_id": row["cafe_id"],
        }
    assert pairs[5]["address_hint"] == "45 St Marks Pl"
    assert pairs[12]["borough"] == "Brooklyn" and pairs[12]["location_hint"] is None
    # Live data: an auto rule kept in review by the document body is a suggestion.
    assert pairs[14]["forced_review"] is True
    assert pairs[14]["stratum"] == "review_suggested"
    assert pairs[5]["forced_review"] is False and pairs[5]["stratum"] == "auto"
    assert pairs[17]["stratum"] == "review_candidate"


def test_spec_split_is_stable_when_pairs_are_added_and_follows_the_seed(tmp_path: Path) -> None:
    rows = sweep_mentions()
    whole = write(tmp_path / "whole.json", rows)
    half = write(tmp_path / "half.json", rows[: len(rows) // 2])
    args = ("--quota", ALL_QUOTA)

    def splits(source: Path, seed: str, name: str) -> dict[str, str]:
        data = _sample_mentions(tmp_path / name, "--seed", seed, *args, mentions=source)
        return {p["pair_id"]: p["split"] for p in data["pairs"]}

    big, small = splits(whole, "5", "w.json"), splits(half, "5", "h.json")
    shared = big.keys() & small.keys()
    assert len(shared) >= 30
    assert all(big[k] == small[k] for k in shared), "a split changed when pairs were added"
    share = Counter(big.values())["holdout"] / len(big)
    assert 0.3 <= share <= 0.7, f"holdout share {share:.2f} is not about half"
    other = splits(whole, "6", "w6.json")
    assert other.keys() == big.keys(), "with every pair taken the seed must not change the set"
    assert other != big, "the split ignores the seed"


# --- Criterion 2: strata, round-robin, protected rows, duplicates, candidates -----------


def test_criterion_2_two_auto_pairs_have_different_rules(tmp_path: Path) -> None:
    for seed in range(6):
        data = _sample_mentions(
            tmp_path / f"{seed}.json", "--seed", str(seed), "--quota", SMALL_QUOTA
        )
        pairs = data["pairs"]
        auto = _by_stratum(pairs, "auto")
        assert len(auto) == 2
        assert auto[0]["stored"]["rule"] != auto[1]["stored"]["rule"], f"seed {seed}"
        assert len(_by_stratum(pairs, "review_suggested")) == 2
        assert len(_by_stratum(pairs, "review_candidate")) == 1


def test_criterion_2_round_robin_takes_every_rule_before_a_second_of_any(tmp_path: Path) -> None:
    three = _sample_mentions(tmp_path / "3.json", "--seed", "1", "--quota", "auto=3")["pairs"]
    assert {p["stored"]["rule"] for p in _by_stratum(three, "auto")} == {
        "name_in_neighborhood",
        "address_match",
        "street_match",
    }
    # 5 name_in_neighborhood, 2 address_match and 1 street_match pairs are available.
    five = _sample_mentions(tmp_path / "5.json", "--seed", "1", "--quota", "auto=5")["pairs"]
    assert Counter(p["stored"]["rule"] for p in _by_stratum(five, "auto")) == {
        "name_in_neighborhood": 2,
        "address_match": 2,
        "street_match": 1,
    }
    suggested = _sample_mentions(
        tmp_path / "s.json", "--seed", "1", "--quota", "review_suggested=4"
    )["pairs"]
    assert {p["stored"]["rule"] for p in _by_stratum(suggested, "review_suggested")} == {
        "review_borough_only",
        "review_no_hint",
        "name_in_neighborhood",
        "review_ambiguous",
    }


def test_criterion_2_human_and_review_document_rows_are_never_sampled(tmp_path: Path) -> None:
    for seed in range(5):
        for quota in (SMALL_QUOTA, ALL_QUOTA):
            data = _sample_mentions(tmp_path / "p.json", "--seed", str(seed), "--quota", quota)
            for pair in data["pairs"]:
                assert pair["mention_id"] not in PROTECTED_IDS
                assert pair["stored"]["rule"] not in ("human", "review_document")


def test_criterion_2_same_name_hint_and_cafe_give_one_pair(tmp_path: Path) -> None:
    pairs = _sample_mentions(tmp_path / "a.json", "--seed", "2", "--quota", ALL_QUOTA)["pairs"]
    ids = [p["mention_id"] for p in pairs]
    # Same name in another case (ASCII, lower case, and accented), same hint, same cafe.
    for twins in ({1, 2}, {15, 16}, {24, 25}):
        assert len(twins & set(ids)) == 1, twins
    # Same name, another hint and cafe: two pairs.
    assert {5, 6} <= set(ids)
    keys = [dedupe_key(p["raw_name"], p["location_hint"], p["cafe"]["id"]) for p in pairs]
    assert len(keys) == len(set(keys))
    assert Counter(p["stratum"] for p in pairs) == {
        "auto": 8,
        "review_suggested": 4,
        "review_candidate": 3,
    }


def test_criterion_2_review_candidate_uses_the_first_non_legacy_candidate(tmp_path: Path) -> None:
    pairs = _sample_mentions(tmp_path / "a.json", "--seed", "2", "--quota", ALL_QUOTA)["pairs"]
    chosen = {p["mention_id"]: p for p in _by_stratum(pairs, "review_candidate")}
    # 17: legacy_link 112 listed first; 18: plain; 21: an entry with no cafe_id first.
    assert {m: p["cafe"]["id"] for m, p in chosen.items()} == {17: 106, 18: 113, 21: 108}
    assert chosen[17]["pair_id"] == "m17-c106"
    assert chosen[17]["stored"]["cafe_id"] is None
    # 19 has no candidates and 20 only a legacy_link: nothing to pair them with.
    assert not {19, 20} & {p["mention_id"] for p in pairs}


def test_criterion_2_sweep_over_a_large_export_keeps_every_sampling_rule(tmp_path: Path) -> None:
    rows = sweep_mentions()
    by_id = {r["id"]: r for r in rows}
    cafes = {c["id"]: c for c in load(CAFES)}
    source = write(tmp_path / "sweep.json", rows)
    eligible: set[tuple[str, str | None, int]] = set()
    for row in rows:
        expected = expected_stratum(row)
        if expected is not None:
            eligible.add(dedupe_key(row["raw_name"], row["location_hint"], expected[1]))
    assert len(eligible) >= 100
    # Rules certain to survive de-duplication: some key is held only by rows of that
    # stratum and rule (which row of a duplicate group is kept is not pinned).
    holders: dict[tuple[str, str | None, int], set[tuple[str, str]]] = {}
    for row in rows:
        expected = expected_stratum(row)
        if expected is not None:
            key = dedupe_key(row["raw_name"], row["location_hint"], expected[1])
            holders.setdefault(key, set()).add((expected[0], row["match_reasons"]["rule"]))
    sure: dict[str, set[str]] = {s: set() for s in STRATA}
    for held in holders.values():
        if len(held) == 1:
            stratum, rule = next(iter(held))
            sure[stratum].add(rule)
    assert all(len(rules) >= 3 for rules in sure.values()), sure

    for quota, complete in ((ALL_QUOTA, True), (None, False)):
        args = ("--seed", "9") if quota is None else ("--seed", "9", "--quota", quota)
        pairs = _sample_mentions(tmp_path / "out.json", *args, mentions=source)["pairs"]
        keys = set()
        for pair in pairs:
            row = by_id[pair["mention_id"]]
            expected = expected_stratum(row)
            assert expected is not None, f"{pair['pair_id']}: protected or unpairable row sampled"
            stratum, cafe_id = expected
            assert pair["stratum"] == stratum, pair["pair_id"]
            assert pair["cafe"]["id"] == cafe_id, pair["pair_id"]
            assert pair["cafe"]["name"] == cafes[cafe_id]["name"]
            assert pair["pair_id"] == f"m{row['id']}-c{cafe_id}"
            if stratum == "review_candidate":
                assert cafe_id == first_candidate(row)
            assert pair["forced_review"] is any(k in row["match_reasons"] for k in FORCING)
            assert pair["label"] is None and pair["split"] in ("tune", "holdout")
            keys.add(dedupe_key(pair["raw_name"], pair["location_hint"], cafe_id))
        assert len(keys) == len(pairs), "two pairs share a name, hint and cafe"
        assert len({p["pair_id"] for p in pairs}) == len(pairs)
        if complete:
            assert keys == eligible, "a pair that should be sampled is missing"
        else:
            counts = Counter(p["stratum"] for p in pairs)
            assert counts["auto"] <= 110
            assert counts["review_suggested"] <= 60
            assert counts["review_candidate"] <= 40
            for stratum in STRATA:
                got = {p["stored"]["rule"] for p in pairs if p["stratum"] == stratum}
                assert got >= sure[stratum], f"{stratum}: a stored rule is not represented"
    assert run("check", str(tmp_path / "out.json")) == 0


# --- Criterion 3: shortfall -------------------------------------------------------------


def test_criterion_3_a_short_stratum_gives_all_it_has_and_prints_the_shortfall(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    capsys.readouterr()
    data = _sample_mentions(
        tmp_path / "a.json", "--seed", "4",
        "--quota", "auto=11,review_suggested=4,review_candidate=8",
    )  # fmt: skip
    captured = capsys.readouterr()
    printed = captured.out + captured.err
    counts = Counter(p["stratum"] for p in data["pairs"])
    assert counts == {"auto": 8, "review_suggested": 4, "review_candidate": 3}
    lines = printed.splitlines()
    assert any(_word(line, "auto") and _word(line, "3") for line in lines), printed
    assert any(_word(line, "review_candidate") and _word(line, "5") for line in lines), printed


def test_criterion_3_default_quotas_on_a_small_export_exit_0(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    capsys.readouterr()
    data = _sample_mentions(tmp_path / "a.json", "--seed", "4")
    captured = capsys.readouterr()
    printed = captured.out + captured.err
    assert len(data["pairs"]) == 15
    for stratum, missing in (
        ("auto", "102"),
        ("review_suggested", "56"),
        ("review_candidate", "37"),
    ):
        assert any(_word(line, stratum) and _word(line, missing) for line in printed.splitlines())


@pytest.mark.parametrize("quota", ["bogus=1", "auto=x", "auto=-1", "auto", "auto=1.5", "=3"])
def test_spec_a_bad_quota_exits_2_and_writes_nothing(tmp_path: Path, quota: str) -> None:
    _sample_mentions(tmp_path / "a.json", "--quota", quota, expect=2)
    assert not (tmp_path / "a.json").exists()


@pytest.mark.parametrize("content", [None, "{not json", '{"rows": []}', '"text"'])
def test_spec_a_bad_mentions_export_exits_2_and_leaves_the_output_alone(
    tmp_path: Path, content: str | None
) -> None:
    source = tmp_path / "mentions.json"
    if content is not None:
        source.write_text(content, encoding="utf-8")
    out = tmp_path / "labels.json"
    _sample_mentions(out, mentions=source, expect=2)
    assert not out.exists()
    out.write_text("labelled by hand", encoding="utf-8")
    _sample_mentions(out, mentions=source, expect=2)
    assert out.read_text(encoding="utf-8") == "labelled by hand"


def test_spec_an_empty_export_gives_an_empty_well_formed_file(tmp_path: Path) -> None:
    source = write(tmp_path / "none.json", [])
    data = _sample_mentions(tmp_path / "a.json", mentions=source)
    assert data["pairs"] == []
    assert run("check", str(tmp_path / "a.json")) == 0


# --- Criterion 4: sample-places ---------------------------------------------------------


def test_criterion_4_min_one_token_is_met_from_five_one_token_reviews(tmp_path: Path) -> None:
    reviews = [r for r in load(REVIEWS_EXPORT) if r["cafe"] is not None]
    available = sum(one_token(r["place"]["name"], r["cafe"]["name"]) for r in reviews)
    assert (available, len(reviews)) == (5, 26), "fixture drifted"
    for seed in range(8):
        pairs = _sample_places(
            tmp_path / "p.json", "--seed", str(seed),
            "--quota", "review=6,accepted=2", "--min-one-token", "review=3,accepted=0",
        )["pairs"]  # fmt: skip
        review = [p for p in pairs if p["stored"]["kind"] == "review"]
        assert len(review) == 6, f"seed {seed}: the quota still holds"
        assert sum(p["one_token"] is True for p in review) >= 3, f"seed {seed}"
        assert len([p for p in pairs if p["stored"]["kind"] == "accepted"]) == 2


def test_criterion_4_min_one_token_above_what_exists_takes_them_all(tmp_path: Path) -> None:
    pairs = _sample_places(
        tmp_path / "p.json", "--seed", "1",
        "--quota", "review=12,accepted=6", "--min-one-token", "review=9,accepted=9",
    )["pairs"]  # fmt: skip
    review = [p for p in pairs if p["stored"]["kind"] == "review"]
    accepted = [p for p in pairs if p["stored"]["kind"] == "accepted"]
    assert sum(p["one_token"] for p in review) == 5
    assert sum(p["one_token"] for p in accepted) == 4
    assert len(review) == 12 and len(accepted) == 6


def test_criterion_4_one_token_follows_normalize_name(tmp_path: Path) -> None:
    pairs = _sample_places(tmp_path / "p.json", "--seed", "1", *ALL_PLACES)["pairs"]
    assert len(pairs) == 26 + 12
    for pair in pairs:
        expected = one_token(pair["place"]["name"], pair["cafe"]["name"])
        assert pair["one_token"] is expected, (pair["place"]["name"], pair["cafe"]["name"])
    by_names = {(p["place"]["name"], p["cafe"]["name"]): p for p in pairs}
    starbucks = by_names[("Starbucks", "STARBUCKS COFFEE")]
    assert starbucks["one_token"] is one_token("Starbucks", "STARBUCKS COFFEE")
    # Odd names the live tables hold forms of: an emoji, a zero-width space, a curly
    # apostrophe, accents, a hyphen, and a name of stop words only. Each follows the
    # function, whatever it says.
    odd = [("☕", "MOON CUP CAFE"), ("Sey\u200b Roast", "SEY ROAST"), ("Joe’s", "JOES COFFEE NYC")]
    odd += [("Café Olé", "CAFE OLE"), ("B-Cup", "B CUP"), ("The Coffee", "THE COFFEE SHOP")]
    odd += [("Fable Room", "FABLE")]
    for names in odd:
        assert by_names[names]["one_token"] is one_token(*names), names


def test_criterion_4_a_review_without_a_candidate_cafe_is_never_sampled(tmp_path: Path) -> None:
    no_candidate = {r["source_id"] for r in load(REVIEWS_EXPORT) if r["candidate_cafe_id"] is None}
    assert len(no_candidate) == 3
    for seed in range(4):
        for extra in (ALL_PLACES, ("--quota", "review=4,accepted=1")):
            pairs = _sample_places(tmp_path / "p.json", "--seed", str(seed), *extra)["pairs"]
            assert not no_candidate & {p["source_id"] for p in pairs}
            assert all(p["cafe"] is not None for p in pairs)


def test_criterion_4_place_pair_shape_and_ids(tmp_path: Path) -> None:
    pairs = _sample_places(tmp_path / "p.json", "--seed", "1", *ALL_PLACES)["pairs"]
    reviews = {(r["source"], r["source_id"]): r for r in load(REVIEWS_EXPORT)}
    accepted = {(r["source"], r["source_id"]): r for r in load(ACCEPTED_EXPORT)}
    assert len({p["pair_id"] for p in pairs}) == len(pairs)
    for pair in pairs:
        assert set(pair) >= PLACE_PAIR_KEYS
        key = (pair["source"], pair["source_id"])
        assert pair["pair_id"] == f"{pair['source']}:{pair['source_id']}-c{pair['cafe']['id']}"
        assert pair["label"] is None and pair["label_evidence"] is None
        assert pair["labeller"] is None
        assert pair["split"] in ("tune", "holdout")
        if pair["stored"]["kind"] == "review":
            row = reviews[key]
            assert pair["stored"] == {
                "kind": "review",
                "rule": row["reasons"]["rule"],
                "review_id": row["review_id"],
            }
        else:
            row = accepted[key]
            assert pair["stored"]["kind"] == "accepted"
            assert pair["stored"]["review_id"] is None
        assert pair["place"] == row["place"]
        assert pair["cafe"] == row["cafe"]
    assert "osm:node/4412-c430" in {p["pair_id"] for p in pairs}


def test_criterion_4_sample_places_is_deterministic_and_round_robins_rules(tmp_path: Path) -> None:
    args = ("--quota", "review=4,accepted=3", "--min-one-token", "review=0,accepted=0")
    first = _sample_places(tmp_path / "a.json", "--seed", "21", *args)
    _sample_places(tmp_path / "b.json", "--seed", "21", *args)
    assert (tmp_path / "a.json").read_bytes() == (tmp_path / "b.json").read_bytes()
    assert first["seed"] == 21
    review = [p for p in first["pairs"] if p["stored"]["kind"] == "review"]
    assert {p["stored"]["rule"] for p in review} == {
        "review_name_distance",
        "review_address",
        "review_phone_distance",
        "review_ambiguous_accept",
    }
    selections = set()
    for seed in range(8):
        data = _sample_places(tmp_path / "s.json", "--seed", str(seed), *args)
        selections.add(frozenset(p["pair_id"] for p in data["pairs"]))
    assert len(selections) > 1
    assert run("check", str(tmp_path / "a.json")) == 0


@pytest.mark.parametrize(
    "flags",
    [("--quota", "auto=3"), ("--min-one-token", "review=x"), ("--min-one-token", "accepted=-2")],
)
def test_spec_sample_places_bad_numbers_exit_2_and_write_nothing(
    tmp_path: Path, flags: tuple[str, str]
) -> None:
    _sample_places(tmp_path / "p.json", *flags, expect=2)
    assert not (tmp_path / "p.json").exists()


# --- Criterion 5: check -----------------------------------------------------------------


def _labels(tmp_path: Path, pairs: list[Any], name: str = "labels.json") -> str:
    data = {"description": "test", "created": "2026-12-08", "seed": 7, "pairs": pairs}
    return str(write(tmp_path / name, data))


def _mention_pairs() -> list[dict[str, Any]]:
    pairs: list[dict[str, Any]] = copy.deepcopy(load(MENTION_LABELS)["pairs"])
    return pairs


def _check(capsys: pytest.CaptureFixture[str], *argv: str) -> tuple[int, str]:
    capsys.readouterr()
    code = run("check", *argv)
    captured = capsys.readouterr()
    return code, captured.out + captured.err


def test_criterion_5_check_exits_0_on_valid_files_and_changes_nothing(
    capsys: pytest.CaptureFixture[str],
) -> None:
    before = MENTION_LABELS.read_bytes(), PLACE_LABELS.read_bytes()
    assert _check(capsys, str(MENTION_LABELS))[0] == 0
    assert _check(capsys, str(MENTION_LABELS), str(PLACE_LABELS))[0] == 0
    assert _check(capsys, str(PLACE_LABELS), "--require-labels", "--min-pairs", "6")[0] == 0
    assert (MENTION_LABELS.read_bytes(), PLACE_LABELS.read_bytes()) == before


def _duplicate(pairs: list[dict[str, Any]]) -> str:
    pairs.append(copy.deepcopy(pairs[2]))
    return str(pairs[2]["pair_id"])


def _maybe(pairs: list[dict[str, Any]]) -> str:
    pairs[1]["label"] = "maybe"
    return str(pairs[1]["pair_id"])


def _short_evidence(pairs: list[dict[str, Any]]) -> str:
    pairs[0]["label_evidence"] = "seen!"
    return str(pairs[0]["pair_id"])


def _empty_labeller(pairs: list[dict[str, Any]]) -> str:
    assert pairs[3]["label"] == "different"
    pairs[3]["labeller"] = ""
    return str(pairs[3]["pair_id"])


PROBLEMS = {
    "duplicate id": _duplicate,
    "label maybe": _maybe,
    "same with 5-character evidence": _short_evidence,
    "different with empty labeller": _empty_labeller,
}


@pytest.mark.parametrize("problem", sorted(PROBLEMS))
def test_criterion_5_check_exits_1_naming_the_pair(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], problem: str
) -> None:
    pairs = _mention_pairs()
    pair_id = PROBLEMS[problem](pairs)
    code, printed = _check(capsys, _labels(tmp_path, pairs))
    assert code == 1
    assert pair_id in printed


def test_criterion_5_check_lists_every_problem_not_only_the_first(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    pairs = _mention_pairs()
    named = {make(pairs) for make in (_maybe, _short_evidence, _empty_labeller, _duplicate)}
    assert len(named) == 4
    code, printed = _check(capsys, _labels(tmp_path, pairs))
    assert code == 1
    for pair_id in named:
        assert pair_id in printed
    # A problem in the second file is found too.
    bad = _mention_pairs()
    bad_id = _maybe(bad)
    code, printed = _check(capsys, str(PLACE_LABELS), _labels(tmp_path, bad, "second.json"))
    assert code == 1 and bad_id in printed


@pytest.mark.parametrize(
    ("evidence", "labeller", "expected"),
    [
        ("x" * 20, "factory-test", 0),
        ("x" * 19, "factory-test", 1),
        ("é" * 20, "factory-test", 0),
        ("é" * 19, "factory-test", 1),
        (" " * 30, "factory-test", 1),
        ("x" * 19 + "    ", "factory-test", 1),
        ("", "factory-test", 1),
        (None, "factory-test", 1),
        ("x" * 40, None, 1),
        ("x" * 40, "   ", 1),
    ],
)
def test_criterion_5_evidence_and_labeller_boundaries(
    tmp_path: Path,
    capsys: pytest.CaptureFixture[str],
    evidence: str | None,
    labeller: str | None,
    expected: int,
) -> None:
    for label in ("same", "different"):
        pairs = _mention_pairs()
        pairs[0].update(label=label, label_evidence=evidence, labeller=labeller)
        code, printed = _check(capsys, _labels(tmp_path, pairs))
        assert code == expected, (label, evidence, labeller)
        if expected:
            assert pairs[0]["pair_id"] in printed


@pytest.mark.parametrize("label", ["maybe", "Same", "SAME", " same", "", "yes", True, 1, ["same"]])
def test_criterion_5_only_the_three_exact_labels_or_null_are_known(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], label: Any
) -> None:
    pairs = _mention_pairs()
    pairs[4]["label"] = label
    code, printed = _check(capsys, _labels(tmp_path, pairs))
    assert code == 1
    assert pairs[4]["pair_id"] in printed


def test_criterion_5_unsure_and_null_need_no_evidence_and_null_hints_are_not_missing(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    pairs = _mention_pairs()
    pairs[0].update(label="unsure", label_evidence=None, labeller=None)
    pairs[1].update(label=None, label_evidence=None, labeller=None)
    pairs[2].update(location_hint=None, borough=None, address_hint=None)
    assert _check(capsys, _labels(tmp_path, pairs))[0] == 0
    places: list[dict[str, Any]] = copy.deepcopy(load(PLACE_LABELS)["pairs"])
    places[0]["place"].update(phone=None, website=None, address=None)
    places[0]["stored"].update(rule=None, review_id=None)
    assert _check(capsys, _labels(tmp_path, places, "places.json"))[0] == 0


@pytest.mark.parametrize(
    ("fixture", "field"),
    [
        ("mention", "raw_name"),
        ("mention", "mention_id"),
        ("mention", "cafe"),
        ("mention", "split"),
        ("mention", "label"),
        ("mention", "forced_review"),
        ("place", "place"),
        ("place", "source_id"),
        ("place", "one_token"),
        ("place", "cafe"),
    ],
)
def test_criterion_5_a_missing_required_field_exits_1_naming_the_pair(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], fixture: str, field: str
) -> None:
    source = MENTION_LABELS if fixture == "mention" else PLACE_LABELS
    pairs: list[dict[str, Any]] = copy.deepcopy(load(source)["pairs"])
    del pairs[1][field]
    code, printed = _check(capsys, _labels(tmp_path, pairs))
    assert code == 1
    assert pairs[1]["pair_id"] in printed


def test_criterion_5_a_pair_without_a_pair_id_or_not_an_object_fails(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    pairs = _mention_pairs()
    del pairs[0]["pair_id"]
    assert _check(capsys, _labels(tmp_path, pairs))[0] == 1
    assert _check(capsys, _labels(tmp_path, [*_mention_pairs(), "m1-c101"]))[0] == 1


def test_criterion_5_require_labels_fails_on_a_null_label(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    pairs = _mention_pairs()
    pairs[5].update(label=None, label_evidence=None, labeller=None)
    path = _labels(tmp_path, pairs)
    assert _check(capsys, path)[0] == 0
    code, printed = _check(capsys, path, "--require-labels")
    assert code == 1
    assert pairs[5]["pair_id"] in printed
    # ``unsure`` is a label: it satisfies --require-labels.
    pairs[5]["label"] = "unsure"
    assert _check(capsys, _labels(tmp_path, pairs), "--require-labels")[0] == 0


def test_criterion_5_min_pairs_counts_only_same_and_different(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    pairs = _mention_pairs()
    for pair in pairs[2:5]:
        pair.update(label="unsure")
    pairs[5].update(label=None, label_evidence=None, labeller=None)
    assert Counter(p["label"] for p in pairs) == {"same": 2, "unsure": 3, None: 1}
    path = _labels(tmp_path, pairs)
    assert _check(capsys, path, "--min-pairs", "3")[0] == 1
    assert _check(capsys, path, "--min-pairs", "2")[0] == 0
    assert _check(capsys, path)[0] == 0
    empty = _labels(tmp_path, [], "empty.json")
    assert _check(capsys, empty)[0] == 0
    assert _check(capsys, empty, "--min-pairs", "1")[0] == 1


@pytest.mark.parametrize(
    "content", [None, "{not json", "[]", '{"description": "no pairs"}', '{"pairs": {}}']
)
def test_criterion_5_an_unreadable_label_file_does_not_pass(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], content: str | None
) -> None:
    path = tmp_path / "labels.json"
    if content is not None:
        path.write_text(content, encoding="utf-8")
    assert _check(capsys, str(path))[0] in (1, 2)
    assert _check(capsys, str(MENTION_LABELS), str(path))[0] in (1, 2)


def test_criterion_5_a_fresh_sample_is_well_formed_but_unlabelled(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    _sample_mentions(tmp_path / "m.json", "--seed", "1", "--quota", ALL_QUOTA)
    _sample_places(tmp_path / "p.json", "--seed", "1", *ALL_PLACES)
    files = (str(tmp_path / "m.json"), str(tmp_path / "p.json"))
    assert _check(capsys, *files)[0] == 0
    assert _check(capsys, *files, "--require-labels")[0] == 1
    assert _check(capsys, *files, "--min-pairs", "1")[0] == 1
