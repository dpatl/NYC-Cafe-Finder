"""Task 37 review: social profile and post urls in Reddit comments are personal data.

A comment linked ``tiktok.com/@<name>/video/<id>``; the ``@`` scrub hid the name but
the video id still pointed at the account. Such urls are cut to their bare domain.
"""

from __future__ import annotations

import pytest

from pipeline.harvest.privacy import scrub_social_urls
from pipeline.harvest.reddit import from_reddit

REDUCED = [
    ("Great views, too: https://www.tiktok.com/@someone/video/123", "Great views, too: tiktok.com"),
    ("see vm.tiktok.com/ZMabc123/ now", "see tiktok.com now"),
    ("https://www.instagram.com/janeroe/", "instagram.com"),
    ("instagram.com/u/janeroe", "instagram.com"),
    ("https://instagram.com/p/CnM0Q05ucl7/?utm_source=ig", "instagram.com"),
    ("https://www.instagram.com/reel/DAW_elOO8mJ/", "instagram.com"),
    ("my newsletter https://janeroe.substack.com", "my newsletter substack.com"),
    ("janeroe.substack.com/p/my-cafes.", "substack.com."),
    ("https://x.com/janeroe/status/1", "x.com"),
    ("twitter.com/janeroe", "twitter.com"),
    ("https://www.youtube.com/@janeroe", "youtube.com"),
    ("https://www.youtube.com/watch?v=abc123", "youtube.com"),
    ("https://youtu.be/abc123", "youtu.be"),
    ("linktr.ee/janeroe", "linktr.ee"),
    ("https://www.facebook.com/jane.roe.77", "facebook.com"),
    ("https://www.threads.net/@janeroe", "threads.net"),
]


@pytest.mark.parametrize(("text", "expected"), REDUCED)
def test_task37_review_social_urls_become_bare_domains(text: str, expected: str) -> None:
    assert scrub_social_urls(text) == expected


KEPT = [
    "https://goo.gl/maps/C4WXWqsxU6S2Fzs26",
    "https://maps.app.goo.gl/ATywE3NQTQKiVVmp6?g_st=ic",
    "https://www.google.com/maps/place/Devoci%C3%B3n/@40.71,-73.96,17z",
    "https://www.theinfatuation.com/new-york/guides/coffee-shops-nyc-for-doing-work",
    "https://laptopfriendlycafe.com/cities/new-york",
    "https://www.reddit.com/r/AskNYC/comments/1kudim8/any_free_places/mu0opb2/",
    "https://www.box.com/files and max.com/shows and wix.com/x",
    "I use instagram and tiktok a lot",
    "https://substack.com",
]


@pytest.mark.parametrize("text", KEPT)
def test_task37_review_maps_publication_and_reddit_urls_are_kept(text: str) -> None:
    assert scrub_social_urls(text) == text


def test_task37_review_reddit_body_has_no_tiktok_video_id() -> None:
    post = {
        "id": "abc12",
        "title": "Study cafes",
        "selftext": "",
        "subreddit": "FoodNYC",
        "author": "op_person",
        "created_utc": 1786063882,
        "num_comments": 1,
    }
    comments = [
        {
            "id": "c1",
            "author": "someone",
            "score": 7,
            "parent_id": "t3_abc12",
            "body": "Pier 57. Great views, too: https://www.tiktok.com/@someone/video/76545",
        }
    ]
    body = from_reddit(post, comments).body
    assert "76545" not in body
    assert "someone" not in body
    assert "Great views, too: tiktok.com" in body
