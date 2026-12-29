-- Task 275: new tables, views and sequences created by postgres in schema public are no longer
-- writable by anon or authenticated; the same privileges are removed from the existing public
-- views and sequences, and trace_cafe is for service_role only. No row changes; service_role
-- and postgres grants are untouched. Re-runnable.

-- Future tables and views: select only. Revoking all and granting select back removes insert,
-- update, delete, truncate, references, trigger and any privilege a newer server version adds.
alter default privileges for role postgres in schema public
    revoke all on tables from anon, authenticated;
alter default privileges for role postgres in schema public
    grant select on tables to anon, authenticated;

-- Future sequences: nothing.
alter default privileges for role postgres in schema public
    revoke all on sequences from anon, authenticated;

-- supabase_admin's defaults can be changed only by a role that has its privileges. postgres
-- does not on Supabase, so this is skipped there; the live check reports what is left.
do $$
begin
    if pg_has_role(current_user, 'supabase_admin', 'USAGE') then
        alter default privileges for role supabase_admin in schema public
            revoke all on tables from anon, authenticated;
        alter default privileges for role supabase_admin in schema public
            grant select on tables to anon, authenticated;
        alter default privileges for role supabase_admin in schema public
            revoke all on sequences from anon, authenticated;
    else
        raise notice 'supabase_admin default privileges not changed: not permitted';
    end if;
end
$$;

-- Every existing public view: select only.
revoke all on attribute_evidence from anon, authenticated;
revoke all on cafe_field_provenance from anon, authenticated;
revoke all on factory_external_spend from anon, authenticated;
revoke all on factory_opportunity_progress from anon, authenticated;
revoke all on factory_plan_report_latest from anon, authenticated;
revoke all on factory_plan_report_status from anon, authenticated;
revoke all on factory_run_facts from anon, authenticated;
revoke all on factory_tag_metrics from anon, authenticated;
revoke all on factory_trace_activity from anon, authenticated;
revoke all on factory_trace_gaps from anon, authenticated;

grant select on attribute_evidence to anon, authenticated;
grant select on cafe_field_provenance to anon, authenticated;
grant select on factory_external_spend to anon, authenticated;
grant select on factory_opportunity_progress to anon, authenticated;
grant select on factory_plan_report_latest to anon, authenticated;
grant select on factory_plan_report_status to anon, authenticated;
grant select on factory_run_facts to anon, authenticated;
grant select on factory_tag_metrics to anon, authenticated;
grant select on factory_trace_activity to anon, authenticated;
grant select on factory_trace_gaps to anon, authenticated;

-- Every existing public sequence, identity sequences included.
revoke all on all sequences in schema public from anon, authenticated;

-- Only pipeline/provenance/trace.py calls it, with the service key.
revoke execute on function trace_cafe(bigint, text) from public, anon, authenticated;
grant execute on function trace_cafe(bigint, text) to service_role;
