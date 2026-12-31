-- Read-only catalog postconditions for an isolated counterpart after a candidate install.
-- Require one row. Compare all twelve baseline ACLs and security modes independently.
with helpers as (
 select p.oid, p.proname, p.prosecdef, p.proconfig, pg_get_userbyid(p.proowner) as owner,
 has_function_privilege('anon',p.oid,'EXECUTE') as anon_ok,
 has_function_privilege('authenticated',p.oid,'EXECUTE') as signed_in_ok,
 has_function_privilege('service_role',p.oid,'EXECUTE') as svc_ok,
 has_function_privilege('registry_projection_reader_v1',p.oid,'EXECUTE') as reader_ok
 from pg_proc p join pg_namespace n on p.pronamespace=n.oid
 where n.nspname='private' and p.proname in ('rc2_movement_matches_v1','rc2_release_record_v1','rc2_ready_before_registration_v1',
 'regular_engine_source_v1','regular_engine_proposal_v1','regular_engine_bound_v1','regular_engine_version_v1'))
select current_setting('server_version_num') version_number,
 count(*)=7 and bool_and(owner=current_user and not anon_ok and not signed_in_ok and svc_ok
 and reader_ok = (proname in ('rc2_release_record_v1','regular_engine_source_v1'))
 and prosecdef = (proname='rc2_movement_matches_v1')
 and proconfig @> array['search_path=""']) as helper_access_ok,
 (select not rolsuper from pg_roles where rolname=current_user) as restricted_owner,
 not has_table_privilege('service_role','private.movement_rounds_v2','SELECT') as restricted_rounds,
 private.rc2_release_record_v1() is null as inert
from helpers;
