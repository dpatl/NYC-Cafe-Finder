"""Task 116: ``stored.review_id`` in a place label file is only ever our own row id.

``review_id`` in the reviews export is a ``cafe_match_reviews.id`` (an integer). A
Google review id is a string, so a row that carries a string there must not have it
copied into a label file: the pair is still written, with ``stored.review_id`` null.

Driven through ``pipeline.matching.evaluate.main``; the ids below are invented.
"""

from __future__ import annotations

from pathlib import Path

from tests.match_eval_support import ACCEPTED_EXPORT, REVIEWS_EXPORT, load, run, write

STRING_ID = "ChZDSUhNMG9nS0VJbnZlbnRlZEFhQUE"


def test_task116_string_review_id_is_not_copied_into_the_label_file(tmp_path: Path) -> None:
    rows = load(REVIEWS_EXPORT)
    target = next(r for r in rows if r["cafe"] is not None)
    integer_ids = {
        f"{r['source']}:{r['source_id']}-c{r['candidate_cafe_id']}": r["review_id"]
        for r in rows
        if r["cafe"] is not None and r is not target
    }
    target["review_id"] = STRING_ID
    target_pair = f"{target['source']}:{target['source_id']}-c{target['candidate_cafe_id']}"
    out = tmp_path / "places.json"

    code = run(
        "sample-places", "--reviews", str(write(tmp_path / "reviews.json", rows)),
        "--accepted", str(ACCEPTED_EXPORT), "--out", str(out), "--seed", "1",
        "--quota", "review=500,accepted=500", "--min-one-token", "review=0,accepted=0",
    )  # fmt: skip

    assert code == 0
    assert STRING_ID not in out.read_text(encoding="utf-8")
    review = {p["pair_id"]: p for p in load(out)["pairs"] if p["stored"]["kind"] == "review"}
    assert review[target_pair]["stored"]["review_id"] is None
    # The other rows keep their integer row id, so the null above is not a blanket one.
    assert integer_ids, "fixture must have more than one review row with a cafe"
    for pair_id, row_id in integer_ids.items():
        assert review[pair_id]["stored"]["review_id"] == row_id
