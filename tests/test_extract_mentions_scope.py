"""Acceptance tests for task 51: shared hook evidence, nearest venue name, ``scope``.

From the task 36 no-go (docs/quality/2026-11-29_pilot_quality.md, change 1): TikTok
list hooks ("cafes in nyc where you can work all day") were stored as evidence for
every pinned venue. ``pipeline.extract.mentions.validate`` must now:

1. In a document with more than one mention, reject an attribute whose normalised
   evidence is used by 2 or more mentions of that document, reason
   ``shared_evidence``, unless the attribute carries ``scope: "list"`` and the quote
   contains a list word (these, all, each, every, both, those) as a whole word.
2. Require that the venue name nearest to the evidence in the body is the
   mention's own name (this replaces the ``NEAR_CAFE_CHARS = 400`` window, which
   spans a whole caption), else ``evidence_not_near_cafe``. Skipped for
   ``scope: "list"``.
3. Accept an optional per-attribute ``scope``: ``"venue"`` (the default) or
   ``"list"``; any other value rejects that attribute.

Assumptions the implementer has not pinned yet, kept loose on purpose:

- An attribute still produces one error. When its evidence is shared it is
  reported as ``shared_evidence`` even if it is also not nearest its own name.
- The error code for a bad ``scope`` is not fixed; the test only requires that the
  attribute is rejected with an error naming it, and that siblings survive.
- A kept list-scoped attribute keeps ``"scope": "list"`` in
  ``ValidMention.attributes`` and in the ``cafe_mentions`` row attributes, so the
  front end can weight it below a venue-specific statement.

Captions are invented, shaped like the pilot TikTok posts (hook line, list
sentence, pin lines); venue names are fictional and there are no usernames.
"""

from __future__ import annotations

from collections.abc import Iterable, Mapping
from typing import Any

import pytest

from pipeline.extract.load import build_mention_rows
from pipeline.extract.mentions import validate
from pipeline.extract.vocab import VOCAB_VERSION
from pipeline.matching.cafe_match import ExistingCafe

SHARED = "shared_evidence"
NOT_NEAR = "evidence_not_near_cafe"

# Doc 3 shape: hook, a supporting list sentence, four pins, hashtags.
DOC3_URL = "https://www.tiktok.com/@creator/photo/7000000000000000003"
DOC3_HOOK = "cafes in nyc where you can work all day"
DOC3_LIST = (
    "saved these laptop spots for the winter, they have back tables and crowds that are "
    "mostly on macbooks"
)
DOC3_BODY = (
    "cafes in nyc where you can work all day ☕💻\n"
    "saved these laptop spots for the winter, they have back tables and crowds that are "
    "mostly on macbooks\n"
    "📍 Fernhollow Coffee (lower east side) the pistachio latte is unreal\n"
    "📍 Tidewater Espresso Bar (soho) huge windows and a long bar\n"
    "📍 Little Orbit Cafe (gowanus) quiet after 2pm\n"
    "📍 Quill & Saucer (nolita) get the cardamom bun\n"
    "#nyccafes #workfromcafe #laptopfriendly"
)
DOC3_PINS = ("Fernhollow Coffee", "Tidewater Espresso Bar", "Little Orbit Cafe", "Quill & Saucer")

# Doc 1 shape: an after-10pm hook and three pins, each with its own claim.
LATE_URL = "https://www.tiktok.com/@creator/photo/7000000000000000001"
LATE_HOOK = "where to work in nyc after 10pm without a bar tab"
LATE_BODY = (
    "where to work in nyc after 10pm without a bar tab 🌙\n"
    "📍 Lamplight Lane Coffee — open til 3am, back booths are huge\n"
    "📍 Moth & Kettle — free wifi until 2am, bring a charger\n"
    "📍 Paper Lantern Cafe — zero-proof cocktails and a long communal table\n"
    "save this for your next late night"
)
LATE_PINS = ("Lamplight Lane Coffee", "Moth & Kettle", "Paper Lantern Cafe")

