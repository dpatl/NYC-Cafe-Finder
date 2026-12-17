"""Task 183, criterion 4: ``factory/CODEBASE.md``'s Monid section says what the scrubber
really does to a signed url in a stored run: its signature (query and fragment) is
stripped and the host and path are kept. It must not claim signed urls are never stored.
"""

from __future__ import annotations

import re
from pathlib import Path

CODEBASE = Path(__file__).resolve().parents[1] / "factory" / "CODEBASE.md"


def _monid_section() -> str:
    text = CODEBASE.read_text(encoding="utf-8")
    match = re.search(r"^### Monid TikTok path.*?(?=^### |\Z)", text, re.M | re.S)
    assert match, "CODEBASE.md has no Monid TikTok path section"
    return match.group(0)


def test_criterion_4_signed_urls_have_their_signature_stripped() -> None:
    section = _monid_section().lower()
    assert re.search(r"signed (url|link)s?[^.]*signature[^.]*(strip|remov)", section) or re.search(
        r"signature[^.]*(stripped|removed)[^.]*signed", section
    ), "the Monid section should say a signed url's signature is stripped"
    assert "host" in section and "path" in section, "say the host and path are kept"


def test_criterion_4_no_never_stored_claim() -> None:
    section = _monid_section().lower()
    assert not re.search(r"signed (url|link)s?[^.]*never (stored|written|kept)", section)
    assert not re.search(r"no signed (url|link)", section)
