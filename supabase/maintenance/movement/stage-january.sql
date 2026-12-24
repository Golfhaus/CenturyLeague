-- Commissioner-approved January 5 date. Run as one explicit administrative
-- transaction, independently of the release migration. No live engine actions.
-- This creates ONLY frozen approval metadata and a disabled runner credential.
-- Never use this to satisfy release prerequisites by enabling them.
do $stage$
declare pred record; cal record; runner record; pid uuid; token text; secret_id uuid;
begin
 perform pg_advisory_xact_lock(hashtext('century-january-2027-approval'),hashtext('century-men'));
 if not exists(select 1 from private.season_transition_release_gate
  where pool_key='century-men' and enabled and not ordinary_enabled) then
  raise exception 'Ordinary release must remain held';
 end if;
 select p.league_key,p.player_pool_key,p.policy_id,p.policy_version,r.actor_id,r.endpoint_url
 into strict pred from private.season_management_plans p
 join public.competitions c on c.id=p.id
 join private.regular_v2_control r on r.plan_id=p.id and r.pool_key=p.player_pool_key
 join public.app_users a on a.user_id=r.actor_id and a.role='commissioner'
 join public.registry_account_roles_v1 ar on ar.user_id=a.user_id and ar.role='commissioner'
 where p.season_month='2026-12' and p.category='men' and p.league_key='century-league-men'
  and p.player_pool_key='century-men' and p.policy_id='century-league-divisional' and p.policy_version=1
  and c.status in ('active','complete');
 if exists(select 1 from private.world_progression_policies_v1 where pool_key='century-men' and enabled)
  or exists(select 1 from private.season_management_plans where player_pool_key='century-men' and season_month='2027-01')
  or exists(select 1 from private.world_approved_calendar_v1 where pool_key='century-men' and month_at='2027-01-01'
   and (league_key,policy_id,policy_version,opening_tuesday) is distinct from
       (pred.league_key,pred.policy_id,pred.policy_version,date '2027-01-05')) then
  raise exception 'Conflicting policy, successor or calendar; reconcile without changing it';
 end if;
 insert into private.world_progression_policies_v1(league_key,pool_key,policy_id,policy_version,actor_id,enabled)
 values(pred.league_key,pred.player_pool_key,pred.policy_id,pred.policy_version,pred.actor_id,false)
 on conflict(league_key,pool_key,policy_id,policy_version) do nothing;
 if not exists(select 1 from private.world_progression_policies_v1 w
  where (w.league_key,w.pool_key,w.policy_id,w.policy_version,w.actor_id,w.enabled)=
  (pred.league_key,pred.player_pool_key,pred.policy_id,pred.policy_version,pred.actor_id,false)) then
  raise exception 'Existing standing policy differs; no overwrite permitted';
 end if;
 select * into cal from private.world_approved_calendar_v1
 where league_key=pred.league_key and pool_key=pred.player_pool_key and policy_id=pred.policy_id
  and policy_version=pred.policy_version and month_at=date '2027-01-01';
 if found then
  if cal.opening_tuesday<>date '2027-01-05' then raise exception 'Existing calendar differs';end if;
  pid:=cal.plan_id;
 else
  pid:=gen_random_uuid();
  insert into private.world_approved_calendar_v1(league_key,pool_key,policy_id,policy_version,month_at,opening_tuesday,plan_id)
  values(pred.league_key,pred.player_pool_key,pred.policy_id,pred.policy_version,date '2027-01-01',date '2027-01-05',pid);
 end if;
 if exists(select 1 from public.competitions where id=pid)
  or exists(select 1 from private.regular_v2_control where plan_id=pid) then
  raise exception 'January already has live competition or runner state';
 end if;
 select * into runner from private.world_runner_release_v1 where plan_id=pid;
 if not found then
  token:=encode(extensions.gen_random_bytes(32),'hex');
  secret_id:=vault.create_secret(token,'century-men-2027-01-runner-'||pid::text,
   'Disabled January 2027 Century League runner preparation',null);
  insert into private.world_runner_release_v1(plan_id,vault_secret_id,token_sha256,endpoint_url,enabled)
  values(pid,secret_id,encode(sha256(convert_to(token,'UTF8')),'hex'),pred.endpoint_url,false);
 end if;
 if not exists(select 1 from private.world_runner_release_v1 r join vault.decrypted_secrets v on v.id=r.vault_secret_id
  where r.plan_id=pid and not r.enabled and r.endpoint_url=pred.endpoint_url
   and v.decrypted_secret ~ '^[a-f0-9]{64}$'
   and encode(sha256(convert_to(v.decrypted_secret,'UTF8')),'hex')=r.token_sha256) then
  raise exception 'Existing January disabled runner or credential differs; no overwrite permitted';
 end if;
end $stage$;