# A list sentence after the pins, so it is nearest to the last pin only.
NIGHT_URL = "https://www.tiktok.com/@creator/photo/7000000000000000004"
NIGHT_LIST = "every one of these stays open past midnight on weekends"
NIGHT_BODY = (
    "study spots in brooklyn for night owls 🦉\n"
    "📍 Hollow Pine Coffee — oat cortado + a window seat\n"
    "📍 Saltbox Study Cafe — small tables, strong wifi in the back room\n"
    "📍 Driftwood Reading Room — the matcha tiramisu is a must\n"
    "every one of these stays open past midnight on weekends"
)
NIGHT_PINS = ("Hollow Pine Coffee", "Saltbox Study Cafe", "Driftwood Reading Room")

# Reddit comment shape: an inline list closed by "All those are ...".
REDDIT_URL = "https://www.reddit.com/r/nyc/comments/abc123/quiet_cafes/def456"
REDDIT_LIST = "All those are where I go for quieter vibes"
REDDIT_BODY = (
    "For quiet work I rotate between Bramble Street Coffee, Ninth Hour Cafe and "
    "Oakhaven Roasters. All those are where I go for quieter vibes, and Ninth Hour Cafe "
    "has the best cold brew."
)
REDDIT_PINS = ("Bramble Street Coffee", "Ninth Hour Cafe", "Oakhaven Roasters")

# Two pins under a hook with a curly apostrophe.
CURLY_URL = "https://www.tiktok.com/@creator/photo/7000000000000000005"
CURLY_BODY = (
    "two west village spots i can’t stop going to\n"
    "📍 Juniper Row Coffee — window bar\n"
    "📍 Gilded Fig Cafe — garden out back"
)

# A single-venue post: there the headline is about that venue.
SOLO_URL = "https://www.tiktok.com/@creator/photo/7000000000000000006"
SOLO_HOOK = "the cafe in nyc where you can actually work all day"
SOLO_BODY = "the cafe in nyc where you can actually work all day 💻\n📍 Wren & Ladle Coffee"

BODIES = {
    DOC3_URL: DOC3_BODY,
    LATE_URL: LATE_BODY,
    NIGHT_URL: NIGHT_BODY,
    REDDIT_URL: REDDIT_BODY,
    CURLY_URL: CURLY_BODY,
    SOLO_URL: SOLO_BODY,
}


def attr(value: object, evidence: str, scope: object = None) -> dict[str, object]:
    entry: dict[str, object] = {"value": value, "evidence": evidence}
    if scope is not None:
        entry["scope"] = scope
    return entry


def mention(cafe_name: str, attributes: Mapping[str, object]) -> dict[str, object]:
    return {
        "cafe_name": cafe_name,
        "location_hint": None,
        "borough": None,
        "address_hint": None,
        "sentiment": "positive",
        "attributes": dict(attributes),
    }


def doc(url: str, *mentions: dict[str, object]) -> dict[str, object]:
    return {"document_url": url, "mentions": list(mentions)}


def file_of(*documents: dict[str, object]) -> dict[str, object]:
    return {
        "vocab_version": VOCAB_VERSION,
        "extractor_version": "agent-test-v1",
        "documents": list(documents),
    }


def run(*documents: dict[str, object], bodies: Mapping[str, str] | None = None) -> Any:
    return validate(file_of(*documents), dict(BODIES if bodies is None else bodies))


def kept(report: Any) -> dict[tuple[str, str], set[str]]:
    """``(document_url, cafe_name) -> kept attribute names``."""
    return {(m.document_url, m.cafe_name): set(m.attributes) for m in report.valid_mentions}


def errors_for(report: Any, url: str, index: int, attribute: str) -> list[str]:
    return [
        e.reason
        for e in report.errors
        if e.document_url == url and e.mention_index == index and e.attribute == attribute
    ]


def all_reasons(errors: Iterable[Any]) -> list[str]:
    return [e.reason for e in errors]


