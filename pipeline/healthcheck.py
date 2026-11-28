"""Check that a Supabase client has real read access to the product tables."""

from __future__ import annotations

from dataclasses import dataclass, field

from supabase import Client

from pipeline.db import count_rows

PRODUCT_TABLES: tuple[str, ...] = ("cafes", "content_creators", "documents", "cafe_mentions")

ZERO_CAFES_PROBLEM = (
    "cafes has 0 rows: the wrong key was probably supplied. Row level security is on "
    "with no policies, so a publishable (browser) key reads 0 rows without an error; "
    "use the service role key in SUPABASE_SERVICE_KEY."
)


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
