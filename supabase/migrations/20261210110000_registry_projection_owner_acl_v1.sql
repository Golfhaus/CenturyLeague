-- Repair hosted non-superuser ACL execution after the qualified Phase 6C migration.
-- NOINHERIT prevents postgres from revoking owner-issued default grants merely
-- through membership. Use its existing SET permission for the actual owner.
-- No role membership, function body, source grant or sporting data changes.
DO $$ BEGIN
 IF (SELECT count(*) FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
     WHERE n.nspname='public' AND pg_get_userbyid(p.proowner)='registry_projection_reader_v1') <> 9
 THEN RAISE EXCEPTION 'Unexpected Phase 6C ownership state'; END IF;
END $$;
SET LOCAL ROLE registry_projection_reader_v1;
REVOKE ALL ON FUNCTION public.registry_player_profile_v1(text,uuid,integer),
 public.registry_club_profile_v1(uuid,integer),
 public.registry_coach_profile_v1(uuid,integer),
 public.registry_competition_profile_v1(uuid),
 public.registry_club_movement_page_v1(uuid,integer,integer),
 public.registry_competition_catalog_v1(),
 public.registry_competition_match_v1(uuid,uuid),
 public.registry_recent_competitive_results_v1(integer),
 public.registry_upcoming_fixtures_v1(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_player_profile_v1(text,uuid,integer),
 public.registry_club_profile_v1(uuid,integer),
 public.registry_coach_profile_v1(uuid,integer),
 public.registry_competition_profile_v1(uuid),
 public.registry_club_movement_page_v1(uuid,integer,integer),
 public.registry_competition_catalog_v1(),
 public.registry_competition_match_v1(uuid,uuid),
 public.registry_recent_competitive_results_v1(integer),
 public.registry_upcoming_fixtures_v1(integer) TO authenticated;
RESET ROLE;
DO $$ DECLARE projection record; BEGIN
 FOR projection IN SELECT p.oid FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
          WHERE n.nspname='public' AND pg_get_userbyid(p.proowner)='registry_projection_reader_v1'
 LOOP
  IF has_function_privilege('anon',projection.oid,'execute')
     OR has_function_privilege('service_role',projection.oid,'execute')
     OR NOT has_function_privilege('authenticated',projection.oid,'execute')
  THEN RAISE EXCEPTION 'Projection execute ACL not restricted: %',projection.oid::regprocedure; END IF;
 END LOOP;
END $$;
NOTIFY pgrst, 'reload schema';
