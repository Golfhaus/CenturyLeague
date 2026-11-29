-- Explicit device tests are delivery checks only, never sporting notices.
create table private.commissioner_push_tests_v1(
 id uuid primary key default gen_random_uuid(),subscription_id uuid not null references private.commissioner_push_subscriptions_v1(id),
 actor_id uuid not null references public.app_users(user_id),created_at timestamptz not null default now()
);
alter table private.commissioner_push_tests_v1 enable row level security;
revoke all on private.commissioner_push_tests_v1 from public,anon,authenticated,service_role;
grant select,insert on private.commissioner_push_tests_v1 to service_role;
create trigger commissioner_push_test_immutable before update or delete on private.commissioner_push_tests_v1 for each row execute function private.competition_immutable_v1();
create function private.push_candidates_v1() returns table(subscription_id uuid,notice_id text,occurred_at timestamptz)
language sql stable security invoker set search_path='' as $$
 select s.id,n.id,n.occurred_at from private.commissioner_push_subscriptions_v1 s join public.app_users u on u.user_id=s.actor_id and u.role='commissioner'
 cross join private.commissioner_notices_v1() n where s.active and n.urgency='urgent' and not exists(select 1 from private.commissioner_notice_ack_v1 a where a.actor_id=s.actor_id and a.notice_id=n.id)
 union all
 select s.id,'push-test:'||t.id::text,t.created_at from private.commissioner_push_tests_v1 t join private.commissioner_push_subscriptions_v1 s on s.id=t.subscription_id and s.actor_id=t.actor_id join public.app_users u on u.user_id=s.actor_id and u.role='commissioner'
 where s.active and t.created_at>now()-interval '1 hour'
$$;
create or replace function private.push_pending_v1() returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from private.push_candidates_v1() n
 left join private.commissioner_push_deliveries_v1 d on d.subscription_id=n.subscription_id and d.notice_id=n.notice_id
 where d.status is null or (d.attempts<5 and ((d.status='retry' and d.next_attempt_at<=now()) or (d.status='leased' and d.lease_until<=now()))))
$$;
create function public.commissioner_push_test_v1(p_actor uuid,p_endpoint text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s uuid; test_id uuid;
begin
 perform private.require_match_commissioner_v1(p_actor);
 if not exists(select 1 from private.commissioner_push_config_v1 where singleton and enabled) then raise exception 'Background push is not configured';end if;
 select id into s from private.commissioner_push_subscriptions_v1 where actor_id=p_actor and endpoint=p_endpoint and active for update;
 if not found then raise exception 'Enable background alerts on this device first';end if;
 select id into test_id from private.commissioner_push_tests_v1 where subscription_id=s and created_at>now()-interval '5 minutes' order by created_at desc limit 1;
 if test_id is not null then return jsonb_build_object('queued',false,'existing',true);end if;
 insert into private.commissioner_push_tests_v1(subscription_id,actor_id) values(s,p_actor) returning id into test_id;
 perform private.wake_commissioner_push_v1();
 return jsonb_build_object('queued',true);
end $$;
revoke all on function private.push_candidates_v1(),public.commissioner_push_test_v1(uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.push_candidates_v1(),public.commissioner_push_test_v1(uuid,text) to service_role;

create or replace function public.claim_commissioner_push_v1(p_token text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c private.commissioner_push_config_v1:=private.check_push_token_v1(p_token,true); key text; jobs jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('century-commissioner-push-v1'));
 select decrypted_secret into key from vault.decrypted_secrets where id=c.private_key_secret;
 if key is null or key !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Push private key unavailable';end if;
 update private.commissioner_push_deliveries_v1 set status='failed',lease_id=null,lease_until=null,ticket_digest=null,last_code='retry_budget_exhausted',updated_at=now() where status='leased' and lease_until<=now() and attempts>=5;
 with pending as (
  select n.subscription_id id,n.notice_id from private.push_candidates_v1() n
  left join private.commissioner_push_deliveries_v1 d on d.subscription_id=n.subscription_id and d.notice_id=n.notice_id
  where d.status is null or (d.attempts<5 and ((d.status='retry' and d.next_attempt_at<=now()) or (d.status='leased' and d.lease_until<=now())))
  order by n.occurred_at,n.notice_id,n.subscription_id limit 12
 ), claimed as (
  insert into private.commissioner_push_deliveries_v1(subscription_id,notice_id,status,attempts,lease_id,lease_until,ticket_digest)
  select id,notice_id,'leased',1,gen_random_uuid(),now()+interval '2 minutes',encode(sha256(convert_to(p_token,'UTF8')),'hex') from pending
  on conflict(subscription_id,notice_id) do update set status='leased',attempts=commissioner_push_deliveries_v1.attempts+1,lease_id=excluded.lease_id,lease_until=excluded.lease_until,ticket_digest=excluded.ticket_digest,updated_at=now()
  returning subscription_id,notice_id,lease_id
 )
 select coalesce(jsonb_agg(jsonb_build_object('subscriptionId',s.id,'noticeId',d.notice_id,'leaseId',d.lease_id,'subscription',jsonb_build_object('endpoint',s.endpoint,'keys',jsonb_build_object('p256dh',s.p256dh,'auth',s.auth)))),'[]'::jsonb) into jobs
 from claimed d join private.commissioner_push_subscriptions_v1 s on s.id=d.subscription_id;
 return jsonb_build_object('jobs',jobs,'publicKey',c.public_key,'privateKey',key);
end $$;
