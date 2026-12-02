"""Check that a Supabase client has real read access to the product tables."""

from __future__ import annotations

import base64
import binascii
import json
import re
from dataclasses import dataclass, field

from supabase import Client

from pipeline.db import count_rows

PRODUCT_TABLES: tuple[str, ...] = ("cafes", "content_creators", "documents", "cafe_mentions")

ZERO_CAFES_PROBLEM = (
    "cafes has 0 rows: the wrong key was probably supplied. Row level security is on "
    "with no policies, so a publishable (browser) key reads 0 rows without an error; "
    "use the service role key in SUPABASE_SERVICE_KEY."
)

UNKNOWN_ROLE = "unknown"
_ROLE_PATTERN = re.compile(r"[A-Za-z0-9_-]{1,64}")


def key_role(key: str) -> str:
    """The ``role`` claim of a JWT-shaped key, decoded locally; ``"unknown"`` otherwise.

    The signature is not verified: this only reports which role the key claims.
    Opaque keys (``sb_secret_...``, ``sb_publishable_...``) and anything malformed
    give ``"unknown"``. Never returns any part of the key itself.
    """
    parts = key.split(".")
    if len(parts) != 3:
        return UNKNOWN_ROLE
    segment = parts[1].rstrip("=")
    try:
        raw = base64.urlsafe_b64decode(segment + "=" * (-len(segment) % 4))
        payload = json.loads(raw.decode("utf-8"))
    # Bad base64, bad UTF-8, bad JSON, or JSON nested deeply enough to hit the recursion limit.
    except (binascii.Error, ValueError, RecursionError):
        return UNKNOWN_ROLE
    role = payload.get("role") if isinstance(payload, dict) else None
    # "role in key" is deliberate: a role that also appears verbatim in the key (very short
    # ones such as "a" almost always do) is reported as unknown, so the output can never
    # carry a fragment of the key.
    if not isinstance(role, str) or not _ROLE_PATTERN.fullmatch(role) or role in key:
        return UNKNOWN_ROLE
    return role


@dataclass
class HealthReport:
    """Row counts per table, whether access looks right, and what went wrong."""

    counts: dict[str, int] = field(default_factory=dict)
    ok: bool = True
    problems: list[str] = field(default_factory=list)


def run_healthcheck(client: Client) -> HealthReport:
    """Count rows in every product table; ``ok`` is false on any error or 0 cafes."""
    report = HealthReport()
    for table in PRODUCT_TABLES:
        try:
            report.counts[table] = count_rows(client, table)
        except Exception as exc:  # report every table, keep going
            # Only the exception type: its text could echo request details.
            report.problems.append(f"{table}: count failed ({type(exc).__name__})")
    if report.counts.get("cafes") == 0:
        report.problems.append(ZERO_CAFES_PROBLEM)
    report.ok = not report.problems
    return report
