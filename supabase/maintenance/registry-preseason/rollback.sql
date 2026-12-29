-- Apply atomically after restoring the preceding Registry frontend.
set local role registry_projection_reader_v1;
drop function public.registry_club_opponents_v1(uuid,text,integer);
drop function public.registry_preseason_v1();
reset role;
drop policy registry_preseason_calendar_v1 on private.world_approved_calendar_v1;
revoke select (plan_id,month_at,opening_tuesday,league_key,pool_key,policy_id,policy_version)
 on private.world_approved_calendar_v1 from registry_projection_reader_v1;
notify pgrst,'reload schema';
