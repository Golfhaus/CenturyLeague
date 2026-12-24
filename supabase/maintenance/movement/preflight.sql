-- Read only before installation. Return no secrets or individual player information.
select
 (select count(*) from private.world_approved_calendar_v1 where month_at='2027-01-01' and pool_key='century-men' and opening_tuesday='2027-01-05') january_approvals,
 (select count(*) from private.world_progression_policies_v1 where pool_key='century-men' and league_key='century-league-men' and enabled) active_policies,
 (select count(*) from private.world_runner_release_v1 r join private.world_approved_calendar_v1 c using(plan_id) where c.month_at='2027-01-01' and c.pool_key='century-men' and r.enabled) january_runners,
 (select count(*) from private.world_runner_release_v1 r join private.world_approved_calendar_v1 c using(plan_id)
   join vault.decrypted_secrets v on v.id=r.vault_secret_id
   where c.month_at='2027-01-01' and c.pool_key='century-men' and r.enabled
     and v.decrypted_secret ~ '^[a-f0-9]{64}$'
     and encode(sha256(convert_to(v.decrypted_secret,'UTF8')),'hex')=r.token_sha256) january_verified_runner_credentials,
 (select enabled and not ordinary_enabled from private.season_transition_release_gate where pool_key='century-men') ordinary_held,
 (select enabled from private.population_calendar_dispatch where singleton) calendar_dispatcher,
 (select enabled from private.population_development_schedule where player_database_key='century-men') checkpoint_enabled,
 (select count(*) from public.players where player_database_key='century-men' and status='active' and current_team_id is not null) signed_players,
 (select count(*) from public.players where player_database_key='century-men' and status='active' and current_team_id is null) free_agents,
 to_regclass('private.movement_plans_v2') is null clean_install;
