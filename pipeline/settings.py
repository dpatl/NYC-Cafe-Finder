"""Supabase connection settings read from the environment.

The service key is a secret: it is never part of ``repr()``/``str()`` of
``Settings`` and never appears in an exception message.
"""

from __future__ import annotations

import os
from collections.abc import Mapping
from dataclasses import dataclass, field

URL_VAR = "SUPABASE_URL"
KEY_VAR = "SUPABASE_SERVICE_KEY"


class MissingSettingError(Exception):
    """Raised when one or more required environment variables are missing or blank."""

    def __init__(self, names: list[str]) -> None:
        self.names = tuple(names)
        super().__init__("Missing required environment variable(s): " + ", ".join(names))


@dataclass(frozen=True)
class Settings:
    """Where and how to reach Supabase. The key is hidden from ``repr()``."""

    supabase_url: str
    supabase_service_key: str = field(repr=False)


def load_settings(env: Mapping[str, str] | None = None) -> Settings:
    """Build ``Settings`` from ``env`` (default ``os.environ``).

    Empty or whitespace-only values count as missing. Raises ``MissingSettingError``
    naming every missing variable.
    """
    source: Mapping[str, str] = os.environ if env is None else env
    values: dict[str, str] = {}
    missing: list[str] = []
    for name in (URL_VAR, KEY_VAR):
        value = source.get(name, "").strip()
        if value:
            values[name] = value
        else:
            missing.append(name)
    if missing:
        raise MissingSettingError(missing)
    return Settings(supabase_url=values[URL_VAR], supabase_service_key=values[KEY_VAR])