def own(pins: tuple[str, ...], name: str, value: object, evidence: str, **kw: object) -> Any:
    """One mention per pin, every one quoting ``evidence`` for attribute ``name``."""
    return [mention(pin, {name: attr(value, evidence, kw.get("scope"))}) for pin in pins]


# --- Criterion 1: shared hook evidence is rejected with reason shared_evidence -----


def test_task51_criterion_1_hook_shared_by_every_pin_is_shared_evidence() -> None:
    report = run(doc(DOC3_URL, *own(DOC3_PINS, "laptop_friendly", "yes", DOC3_HOOK)))
    for index in range(len(DOC3_PINS)):
        assert errors_for(report, DOC3_URL, index, "laptop_friendly") == [SHARED]
    assert report.valid_mentions == []


def test_task51_criterion_1_shared_hook_reported_as_shared_even_when_far_from_the_pin() -> None:
    """The after-10pm hook is nearest the first pin only; all three get shared_evidence."""
    report = run(doc(LATE_URL, *own(LATE_PINS, "open_late", True, LATE_HOOK)))
    for index in range(len(LATE_PINS)):
        assert errors_for(report, LATE_URL, index, "open_late") == [SHARED]
    assert report.valid_mentions == []


def test_task51_criterion_1_two_of_three_pins_sharing_is_enough() -> None:
    report = run(
        doc(
            LATE_URL,
            mention(LATE_PINS[0], {"open_late": attr(True, LATE_HOOK)}),
            mention(LATE_PINS[1], {"open_late": attr(True, LATE_HOOK)}),
            mention(
                LATE_PINS[2], {"seating_types": attr(["communal_table"], "a long communal table")}
            ),
        )
    )
    assert errors_for(report, LATE_URL, 0, "open_late") == [SHARED]
    assert errors_for(report, LATE_URL, 1, "open_late") == [SHARED]
    assert kept(report) == {(LATE_URL, LATE_PINS[2]): {"seating_types"}}


def test_task51_criterion_1_shared_rejection_keeps_the_mentions_own_attributes() -> None:
    report = run(
        doc(
            LATE_URL,
            mention(
                LATE_PINS[0],
                {"open_late": attr(True, LATE_HOOK), "closes": attr("27:00", "open til 3am")},
            ),
            mention(
                LATE_PINS[1],
                {
                    "open_late": attr(True, LATE_HOOK),
                    "wifi": attr("available", "free wifi until 2am"),
                },
            ),
        )
    )
    assert all_reasons(report.errors) == [SHARED, SHARED]
    assert kept(report) == {
        (LATE_URL, LATE_PINS[0]): {"closes"},
        (LATE_URL, LATE_PINS[1]): {"wifi"},
    }


def test_task51_criterion_1_sharing_is_judged_on_normalised_evidence() -> None:
    """A curly and a straight apostrophe are the same quote."""
    report = run(
        doc(
            CURLY_URL,
            mention(
                "Juniper Row Coffee",
                {"laptop_friendly": attr("yes", "spots i can’t stop going to")},
            ),
            mention(
                "Gilded Fig Cafe", {"laptop_friendly": attr("yes", "spots i can't stop going to")}
            ),
        )
    )
    assert errors_for(report, CURLY_URL, 0, "laptop_friendly") == [SHARED]
    assert errors_for(report, CURLY_URL, 1, "laptop_friendly") == [SHARED]


def test_task51_criterion_1_list_scope_without_a_list_word_is_still_shared_evidence() -> None:
    report = run(doc(LATE_URL, *own(LATE_PINS, "open_late", True, LATE_HOOK, scope="list")))
    for index in range(len(LATE_PINS)):
        assert errors_for(report, LATE_URL, index, "open_late") == [SHARED]


def test_task51_criterion_1_list_word_without_list_scope_is_still_shared_evidence() -> None:
    report = run(doc(NIGHT_URL, *own(NIGHT_PINS, "open_late", True, NIGHT_LIST)))
    for index in range(len(NIGHT_PINS)):
        assert errors_for(report, NIGHT_URL, index, "open_late") == [SHARED]


