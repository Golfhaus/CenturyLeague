-- Read-only preparation receipt; credential contents, references and hashes stay private.
select c.month_at,c.opening_tuesday,c.plan_id,
 not w.enabled as policy_held,not r.enabled as runner_held,
 exists(select 1 from vault.decrypted_secrets v where v.id=r.vault_secret_id
  and v.decrypted_secret ~ '^[a-f0-9]{64}$'
  and encode(sha256(convert_to(v.decrypted_secret,'UTF8')),'hex')=r.token_sha256) as staged_credential_valid,
 (select enabled and not ordinary_enabled from private.season_transition_release_gate where pool_key=c.pool_key) as ordinary_held,
 not exists(select 1 from private.season_management_plans p where p.id=c.plan_id) as no_january_plan,
 not exists(select 1 from public.competitions p where p.id=c.plan_id) as no_january_competition,
 not exists(select 1 from private.regular_v2_control r2 where r2.plan_id=c.plan_id) as no_live_january_runner
from private.world_approved_calendar_v1 c
join private.world_progression_policies_v1 w using(league_key,pool_key,policy_id,policy_version)
join private.world_runner_release_v1 r using(plan_id)
where c.month_at=date '2027-01-01' and c.pool_key='century-men' and c.league_key='century-league-men';
