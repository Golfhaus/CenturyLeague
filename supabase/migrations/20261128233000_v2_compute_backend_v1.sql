-- Backend-only connection configuration. No new role gets Vault access.
create table private.v2_compute_backend_v1 (
 singleton boolean primary key default true check(singleton),
 endpoint_url text not null check(endpoint_url ~ '^https://[a-z0-9-]+[.]compute[.][a-z0-9.-]+[.]aws[.]neon[.]tech/?$'),
 vault_secret_id uuid not null unique,
 enabled boolean not null default false
);
alter table private.v2_compute_backend_v1 enable row level security;
revoke all on private.v2_compute_backend_v1 from public,anon,authenticated,service_role;
grant select on private.v2_compute_backend_v1 to service_role;
-- service_role already has access to Vault. This invoker function only returns
-- the single configured credential, never arbitrary Vault values or secrets to browser roles.
create function public.read_v2_compute_backend_v1() returns jsonb language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('endpoint',c.endpoint_url,'token',s.decrypted_secret)
 from private.v2_compute_backend_v1 c join vault.decrypted_secrets s on s.id=c.vault_secret_id
 where c.singleton and c.enabled and s.decrypted_secret ~ '^[a-f0-9]{64}$';
$$;
revoke all on function public.read_v2_compute_backend_v1() from public,anon,authenticated,service_role;
grant execute on function public.read_v2_compute_backend_v1() to service_role;