def test_task51_criterion_1_list_word_must_be_a_whole_word() -> None:
    """``small`` contains ``all`` but is not the list word."""
    quote = "small tables, strong wifi in the back room"
    report = run(doc(NIGHT_URL, *own(NIGHT_PINS[:2], "wifi", "good", quote, scope="list")))
    assert errors_for(report, NIGHT_URL, 0, "wifi") == [SHARED]
    assert errors_for(report, NIGHT_URL, 1, "wifi") == [SHARED]


def test_task51_criterion_1_one_mention_quoting_once_for_two_attributes_is_not_shared() -> None:
    quote = "free wifi until 2am, bring a charger"
    report = run(
        doc(
            LATE_URL,
            mention(LATE_PINS[0], {"closes": attr("27:00", "open til 3am")}),
            mention(
                LATE_PINS[1], {"wifi": attr("available", quote), "open_late": attr(True, quote)}
            ),
        )
    )
    assert report.errors == []
    assert kept(report)[(LATE_URL, LATE_PINS[1])] == {"wifi", "open_late"}


def test_task51_criterion_1_same_quote_in_two_documents_is_not_shared() -> None:
    other_url = LATE_URL + "?copy=1"
    bodies = {**BODIES, other_url: LATE_BODY}
    report = run(
        doc(
            LATE_URL,
            mention(LATE_PINS[0], {"closes": attr("27:00", "open til 3am")}),
            mention(LATE_PINS[1], {"wifi": attr("available", "free wifi until 2am")}),
        ),
        doc(
            other_url,
            mention(LATE_PINS[0], {"closes": attr("27:00", "open til 3am")}),
            mention(LATE_PINS[1], {"wifi": attr("available", "free wifi until 2am")}),
        ),
        bodies=bodies,
    )
    assert report.errors == []
    assert len(report.valid_mentions) == 4


# --- Criterion 2: a scoped list claim with a list word passes ----------------------


def test_task51_criterion_2_scoped_these_claim_shared_by_every_pin_passes() -> None:
    report = run(doc(NIGHT_URL, *own(NIGHT_PINS, "open_late", True, NIGHT_LIST, scope="list")))
    assert report.errors == []
    assert set(kept(report)) == {(NIGHT_URL, pin) for pin in NIGHT_PINS}


@pytest.mark.parametrize("pins", [REDDIT_PINS, REDDIT_PINS[:2]])
def test_task51_criterion_2_scoped_all_those_reddit_claim_passes(pins: tuple[str, ...]) -> None:
    """Capitalised "All" and "those" both count; the quote is nearest the last name only."""
    report = run(doc(REDDIT_URL, *own(pins, "noise", "quiet", REDDIT_LIST, scope="list")))
    assert report.errors == []
    assert set(kept(report)) == {(REDDIT_URL, pin) for pin in pins}


def test_task51_criterion_2_nearest_name_check_is_skipped_for_list_scope() -> None:
    """Not shared (one mention quotes it), nearest the last pin, but scoped to the list."""
    report = run(
        doc(
            NIGHT_URL,
            mention(NIGHT_PINS[0], {"open_late": attr(True, NIGHT_LIST, "list")}),
            mention(
                NIGHT_PINS[2],
                {"what_to_order": attr(["matcha tiramisu"], "the matcha tiramisu is a must")},
            ),
        )
    )
    assert report.errors == []
    assert kept(report)[(NIGHT_URL, NIGHT_PINS[0])] == {"open_late"}


def test_task51_criterion_2_kept_list_attribute_keeps_its_scope() -> None:
    report = run(doc(NIGHT_URL, *own(NIGHT_PINS, "open_late", True, NIGHT_LIST, scope="list")))
    for m in report.valid_mentions:
        entry = m.attributes["open_late"]
        assert entry["value"] is True
        assert entry["evidence"] == NIGHT_LIST
        assert entry.get("scope") == "list"


