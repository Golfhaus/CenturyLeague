-- Containment after installation. Preserve all receipts and the monthly checkpoint.
do $pause$
declare pid uuid;
begin
 select plan_id into strict pid from private.world_approved_calendar_v1
 where month_at=date '2027-01-01' and pool_key='century-men' and league_key='century-league-men';
 perform pg_advisory_xact_lock(hashtext('movement-v2'),hashtext(pid::text));
 perform pg_advisory_xact_lock(hashtext('century-transition-register-v1'),hashtext('century-men'));
 if exists(select 1 from private.season_transition_registrations where plan_id=pid)
 then raise exception 'Season already registered. Preserve and reconcile the registration.';end if;
 update private.movement_plans_v2 set enabled=false where plan_id=pid;
 if not found then raise exception 'No enrolled January plan';end if;
 update private.season_transition_release_gate set ordinary_enabled=false where pool_key='century-men';
end $pause$;
