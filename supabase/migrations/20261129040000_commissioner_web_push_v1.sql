-- Opt-in, server-side Web Push for unread urgent notices only. No secrets or subs seeded.
create table private.commissioner_push_config_v1(
 singleton boolean primary key default true check(singleton), enabled boolean not null default false,
 public_key text not null check(public_key ~ '^[A-Za-z0-9_-]{87}$'), private_key_secret uuid not null,
 endpoint_url text not null check(endpoint_url ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/dispatch-commissioner-push$')
);
create table private.commissioner_push_subscriptions_v1(
 id uuid primary key default gen_random_uuid(), actor_id uuid not null references public.app_users(user_id),
 endpoint text not null unique check(endpoint ~ '^https://fcm[.]googleapis[.]com/(fcm/send/|wp/)[A-Za-z0-9_:/.-]+$' and length(endpoint)<=2048),
 p256dh text not null check(p256dh ~ '^[A-Za-z0-9_-]{87}$'), auth text not null check(auth ~ '^[A-Za-z0-9_-]{22}$'),
 active boolean not null default true, created_at timestamptz not null default now()
);
create table private.commissioner_push_deliveries_v1(
 subscription_id uuid not null references private.commissioner_push_subscriptions_v1(id),
 notice_id text not null, status text not null check(status in ('leased','retry','sent','failed')),
 attempts int not null check(attempts between 1 and 5), lease_id uuid, lease_until timestamptz, ticket_digest text,
 next_attempt_at timestamptz not null default now(), last_code text, updated_at timestamptz not null default now(),
 primary key(subscription_id,notice_id),
 check((status='leased')=(lease_id is not null and lease_until is not null and ticket_digest is not null))
);
create table private.commissioner_push_tickets_v1(
 digest text primary key check(digest ~ '^[a-f0-9]{64}$'), expires_at timestamptz not null,
 consumed_at timestamptz
);
alter table private.commissioner_push_tickets_v1 enable row level security;
revoke all on private.commissioner_push_tickets_v1 from public,anon,authenticated,service_role;
grant select,update(consumed_at) on private.commissioner_push_tickets_v1 to service_role;
alter table private.commissioner_push_config_v1 enable row level security;
alter table private.commissioner_push_subscriptions_v1 enable row level security;
alter table private.commissioner_push_deliveries_v1 enable row level security;
revoke all on private.commissioner_push_config_v1,private.commissioner_push_subscriptions_v1,private.commissioner_push_deliveries_v1 from public,anon,authenticated,service_role;
grant select on private.commissioner_push_config_v1 to service_role;
grant select,insert,update on private.commissioner_push_subscriptions_v1,private.commissioner_push_deliveries_v1 to service_role;

create function private.push_pending_v1() returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from private.commissioner_push_subscriptions_v1 s join public.app_users u on u.user_id=s.actor_id and u.role='commissioner'
 cross join private.commissioner_notices_v1() n
 left join private.commissioner_push_deliveries_v1 d on d.subscription_id=s.id and d.notice_id=n.id
 where s.active and n.urgency='urgent' and not exists(select 1 from private.commissioner_notice_ack_v1 a where a.actor_id=s.actor_id and a.notice_id=n.id)
 and (d.status is null or (d.attempts<5 and ((d.status='retry' and d.next_attempt_at<=now()) or (d.status='leased' and d.lease_until<=now())))))
$$;
-- Async request starts only after commit; fixed endpoint, scoped credential and no sporting payload.
-- A wakeup failure cannot roll back a match result. Durable source notices remain available for retry.
create function private.wake_commissioner_push_v1() returns void language plpgsql security definer set search_path='' as $$
declare c private.commissioner_push_config_v1; token text;
begin
 select * into c from private.commissioner_push_config_v1 where singleton and enabled;
 if not found or not exists(select 1 from private.commissioner_push_subscriptions_v1 where active) then return;end if;
 if not private.push_pending_v1() then return;end if;
 -- No reusable credential enters the pg_net queue. Ticket consumption is single-use,
 -- bounded to this fixed dispatch path, and contains no user or sporting data.
 if not pg_try_advisory_xact_lock(hashtext('century-commissioner-push-wakeup-v1')) then return;end if;
 if exists(select 1 from private.commissioner_push_tickets_v1 where consumed_at is null and expires_at>now()) then return;end if;
 token:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');
 insert into private.commissioner_push_tickets_v1(digest,expires_at) values(encode(sha256(convert_to(token,'UTF8')),'hex'),now()+interval '3 minutes');
 perform net.http_post(url:=c.endpoint_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||token),body:='{}'::jsonb,timeout_milliseconds:=60000);
