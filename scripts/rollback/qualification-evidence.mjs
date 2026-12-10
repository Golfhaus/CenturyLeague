// Disposable-database qualification support. No connection setup or hosted access.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
export const projectionNames=['registry_club_movement_page_v1','registry_club_profile_v1','registry_coach_profile_v1','registry_competition_catalog_v1','registry_competition_match_v1','registry_competition_profile_v1','registry_player_profile_v1','registry_recent_competitive_results_v1','registry_upcoming_fixtures_v1'];
const names=[...projectionNames,'registry_directory_reader_v1','registry_club_match_rows_v1','registry_club_records_v1','registry_public_season_policy_v1'];
const digest=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
export async function securityContract(db){
 const q=async(s,p)=>(await db.query(s,p)).rows;
 return {
  functions:await q(`select n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner,array(select a::text from unnest(coalesce(p.proacl,acldefault('f',p.proowner))) a order by a::text) acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.proname=any($1::text[]) order by 1,2,3`,[names]),
  relations:await q(`select n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) owner,array(select a::text from unnest(coalesce(c.relacl,acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) a order by a::text) acl from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p','v','m','S') order by 1,2`),
  columns:await q(`select n.nspname,c.relname,a.attname,array(select x::text from unnest(a.attacl) x order by x::text) acl from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and a.attnum>0 and not a.attisdropped order by 1,2,3`),
  policies:await q("select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname"),
  schemas:await q(`select nspname,pg_get_userbyid(nspowner) owner,array(select a::text from unnest(coalesce(nspacl,acldefault('n',nspowner))) a order by a::text) acl from pg_namespace where nspname in ('public','private') order by 1`),
  memberships:await q(`select parent.rolname parent,member.rolname member,grantor.rolname grantor,m.admin_option,m.inherit_option,m.set_option from pg_auth_members m join pg_roles parent on parent.oid=m.roleid join pg_roles member on member.oid=m.member join pg_roles grantor on grantor.oid=m.grantor order by 1,2,3`),
  role:await q("select rolname from pg_roles where rolname='registry_projection_reader_v1'")
 };
}
export async function dataChecksums(db){
 const relations=(await db.query("select schemaname,tablename from pg_tables where schemaname in ('public','private','auth','vault','net') order by 1,2")).rows;
 const quote=s=>'"'+s.replaceAll('"','""')+'"';
 const checks={};
 for(const r of relations){const name=quote(r.schemaname)+'.'+quote(r.tablename);const data=(await db.query('select to_jsonb(t)::text row from '+name+' t order by 1')).rows;checks[name]={rows:data.length,sha256:digest(data)};}
 return checks;
}
export function compareContracts(actual,expected){
 for(const key of Object.keys(expected))assert.deepEqual(actual[key],expected[key],'Rollback metadata mismatch: '+key);
}
export function fingerprint(v){return digest(v);}
