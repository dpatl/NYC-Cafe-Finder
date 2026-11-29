"""Raw harvest responses turned into ``documents`` rows and idempotent SQL.

Pure, offline code: ``document`` (the ``DocumentRow`` value object, canonical urls,
content hashes), one converter per source (``reddit``, ``tiktok``, ``instagram``,
``blog``, ``reviews``), ``sql`` (rows as idempotent upserts) and ``prepare`` (the
offline CLI that writes numbered SQL files for the agent to run). No network, no
Supabase client.
"""