exception when others then return;
end $$;
create function private.push_urgent_event_v1() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_table_name='regular_v2_jobs' then
  if new.status='failed' and (old.status is distinct from new.status or old.max_attempts is distinct from new.max_attempts) then perform private.wake_commissioner_push_v1();end if;
 elsif tg_table_name='regular_v2_control' then
  if new.completed_at is not null and old.completed_at is distinct from new.completed_at then perform private.wake_commissioner_push_v1();end if;
 elsif tg_table_name='regular_emergency_events_v1' then
  if new.held then perform private.wake_commissioner_push_v1();end if;
 elsif tg_table_name='v2_discipline_tariff_receipts' then
  if new.decision_event_id is null then perform private.wake_commissioner_push_v1();end if;
 end if;
 return new;
exception when others then return new;
end $$;
create trigger push_failed_job after update of status,max_attempts on private.regular_v2_jobs for each row execute function private.push_urgent_event_v1();
create trigger push_season_complete after update of completed_at on private.regular_v2_control for each row execute function private.push_urgent_event_v1();
create trigger push_emergency after insert on private.regular_emergency_events_v1 for each row execute function private.push_urgent_event_v1();
create trigger push_discipline after insert on private.v2_discipline_tariff_receipts for each row execute function private.push_urgent_event_v1();

