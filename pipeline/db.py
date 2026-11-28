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

    Errors from the request propagate to the caller.
    """
    response = client.table(table).select("*", count=CountMethod.exact, head=True).execute()
    return response.count or 0
