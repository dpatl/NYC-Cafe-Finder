-- Upgrade: outside spend. Each span records only its own spend of metered
-- outside resources in metadata.spend ({"firecrawl_credits": 12}); totals are
-- always summed here, never written into spans. Legacy spans with a top-level
-- firecrawl_credits and no spend object are counted as firecrawl_credits.
create or replace view public.factory_external_spend with (security_invoker = true) as
with lines as (
  select r.project, coalesce(t.opportunity_id, r.opportunity_id) as opportunity_id, r.task_id,
         r.id as run_id, s.key as resource, s.value::text::numeric as amount
  from public.factory_runs r
  left join public.factory_tasks t on t.id = r.task_id
  cross join lateral jsonb_each(case when jsonb_typeof(r.metadata->'spend') = 'object'
                                     then r.metadata->'spend' else '{}'::jsonb end) s
  where case when jsonb_typeof(s.value) = 'number' then s.value::text::numeric >= 0 else false end
  union all
  select r.project, coalesce(t.opportunity_id, r.opportunity_id), r.task_id, r.id, 'firecrawl_credits',
         (r.metadata->>'firecrawl_credits')::numeric
  from public.factory_runs r
  left join public.factory_tasks t on t.id = r.task_id
  where jsonb_typeof(r.metadata) = 'object' and not (r.metadata ? 'spend')
    and r.metadata->>'firecrawl_credits' ~ '^[0-9]+(\.[0-9]+)?$'
)
select case when grouping(task_id) = 1 then 'opportunity'
            when task_id is null then 'no_task' else 'task' end as level,
       project, opportunity_id, task_id, resource, sum(amount) as amount, count(distinct run_id) as spans
from lines
group by grouping sets ((project, opportunity_id, task_id, resource), (project, opportunity_id, resource));
comment on view public.factory_external_spend is
  'Outside spend per task (level = task), per opportunity (level = opportunity) and for spans with no task (level = no_task), summed from each span''s own metadata.spend.';

-- Trace gaps, now also catching malformed spend.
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
      where t.claimed_by_run_id = r.id and t.status in ('in_progress','in_review'))),
  ('bad_spend', jsonb_typeof(r.metadata) = 'object' and r.metadata ? 'spend' and (
      jsonb_typeof(r.metadata->'spend') <> 'object'
      or exists (select 1 from jsonb_each(case when jsonb_typeof(r.metadata->'spend') = 'object'
                                               then r.metadata->'spend' else '{}'::jsonb end) s
                 where case when jsonb_typeof(s.value) = 'number' then s.value::text::numeric < 0 else true end)))
) as g(gap, hit)
where g.hit;