create function public.commissioner_push_config_v1(p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 return coalesce((select jsonb_build_object('enabled',enabled,'publicKey',public_key) from private.commissioner_push_config_v1 where singleton),'{"enabled":false}'::jsonb);
end $$;
create function public.commissioner_push_subscribe_v1(p_actor uuid,p_subscription jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s uuid;
begin
 perform private.require_match_commissioner_v1(p_actor);
 if not exists(select 1 from private.commissioner_push_config_v1 where singleton and enabled) then raise exception 'Background push is not configured';end if;
 if not coalesce(p_subscription->>'endpoint' ~ '^https://fcm[.]googleapis[.]com/(fcm/send/|wp/)[A-Za-z0-9_:/.-]+$' and length(p_subscription->>'endpoint')<=2048 and p_subscription->'keys'->>'p256dh' ~ '^[A-Za-z0-9_-]{87}$' and p_subscription->'keys'->>'auth' ~ '^[A-Za-z0-9_-]{22}$',false) then raise exception 'Unsupported Chromium push subscription';end if;
 insert into private.commissioner_push_subscriptions_v1(actor_id,endpoint,p256dh,auth) values(p_actor,p_subscription->>'endpoint',p_subscription->'keys'->>'p256dh',p_subscription->'keys'->>'auth')
 on conflict(endpoint) do update set p256dh=excluded.p256dh,auth=excluded.auth,active=true
 where commissioner_push_subscriptions_v1.actor_id=p_actor returning id into s;
 if s is null then raise exception 'Subscription already registered to another actor';end if;
 perform private.wake_commissioner_push_v1();
 return jsonb_build_object('registered',true);
end $$;
create function public.commissioner_push_unsubscribe_v1(p_actor uuid,p_endpoint text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 update private.commissioner_push_subscriptions_v1 set active=false where actor_id=p_actor and endpoint=p_endpoint;
 return jsonb_build_object('registered',false);
end $$;

create function private.check_push_token_v1(p_token text,p_claim boolean) returns private.commissioner_push_config_v1 language plpgsql security invoker set search_path='' as $$
declare c private.commissioner_push_config_v1; digest_value text;
begin
 select * into c from private.commissioner_push_config_v1 where singleton and enabled;
 if not found or p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'Push dispatcher authentication required' using errcode='28000';end if;
 digest_value:=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if p_claim then
  update private.commissioner_push_tickets_v1 set consumed_at=now() where digest=digest_value and expires_at>now() and consumed_at is null;
  if not found then raise exception 'Push dispatcher authentication required' using errcode='28000';end if;
 elsif not exists(select 1 from private.commissioner_push_tickets_v1 where digest=digest_value and expires_at>now() and consumed_at is not null) then raise exception 'Push dispatcher authentication required' using errcode='28000';end if;
 return c;
end $$;
create function public.claim_commissioner_push_v1(p_token text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c private.commissioner_push_config_v1:=private.check_push_token_v1(p_token,true); key text; jobs jsonb;
begin
 perform pg_advisory_xact_lock(hashtext('century-commissioner-push-v1'));
 select decrypted_secret into key from vault.decrypted_secrets where id=c.private_key_secret;
 if key is null or key !~ '^[A-Za-z0-9_-]{43}$' then raise exception 'Push private key unavailable';end if;
 update private.commissioner_push_deliveries_v1 set status='failed',lease_id=null,lease_until=null,ticket_digest=null,last_code='retry_budget_exhausted',updated_at=now() where status='leased' and lease_until<=now() and attempts>=5;
 with pending as (
  select s.id,n.id notice_id from private.commissioner_push_subscriptions_v1 s join public.app_users u on u.user_id=s.actor_id and u.role='commissioner'
  cross join private.commissioner_notices_v1() n
  left join private.commissioner_push_deliveries_v1 d on d.subscription_id=s.id and d.notice_id=n.id
  where s.active and n.urgency='urgent' and not exists(select 1 from private.commissioner_notice_ack_v1 a where a.actor_id=s.actor_id and a.notice_id=n.id)
  and (d.status is null or (d.attempts<5 and ((d.status='retry' and d.next_attempt_at<=now()) or (d.status='leased' and d.lease_until<=now()))))
  order by n.occurred_at,n.id,s.id limit 12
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
create function public.finish_commissioner_push_v1(p_token text,p_subscription uuid,p_notice text,p_lease uuid,p_outcome text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c private.commissioner_push_config_v1:=private.check_push_token_v1(p_token,false); changed boolean;
begin
 if p_outcome not in ('sent','retry','gone','failed') then raise exception 'Invalid delivery outcome';end if;
 update private.commissioner_push_deliveries_v1 set status=case when p_outcome='sent' then 'sent' when p_outcome='retry' and attempts<5 then 'retry' else 'failed' end,
 lease_id=null,lease_until=null,ticket_digest=null,next_attempt_at=now()+interval '5 minutes',last_code=p_outcome,updated_at=now()
 where subscription_id=p_subscription and notice_id=p_notice and lease_id=p_lease and status='leased' and lease_until>now() and ticket_digest=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 changed:=found;
 if changed and p_outcome='gone' then update private.commissioner_push_subscriptions_v1 set active=false where id=p_subscription;end if;
 return jsonb_build_object('recorded',changed);
end $$;
revoke all on function private.push_pending_v1(),private.wake_commissioner_push_v1(),private.push_urgent_event_v1(),private.check_push_token_v1(text,boolean),public.commissioner_push_config_v1(uuid),public.commissioner_push_subscribe_v1(uuid,jsonb),public.commissioner_push_unsubscribe_v1(uuid,text),public.claim_commissioner_push_v1(text),public.finish_commissioner_push_v1(text,uuid,text,uuid,text) from public,anon,authenticated,service_role;
grant execute on function private.push_pending_v1(),private.wake_commissioner_push_v1(),private.check_push_token_v1(text,boolean),public.commissioner_push_config_v1(uuid),public.commissioner_push_subscribe_v1(uuid,jsonb),public.commissioner_push_unsubscribe_v1(uuid,text),public.claim_commissioner_push_v1(text),public.finish_commissioner_push_v1(text,uuid,text,uuid,text) to service_role;

create function public.commissioner_push_status_v1(p_actor uuid,p_endpoint text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 return jsonb_build_object('registered',exists(select 1 from private.commissioner_push_subscriptions_v1 where actor_id=p_actor and endpoint=p_endpoint and active));
end $$;
revoke all on function public.commissioner_push_status_v1(uuid,text) from public,anon,authenticated,service_role;
grant execute on function public.commissioner_push_status_v1(uuid,text) to service_role;
