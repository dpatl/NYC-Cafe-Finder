"""Thin helpers over the supabase-py client."""

from __future__ import annotations

from postgrest import CountMethod

from pipeline.settings import Settings
from supabase import Client, create_client


def get_client(settings: Settings) -> Client:
    """Create a Supabase client for ``settings``."""
    return create_client(settings.supabase_url, settings.supabase_service_key)


def count_rows(client: Client, table: str) -> int:
    """Return the exact row count of ``table`` with a head request (no rows fetched).

    Errors from the request propagate to the caller. A response without a count
    (for example a stripped content-range header) raises ``RuntimeError`` rather
    than reading as 0 rows.
    """
    response = client.table(table).select("*", count=CountMethod.exact, head=True).execute()
    if response.count is None:
        raise RuntimeError(f"no row count returned for table {table!r}")
    return response.count
