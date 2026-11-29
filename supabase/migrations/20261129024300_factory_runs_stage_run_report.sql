-- Factory tracing: allow the 'run' (root span of /factory-run) and 'report'
-- (reporter agent, /factory-report) stages. Factory table only; no product rows.
alter table public.factory_runs drop constraint if exists factory_runs_stage_check;
alter table public.factory_runs add constraint factory_runs_stage_check
  check (stage in ('map','evaluate','plan','test','implement','checks','review','ux','merge','run','report'));
