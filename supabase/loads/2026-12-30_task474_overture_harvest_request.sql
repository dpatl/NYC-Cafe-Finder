-- Task 474: link the backfilled overture_places rows to the request they came from.
-- Task 471 left harvest_request_id null on all of them (their raw names no release). Request
-- 114 (Overture release 2026-11-18.0) is their origin: its notes count 8053 + 54 = 8107, and all
-- 17,343 live Overture cafe_field_sources rows carry it. Without this the places build would
-- emit every Overture field source with no request.
-- One guarded update: a re-run changes 0 rows, and a row a later refresh linked is left alone.

update public.overture_places
set harvest_request_id = 114
where harvest_request_id is null;
