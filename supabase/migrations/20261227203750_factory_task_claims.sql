-- Upgrade: task claims. The command run (its root span) that owns a task while
-- it is being worked, so a parallel or resumed session can tell whether it may
-- still touch the task. Set by the claim in /factory-run, moved only by an
-- explicit takeover, cleared when /factory-loop releases an abandoned run.
alter table public.factory_tasks
  add column if not exists claimed_by_run_id bigint references public.factory_runs(id) on delete set null,
  add column if not exists claimed_at timestamptz;
comment on column public.factory_tasks.claimed_by_run_id is
  'Root span (kind = command) of the run that owns this task. Only that run may launch agents for the task or change its row while it is in_progress or in_review.';
create index if not exists factory_tasks_claimed_by_run_id_idx on public.factory_tasks(claimed_by_run_id);

-- Last sign of life of a trace: its newest span start, span finish or event.
-- /factory-loop treats a run as abandoned only when this is old, so a long but
-- live run is never taken over.
create or replace view public.factory_trace_activity with (security_invoker = true) as
select r.trace_id, r.project, r.id as root_run_id, r.status as root_status, r.started_at as root_started_at,
       greatest(
         r.started_at, max(c.started_at), max(c.finished_at),
         (select max(e.at) from public.factory_events e
          where e.trace_id = r.trace_id
             or e.run_id = r.id
             or e.run_id in (select c2.id from public.factory_runs c2 where c2.trace_id = r.trace_id))
       ) as last_activity_at
from public.factory_runs r
left join public.factory_runs c on c.trace_id = r.trace_id
where r.kind = 'command'
group by r.trace_id, r.project, r.id, r.status, r.started_at;

-- Trace gaps, now also catching a run that ended while it still held claims.
create or replace view public.factory_trace_gaps with (security_invoker = true) as
select r.id as run_id, r.project, r.trace_id, r.kind, r.stage, r.agent, r.started_at, g.gap
from public.factory_runs r
cross join lateral (values
  ('stale_started', r.status = 'started' and r.started_at < now() - interval '1 hour'),
  ('no_trace', r.trace_id is null),
  ('no_root_span', r.kind = 'stage' and not exists (
      select 1 from public.factory_runs c where c.trace_id = r.trace_id and c.kind = 'command')),
  ('no_model', r.kind = 'stage' and r.model is null),
  ('no_usage', r.kind = 'stage' and r.agent is distinct from 'orchestrator' and r.status <> 'started'
      and r.total_tokens is null and not (r.metadata ? 'usage')),
  ('root_has_usage', r.kind = 'command' and (r.total_tokens is not null or r.est_cost_usd is not null)),
  ('left_claims', r.kind = 'command' and r.status <> 'started' and exists (
      select 1 from public.factory_tasks t
      where t.claimed_by_run_id = r.id and t.status in ('in_progress','in_review')))
) as g(gap, hit)
where g.hit;
