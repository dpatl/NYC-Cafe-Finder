"""Detect double-encoded text: UTF-8 bytes read as Latin-1 / Windows-1252 and
encoded again (``Ã©`` for ``é``). Some source names arrive that way (task 136).
"""

from __future__ import annotations

import re

# A UTF-8 multi-byte sequence. Two-byte leads stop at C5 (Latin accents and
# punctuation): higher ones are capital letters such as É, which real names put
# before a curly apostrophe ("CAFÉ’S").
_SEQUENCE = re.compile(
    rb"[\xc2-\xc5][\x80-\xbf]|[\xe0-\xef][\x80-\xbf]{2}|[\xf0-\xf4][\x80-\xbf]{3}"
)


def _byte(char: str) -> bytes:
    """The byte `char` was decoded from, or a space if it cannot come from one."""
    try:
        return char.encode("cp1252")
    except UnicodeEncodeError:
        # cp1252 leaves five bytes undefined; Latin-1 reads them as C1 controls.
        return bytes([ord(char)]) if ord(char) <= 0xFF else b" "


def _is_utf8(sequence: bytes) -> bool:
    try:
        sequence.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def looks_double_encoded(text: str | None) -> bool:
    """True when `text` holds a UTF-8 sequence that was decoded one byte at a time."""
    if not text:
        return False
    raw = b"".join(_byte(char) for char in text)
    return any(_is_utf8(match.group()) for match in _SEQUENCE.finditer(raw))
