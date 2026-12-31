select r.rolname role,r.rolinherit inherited,r.rolbypassrls bypass,r.rolsuper superuser,
 has_schema_privilege(r.oid,'private','USAGE') private_schema,
 array(select v.rolname from pg_roles v where pg_has_role(r.oid,v.oid,'USAGE') and r.oid<>v.oid order by 1)::text memberships,
 jsonb_object_agg(t.obj,jsonb_build_array(has_table_privilege(r.oid,t.obj,'SELECT'),c.relrowsecurity,c.relforcerowsecurity,
 (select count(*) from pg_policy pol where pol.polrelid=c.oid))) as tables
 from pg_roles r cross join (values ('private.season_transition_registrations'),('private.season_transition_rehearsals'),('private.season_management_plans'),('private.population_calendar_receipts'),('private.movement_rounds_v2'),('public.team_season_rosters'),('private.competition_operation_streams_candidate')) t(obj)
 join pg_class c on c.oid=to_regclass(t.obj)
 where r.rolname in ('anon','authenticated','service_role','postgres','registry_projection_reader_v1') group by r.oid,r.rolname,r.rolinherit,r.rolbypassrls,r.rolsuper order by 1
