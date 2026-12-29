-- Upgrade: written plan reports. One row each time the factory writes up a
-- plan (an opportunity) for the owner: when its plan is approved (kind =
-- 'plan'), at the end of each run that touched it ('progress') and when it is
-- closed ('final'). Rows are only ever added, so the history of a plan stays
-- readable; factory_plan_report_latest gives the current one.
create table if not exists public.factory_plan_reports (
  id bigint generated always as identity primary key,
  project text not null,
  opportunity_id bigint not null references public.factory_opportunities(id) on delete cascade,
  run_id bigint references public.factory_runs(id) on delete set null,
  kind text not null check (kind in ('plan','progress','final')),
  headline text not null check (char_length(headline) between 1 and 200),
  what_changed text,
  how_tested text,
  finish_line jsonb not null default '[]'::jsonb check (jsonb_typeof(finish_line) = 'array'),
  needs_owner text,
  known_gaps text,
  up_next text,
  created_at timestamptz not null default now()
);
create index if not exists factory_plan_reports_opportunity_idx
  on public.factory_plan_reports(opportunity_id, created_at desc);
create index if not exists factory_plan_reports_project_idx
  on public.factory_plan_reports(project, created_at desc);
create index if not exists factory_plan_reports_run_id_idx on public.factory_plan_reports(run_id);
alter table public.factory_plan_reports enable row level security;
comment on table public.factory_plan_reports is
  'The factory''s written report on each plan (opportunity), in plain language for the owner. Append-only: a new row each time, never an update.';
comment on column public.factory_plan_reports.run_id is
  'The span that wrote it (the reporter''s span); null for a plan report written by /factory-approve.';
comment on column public.factory_plan_reports.kind is
  'plan = written when the plan was approved; progress = after a run that touched it; final = when the opportunity was closed as done.';
comment on column public.factory_plan_reports.headline is
  'One plain sentence, 200 characters at most: where this plan stands.';
comment on column public.factory_plan_reports.finish_line is
  'One object per done_criteria item: {"criterion": text, "met": true | false | null, "evidence": text}. met = null means not checked yet.';

-- The current report of each plan.
create or replace view public.factory_plan_report_latest with (security_invoker = true) as
select distinct on (opportunity_id) *
from public.factory_plan_reports
order by opportunity_id, created_at desc, id desc;
comment on view public.factory_plan_report_latest is
  'The newest written report of each opportunity.';

-- One row per opportunity that has a plan: its newest report against its last
-- activity. needs_report is what /factory-report fills in.
create or replace view public.factory_plan_report_status with (security_invoker = true) as
select o.id as opportunity_id, o.project, o.seq, o.title, o.status,
       l.id as report_id, l.kind as report_kind, l.created_at as report_at,
       a.last_activity_at,
       (l.id is null
        or l.created_at < a.last_activity_at
        or (o.status = 'done' and l.kind <> 'final')) as needs_report
from public.factory_opportunities o
left join public.factory_plan_report_latest l on l.opportunity_id = o.id
cross join lateral (
  select greatest(
    o.updated_at,
    (select max(t.updated_at) from public.factory_tasks t where t.opportunity_id = o.id),
    (select max(coalesce(r.finished_at, r.started_at))
     from public.factory_runs r
     left join public.factory_tasks t on t.id = r.task_id
     where r.kind = 'stage' and coalesce(t.opportunity_id, r.opportunity_id) = o.id)
  ) as last_activity_at
) a
where o.status in ('planned','in_progress','done');
comment on view public.factory_plan_report_status is
  'Per planned, in-progress or done opportunity: its newest written report, its last activity (opportunity or task change, or a stage span), and needs_report = no report yet, activity since the report, or done without a final report.';
