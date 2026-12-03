-- Task 77 (2026-12-03, factory run 467): cafe_field_sources for name, address, borough, phone,
-- website, opening_hours, latitude and longitude, from what the cafes rows and the loads record.
--
-- DOHMH cafes (cafes.source nyc_dohmh_inspections): name, address, borough, phone, lat/lon
-- come from the 2026-11-27 DOHMH seed (_cafes_raw: 2209 rows with dba, boro, building,
-- street, phone, latitude, longitude), source_record_id = camis. DOHMH has no website or
-- hours: those were filled by the Overture refresh (pipeline.places.plan fills website and
-- opening_hours of a linked cafe only where null), so they point at the linked Overture
-- record. Overture cafes: every field from the Overture refresh of 2026-11-29 (factory run
-- 173, GitHub Actions runs 46214103526 and 46214633288, release 2026-11-18.0),
-- source_record_id = the linked Overture id (the record whose raw data holds the value when
-- a cafe has several). A value with no recorded source is stored as source legacy_unknown.
-- No OSM (Overpass) rows were ever loaded and Places lookups set no cafe fields, so neither
-- appears here.
--
-- Re-runnable: requests insert on conflict (request_key) do nothing, field rows on conflict
-- (cafe_id, field, source) do nothing. cafes rows are only read.

insert into harvest_requests (request_key, provider, capability, query_or_params,
  external_request_id, fetched_at, credits, factory_task_id, factory_run_id, notes)
values
  ('dohmh:cafes_seed:2026-11-27', 'dohmh', 'NYC Open Data DOHMH restaurant inspections (coffee/tea seed)', '{"fields": ["dba", "nta", "boro", "camis", "phone", "street", "zipcode", "building", "latitude", "longitude", "inspection_date"], "rows": 2209, "staged_in": "_cafes_raw"}'::jsonb, null, '2026-11-27T00:37:49.352354Z'::timestamptz, null, null, null, 'Seed load of the cafes table before factory runs were logged; the payload is staged in _cafes_raw (fetched_at recorded there). The endpoint and filter were not recorded.'),
  ('overture:refresh:2026-11-29:run173', 'overture', 'overture_refresh step (GeoParquet release read with DuckDB in GitHub Actions)', '{"actions_run_ids": [46214103526, 46214633288], "bbox": "NYC", "release": "2026-11-18.0"}'::jsonb, null, '2026-11-29T02:05:55.53579Z'::timestamptz, null, 27, 173, 'Two Actions runs: run 1 took cafes 2209 to 4648 with 8053 Overture sources (3494 linked); run 2 added 0 cafes and 54 sources. fetched_at is the first cafe_sources fetched_at of the load. Source: factory_runs 173.')
on conflict (request_key) do nothing;

insert into cafe_field_sources (cafe_id, field, value, source, source_record_id,
  fetched_at, harvest_request_id, notes)
select f.cafe_id, f.field, f.value, f.source, f.source_record_id, f.fetched_at, hr.id, f.notes
from (
  select
    c.id as cafe_id,
    x.field,
    x.value,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then 'dohmh'
      when ov.source_id is not null then 'overture'
      when c.source = 'overture' then 'overture'
      else 'legacy_unknown'
    end as source,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then c.camis
      else ov.source_id
    end as source_record_id,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then null
      else ov.fetched_at
    end as fetched_at,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours') then 'dohmh:cafes_seed:2026-11-27'
      when ov.source_id is not null or c.source = 'overture'
        then 'overture:refresh:2026-11-29:run173'
    end as request_key,
    case
      when c.source in ('nyc_dohmh_inspections', 'dohmh')
        and x.field not in ('website', 'opening_hours')
        then 'DOHMH inspection record (camis) from the 2026-11-27 seed load'
      when ov.source_id is not null and ov.links > 1
        then 'one of ' || ov.links || ' Overture records linked to this cafe; '
          || case when ov.matched then 'this one holds the value'
                  else 'none holds the value verbatim, lowest id shown' end
      when ov.source_id is not null and x.field = 'borough'
        then 'borough derived by pipeline.places from the Overture record'
      when ov.source_id is not null
        then 'Overture place record (cafe_sources) from the 2026-11-29 refresh'
      when c.source = 'overture' then 'Overture refresh row with no linked cafe_sources record'
      else 'cafes value with no recorded source (source ' || coalesce(c.source, 'null') || ')'
    end as notes
  from cafes c
  cross join lateral (values
    ('name', c.name),
    ('address', c.address),
    ('borough', c.borough),
    ('phone', c.phone),
    ('website', c.website),
    ('opening_hours', c.opening_hours),
    ('latitude', c.latitude::text),
    ('longitude', c.longitude::text)
  ) as x(field, value)
  left join lateral (
    select
      s.source_id,
      s.fetched_at,
      count(*) over () as links,
      position(lower(coalesce(x.value, '')) in lower(s.raw::text)) > 0 as matched
    from cafe_sources s
    where s.cafe_id = c.id and s.source = 'overture'
    order by position(lower(coalesce(x.value, '')) in lower(s.raw::text)) > 0 desc, s.source_id
    limit 1
  ) as ov on true
  where x.value is not null
) as f
left join harvest_requests hr on hr.request_key = f.request_key
on conflict (cafe_id, field, source) do nothing;
