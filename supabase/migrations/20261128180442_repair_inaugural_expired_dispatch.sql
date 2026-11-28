-- Narrow legacy scheduler reliability repair; preserve owner, ACL, result and engine contracts.
create or replace function private.dispatch_scheduled_official_v1() returns void language plpgsql security definer set search_path='' as $$
declare c private.scheduled_official_control; bearer text; request_id bigint; bracket jsonb; stale private.scheduled_official_jobs; begin
 select * into c from private.scheduled_official_control for update;
 if not found or not c.enabled or c.paused or c.completed_at is not null or c.lease_until>private.scheduled_official_now_v1() then return; end if;
 if not exists(select 1 from public.competitions where id=c.competition_id and status='active') then return; end if;
 -- Reconcile only an expired active job whose authoritative result already exists.
 -- This changes runner bookkeeping, never match results or competition history.
 if c.active_job is not null then
  select * into stale from private.scheduled_official_jobs where id=c.active_job and competition_id=c.competition_id for update;
  if found and stale.status='running' and exists(select 1 from public.official_result_dispositions where fixture_id=stale.fixture_id and voided_by is null) then
   update private.scheduled_official_jobs set status='accepted',last_code='accepted_reconciled',updated_at=private.scheduled_official_now_v1() where id=stale.id;
   insert into private.scheduled_official_audit(job_id,actor_id,action,detail) values(stale.id,c.actor_id,'finished',jsonb_build_object('outcome','accepted','code','accepted_reconciled','attempt',stale.attempts));
   update private.scheduled_official_control set active_job=null,lease_id=null,lease_until=null,last_finish_at=private.scheduled_official_now_v1() where singleton = true returning * into c;
  end if;
 end if;
 perform private.refresh_scheduled_official_jobs_v1();
 bracket:=public.read_official_tournament_v1(c.actor_id,c.competition_id);
 if (bracket->>'complete')::boolean then
  update private.scheduled_official_control set completed_at=private.scheduled_official_now_v1() where singleton = true;
  if to_regclass('cron.job') is not null then perform cron.unschedule(jobid) from cron.job where jobname='century-inaugural-runner-v1'; end if;
  return;
 end if;
 -- An expired unresolved active job must wake the worker even if it is the only due job.
 if c.active_job is null and not exists(select 1 from private.scheduled_official_jobs where competition_id=c.competition_id and status in ('queued','retry','blocked') and scheduled_for<=private.scheduled_official_now_v1() and next_attempt_at<=private.scheduled_official_now_v1()) then return; end if;
 -- Prevent repeated clock ticks from flooding requests before the worker claims.
 if c.last_dispatch_at>private.scheduled_official_now_v1()-interval '10 seconds' and (c.last_finish_at is null or c.last_finish_at<=c.last_dispatch_at) then return; end if;
 select decrypted_secret into bearer from vault.decrypted_secrets where id=c.vault_secret_id;
 if bearer is null then raise exception 'Scheduled runner credential unavailable'; end if;
 select net.http_post(url:=c.endpoint_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),body:='{}'::jsonb,timeout_milliseconds:=120000) into request_id;
 update private.scheduled_official_control set last_dispatch_at=private.scheduled_official_now_v1() where singleton = true;
end $$;