def test_task51_criterion_2_list_scope_reaches_the_cafe_mentions_row() -> None:
    report = run(doc(NIGHT_URL, *own(NIGHT_PINS, "open_late", True, NIGHT_LIST, scope="list")))
    no_cafes: list[ExistingCafe] = []
    rows = build_mention_rows(report, {NIGHT_URL: (7, NIGHT_BODY)}, no_cafes)
    assert len(rows) == len(NIGHT_PINS)
    for row in rows:
        assert dict(row.attributes["open_late"]).get("scope") == "list"


# --- Criterion 3: evidence nearest another venue's name is rejected ----------------


def test_task51_criterion_3_quote_under_the_next_pin_is_not_near_cafe() -> None:
    """The whole caption is under 400 characters, so the old window let this through."""
    assert len(LATE_BODY) < 400
    report = run(
        doc(
            LATE_URL,
            mention(
                LATE_PINS[0],
                {
                    "wifi": attr("available", "free wifi until 2am"),
                    "closes": attr("27:00", "open til 3am"),
                },
            ),
            mention(
                LATE_PINS[1], {"wifi": attr("available", "free wifi until 2am, bring a charger")}
            ),
        )
    )
    assert errors_for(report, LATE_URL, 0, "wifi") == [NOT_NEAR]
    assert kept(report)[(LATE_URL, LATE_PINS[0])] == {"closes"}


def test_task51_criterion_3_hook_quoted_by_one_later_pin_is_not_near_cafe() -> None:
    """Not shared, but the hook's nearest venue name is the first pin."""
    report = run(
        doc(
            LATE_URL,
            mention(LATE_PINS[0], {"closes": attr("27:00", "open til 3am")}),
            mention(LATE_PINS[2], {"open_late": attr(True, LATE_HOOK)}),
        )
    )
    assert errors_for(report, LATE_URL, 1, "open_late") == [NOT_NEAR]
    assert (LATE_URL, LATE_PINS[2]) not in kept(report)


def test_task51_criterion_3_list_sentence_without_list_scope_is_not_near_cafe() -> None:
    report = run(
        doc(
            NIGHT_URL,
            mention(NIGHT_PINS[0], {"open_late": attr(True, NIGHT_LIST)}),
            mention(
                NIGHT_PINS[2],
                {"what_to_order": attr(["matcha tiramisu"], "the matcha tiramisu is a must")},
            ),
        )
    )
    assert errors_for(report, NIGHT_URL, 0, "open_late") == [NOT_NEAR]


def test_task51_criterion_3_explicit_venue_scope_gets_the_nearest_name_check() -> None:
    report = run(
        doc(
            NIGHT_URL,
            mention(NIGHT_PINS[0], {"open_late": attr(True, NIGHT_LIST, "venue")}),
            mention(
                NIGHT_PINS[2],
                {"what_to_order": attr(["matcha tiramisu"], "the matcha tiramisu is a must")},
            ),
        )
    )
    assert errors_for(report, NIGHT_URL, 0, "open_late") == [NOT_NEAR]


def test_task51_criterion_3_each_pins_own_line_passes() -> None:
    report = run(
        doc(
            LATE_URL,
            mention(LATE_PINS[0], {"closes": attr("27:00", "open til 3am")}),
            mention(LATE_PINS[1], {"wifi": attr("available", "free wifi until 2am")}),
            mention(
                LATE_PINS[2], {"seating_types": attr(["communal_table"], "a long communal table")}
            ),
        )
    )
    assert report.errors == []
    assert set(kept(report)) == {(LATE_URL, pin) for pin in LATE_PINS}


# --- Spec: the per-attribute scope field ------------------------------------------


