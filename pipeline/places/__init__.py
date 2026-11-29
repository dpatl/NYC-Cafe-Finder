"""Place records (Overture, later OSM) normalised into cafe candidates.

Pure, offline code: ``candidate`` (the value object and field normalisers),
``overture`` (record mapping), ``nyc`` (bbox, tiles, borough lookup) and
``policy`` (which candidates may become new cafes), ``plan`` (what a load
writes), ``sql`` (the plan as idempotent SQL) and ``prepare`` (the offline CLI
that writes numbered SQL files).
"""
