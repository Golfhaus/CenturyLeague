create function private.movement_competition_buffer_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if private.movement_required_v2(new.id) then
  if not exists(select 1 from private.movement_scope_v2() where plan=new.id)
   or not exists(select 1 from private.season_transition_registrations where plan_id=new.id)
   or not private.movement_before_buffer_v2(new.id,clock_timestamp())
  then raise exception 'January competition setup or activation gate unavailable (enrollment, release or kickoff buffer)';end if;
 end if;
 return new;
end $$;
revoke all on function private.movement_competition_buffer_v2() from public,anon,authenticated,service_role;
create trigger movement_competition_setup_start_v2 before insert on public.competitions
 for each row execute function private.movement_competition_buffer_v2();
create trigger movement_competition_activation_start_v2 before update on public.competitions
 for each row when (old.status is distinct from new.status and new.status='active' and old.status='draft')
 execute function private.movement_competition_buffer_v2();
create constraint trigger movement_competition_setup_v2 after insert on public.competitions
 deferrable initially deferred for each row execute function private.movement_competition_buffer_v2();
create constraint trigger movement_competition_activation_v2 after update on public.competitions
 deferrable initially deferred for each row when (old.status is distinct from new.status and new.status='active' and old.status='draft')
 execute function private.movement_competition_buffer_v2();