@pytest.mark.parametrize("scope", ["venue", "list"])
def test_task51_spec_scope_venue_and_list_are_accepted(scope: str) -> None:
    report = run(
        doc(
            LATE_URL,
            mention(LATE_PINS[0], {"closes": attr("27:00", "open til 3am", scope)}),
            mention(LATE_PINS[1], {"wifi": attr("available", "free wifi until 2am")}),
        )
    )
    assert report.errors == []
    assert kept(report)[(LATE_URL, LATE_PINS[0])] == {"closes"}


def test_task51_spec_scope_defaults_to_venue() -> None:
    report = run(
        doc(
            LATE_URL,
            mention(LATE_PINS[0], {"closes": attr("27:00", "open til 3am")}),
            mention(LATE_PINS[1], {"wifi": attr("available", "free wifi until 2am")}),
        )
    )
    for m in report.valid_mentions:
        for entry in m.attributes.values():
            assert entry.get("scope", "venue") == "venue"


@pytest.mark.parametrize("scope", ["pin", "LIST", "Venue", "", "venues", 1, True, ["list"], {}])
def test_task51_spec_other_scope_values_reject_the_attribute(scope: object) -> None:
    report = run(
        doc(
            LATE_URL,
            mention(
                LATE_PINS[0],
                {
                    "closes": attr("27:00", "open til 3am", scope),
                    "open_late": attr(True, "open til 3am"),
                },
            ),
            mention(LATE_PINS[1], {"wifi": attr("available", "free wifi until 2am")}),
        )
    )
    assert len(errors_for(report, LATE_URL, 0, "closes")) == 1
    assert all_reasons(report.errors) == errors_for(report, LATE_URL, 0, "closes")
    assert kept(report)[(LATE_URL, LATE_PINS[0])] == {"open_late"}


# --- Spec: the doc 3 case, re-quote instead of drop -------------------------------


def test_task51_spec_doc3_hook_rejected_but_requoted_list_sentence_passes() -> None:
    hooked = run(doc(DOC3_URL, *own(DOC3_PINS, "laptop_friendly", "yes", DOC3_HOOK)))
    assert all_reasons(hooked.errors) == [SHARED] * len(DOC3_PINS)
    assert hooked.valid_mentions == []

    requoted = run(
        doc(DOC3_URL, *own(DOC3_PINS, "laptop_friendly", "yes", DOC3_LIST, scope="list"))
    )
    assert requoted.errors == []
    assert set(kept(requoted)) == {(DOC3_URL, pin) for pin in DOC3_PINS}
    for m in requoted.valid_mentions:
        assert m.attributes["laptop_friendly"]["evidence"] == DOC3_LIST


def test_task51_spec_doc3_requoted_list_claim_and_own_pin_claims_together() -> None:
    def pin(name: str, extra: Mapping[str, object]) -> dict[str, object]:
        attrs: dict[str, object] = {"laptop_friendly": attr("yes", DOC3_LIST, "list")}
        attrs.update(extra)
        return mention(name, attrs)

    report = run(
        doc(
            DOC3_URL,
            pin(
                DOC3_PINS[0],
                {"what_to_order": attr(["pistachio latte"], "the pistachio latte is unreal")},
            ),
            pin(DOC3_PINS[1], {"seating_types": attr(["bar"], "huge windows and a long bar")}),
            pin(DOC3_PINS[2], {"noise": attr("quiet", "quiet after 2pm")}),
            pin(DOC3_PINS[3], {"what_to_order": attr(["cardamom bun"], "get the cardamom bun")}),
        )
    )
    assert report.errors == []
    assert all(len(attrs) == 2 for attrs in kept(report).values())
    assert len(report.valid_mentions) == 4


# --- Criterion 4: existing valid cases still pass --------------------------------


def test_task51_criterion_4_single_venue_post_may_quote_its_headline() -> None:
    report = run(
        doc(SOLO_URL, mention("Wren & Ladle Coffee", {"laptop_friendly": attr("yes", SOLO_HOOK)}))
    )
    assert report.errors == []
    assert kept(report) == {(SOLO_URL, "Wren & Ladle Coffee"): {"laptop_friendly"}}
