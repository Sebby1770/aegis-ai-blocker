-- Aegis AI Blocker Supabase schema
-- Apply in the Supabase SQL editor or convert into a migration with Supabase CLI.

create extension if not exists "pgcrypto";

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text,
  display_name text,
  stripe_customer_id text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lifetime_licenses (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider text not null check (provider in ('stripe', 'apple', 'manual')),
  provider_reference text not null,
  stripe_customer_id text,
  status text not null default 'active' check (status in ('active', 'refunded', 'revoked')),
  purchased_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (provider, provider_reference)
);

create table if not exists public.payment_events (
  event_id text primary key,
  event_type text not null,
  processed_at timestamptz not null default now()
);

create table if not exists public.devices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text not null check (platform in ('web', 'ios', 'macos', 'router', 'other')),
  device_name text not null,
  last_seen_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table if not exists public.rule_snapshots (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  rule_version text not null,
  enabled_categories text[] not null default '{}',
  strict_mode boolean not null default false,
  domain_count integer not null check (domain_count >= 0),
  created_at timestamptz not null default now()
);

alter table public.profiles add column if not exists stripe_customer_id text;
alter table public.lifetime_licenses add column if not exists stripe_customer_id text;

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
before update on public.profiles
for each row execute function public.touch_updated_at();

alter table public.profiles enable row level security;
alter table public.lifetime_licenses enable row level security;
alter table public.payment_events enable row level security;
alter table public.devices enable row level security;
alter table public.rule_snapshots enable row level security;

drop policy if exists "Users can read own profile" on public.profiles;
create policy "Users can read own profile"
on public.profiles for select
to authenticated
using ((select auth.uid()) = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
on public.profiles for update
to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

-- The policy above limits WHICH row a user can update; these grants limit
-- WHICH columns. stripe_customer_id is server-managed (service role only).
revoke update on table public.profiles from anon, authenticated;
grant update (email, display_name) on table public.profiles to authenticated;

drop policy if exists "Users can read own licenses" on public.lifetime_licenses;
create policy "Users can read own licenses"
on public.lifetime_licenses for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can read own devices" on public.devices;
create policy "Users can read own devices"
on public.devices for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can add own devices" on public.devices;
create policy "Users can add own devices"
on public.devices for insert
to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own devices" on public.devices;
create policy "Users can update own devices"
on public.devices for update
to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own devices" on public.devices;
create policy "Users can delete own devices"
on public.devices for delete
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can read own rule snapshots" on public.rule_snapshots;
create policy "Users can read own rule snapshots"
on public.rule_snapshots for select
to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "Users can add own rule snapshots" on public.rule_snapshots;
create policy "Users can add own rule snapshots"
on public.rule_snapshots for insert
to authenticated
with check ((select auth.uid()) = user_id);

create index if not exists lifetime_licenses_user_id_idx on public.lifetime_licenses(user_id);
create index if not exists lifetime_licenses_stripe_customer_id_idx on public.lifetime_licenses(stripe_customer_id);

-- Refund/dispute mapping: ties Stripe charges back to licenses server-side.
alter table public.lifetime_licenses add column if not exists payment_intent text;
alter table public.lifetime_licenses add column if not exists revoked_at timestamptz;
create index if not exists lifetime_licenses_payment_intent_idx
on public.lifetime_licenses(payment_intent)
where payment_intent is not null;

-- Server-only audit trail. RLS enabled with no policies: service role only.
create table if not exists public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  actor text not null default 'system',
  action text not null,
  subject_type text,
  subject_id text,
  user_id uuid references public.profiles(id) on delete set null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.audit_logs enable row level security;

create index if not exists audit_logs_user_id_idx on public.audit_logs(user_id);
create index if not exists audit_logs_created_at_idx on public.audit_logs(created_at desc);
create index if not exists audit_logs_action_idx on public.audit_logs(action);

-- Durable rate limiting shared across serverless instances. Keys are SHA-256
-- hashes computed by the API layer; no raw IPs are stored. Service role only.
create table if not exists public.rate_limits (
  key text primary key,
  count integer not null default 0,
  reset_at timestamptz not null
);

alter table public.rate_limits enable row level security;

create index if not exists rate_limits_reset_at_idx on public.rate_limits(reset_at);

create or replace function public.consume_rate_limit(
  p_key text,
  p_limit integer,
  p_window_seconds integer
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_now timestamptz := now();
  v_count integer;
begin
  insert into public.rate_limits as rl (key, count, reset_at)
  values (p_key, 1, v_now + make_interval(secs => p_window_seconds))
  on conflict (key) do update
    set count = case when rl.reset_at <= v_now then 1 else rl.count + 1 end,
        reset_at = case
          when rl.reset_at <= v_now then v_now + make_interval(secs => p_window_seconds)
          else rl.reset_at
        end
  returning rl.count into v_count;

  delete from public.rate_limits where reset_at < v_now - interval '1 day';

  return v_count <= p_limit;
end;
$$;

revoke all on function public.consume_rate_limit(text, integer, integer) from public;
revoke all on function public.consume_rate_limit(text, integer, integer) from anon;
revoke all on function public.consume_rate_limit(text, integer, integer) from authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;
create unique index if not exists profiles_stripe_customer_id_key
on public.profiles(stripe_customer_id)
where stripe_customer_id is not null;
create index if not exists devices_user_id_idx on public.devices(user_id);
create index if not exists rule_snapshots_user_id_created_at_idx on public.rule_snapshots(user_id, created_at desc);

-- No policies are created for payment_events. It is writable only from trusted
-- server-side webhook code using the Supabase secret key after Stripe signature
-- verification.
--
-- Stripe/App Store webhook handlers should use a server-side Supabase secret key
-- to insert lifetime_licenses after verifying the signed payment event.
-- Never expose that key in Vite or iOS clients.

-- Policy backups are explicitly saved by the user. The server validates the
-- payload and supplies the verified account ID. Browser roles have no access.
create table if not exists public.policy_history (
  user_id uuid not null references auth.users(id) on delete cascade,
  id uuid not null,
  created_at timestamptz not null default clock_timestamp(),
  name text check (char_length(btrim(name)) between 1 and 80),
  backup jsonb check (jsonb_typeof(backup) = 'object' and octet_length(backup::text) <= 262144),
  primary key (user_id, id),
  constraint history_payload_or_receipt check ((name is null) = (backup is null))
);

alter table public.policy_history enable row level security;
revoke all on table public.policy_history from public, anon, authenticated;
grant select, insert, update, delete on table public.policy_history to service_role;

create or replace function public.manage_policy_history(
  p_user_id uuid,
  p_action text,
  p_id uuid default null,
  p_name text default null,
  p_backup jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_action in ('save', 'delete') then
    -- Serialize writes by account across serverless instances. The limit and
    -- the response are computed in the same transaction as the mutation.
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

    if p_action = 'save' then
      if p_name is null or p_backup is null then
        raise exception 'Missing policy payload';
      end if;
      insert into public.policy_history (user_id, id, name, backup)
      values (p_user_id, p_id, p_name, p_backup)
      on conflict (user_id, id) do nothing;

      update public.policy_history
      set backup = null, name = null, created_at = clock_timestamp()
      where user_id = p_user_id and id in (
        select id from public.policy_history
        where user_id = p_user_id and backup is not null
        order by created_at desc, id desc offset 10
      );
    else
      update public.policy_history
      set backup = null, name = null, created_at = clock_timestamp()
      where user_id = p_user_id and id = p_id and backup is not null;
    end if;

    -- Keep the 100 newest receipts, timestamped at removal, so a delayed
    -- save retry cannot restore a recently deleted or rotated backup.
    delete from public.policy_history
    where user_id = p_user_id and id in (
      select id from public.policy_history
      where user_id = p_user_id and backup is null
      order by created_at desc, id desc offset 100
    );
  elsif p_action is distinct from 'list' then
    raise exception 'Invalid history action';
  end if;

  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'createdAt', created_at, 'backup', backup
    ) order by created_at desc, id desc), '[]'::jsonb)
    from public.policy_history
    where user_id = p_user_id and backup is not null
  );
end;
$$;

revoke all on function public.manage_policy_history(uuid, text, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.manage_policy_history(uuid, text, uuid, text, jsonb)
  to service_role;

-- Share the retention and retry rules without loading backup bodies for a list.
create or replace function public.mutate_policy_history(
  p_user_id uuid,
  p_action text,
  p_id uuid default null,
  p_name text default null,
  p_backup jsonb default null
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if p_action in ('save', 'delete') then
    -- Serialize writes by account across serverless instances. The limit and
    -- the response are computed in the same transaction as the mutation.
    perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 0));

    if p_action = 'save' then
      if p_name is null or p_backup is null then
        raise exception 'Missing policy payload';
      end if;
      insert into public.policy_history (user_id, id, name, backup)
      values (p_user_id, p_id, p_name, p_backup)
      on conflict (user_id, id) do nothing;

      update public.policy_history
      set backup = null, name = null, created_at = clock_timestamp()
      where user_id = p_user_id and id in (
        select id from public.policy_history
        where user_id = p_user_id and backup is not null
        order by created_at desc, id desc offset 10
      );
    else
      update public.policy_history
      set backup = null, name = null, created_at = clock_timestamp()
      where user_id = p_user_id and id = p_id and backup is not null;
    end if;

    -- Keep the 100 newest receipts, timestamped at removal, so a delayed
    -- save retry cannot restore a recently deleted or rotated backup.
    delete from public.policy_history
    where user_id = p_user_id and id in (
      select id from public.policy_history
      where user_id = p_user_id and backup is null
      order by created_at desc, id desc offset 100
    );
  elsif p_action is distinct from 'list' then
    raise exception 'Invalid history action';
  end if;

end;
$$;

revoke all on function public.mutate_policy_history(uuid, text, uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.mutate_policy_history(uuid, text, uuid, text, jsonb) to service_role;

create or replace function public.manage_policy_history(
  p_user_id uuid,
  p_action text,
  p_id uuid default null,
  p_name text default null,
  p_backup jsonb default null
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
begin
  perform public.mutate_policy_history(p_user_id, p_action, p_id, p_name, p_backup);
  return (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'name', name, 'createdAt', created_at, 'backup', backup
    ) order by created_at desc, id desc), '[]'::jsonb)
    from public.policy_history
    where user_id = p_user_id and backup is not null
  );
end;
$$;

revoke all on function public.manage_policy_history(uuid, text, uuid, text, jsonb)
  from public, anon, authenticated;
grant execute on function public.manage_policy_history(uuid, text, uuid, text, jsonb)
  to service_role;

create or replace function public.policy_history_page(
  p_user_id uuid, p_action text, p_limit integer,
  p_before timestamptz default null, p_before_id uuid default null,
  p_id uuid default null, p_name text default null, p_backup jsonb default null
)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
begin
  if p_limit is null or p_limit not between 1 and 10 or (p_before is null) <> (p_before_id is null) then
    raise exception 'Invalid page';
  end if;
  perform public.mutate_policy_history(p_user_id, p_action, p_id, p_name, p_backup);
  return (
    select coalesce(jsonb_agg(to_jsonb(page) order by page."createdAt" desc, page.id desc), '[]')
    from (
      select id, name, created_at as "createdAt"
      from public.policy_history
      where user_id = p_user_id and backup is not null
        and (p_before is null or (created_at, id) < (p_before, p_before_id))
      order by created_at desc, id desc limit p_limit + 1
    ) page
  );
end;
$$;

revoke all on function public.policy_history_page(uuid,text,integer,timestamptz,uuid,uuid,text,jsonb)
  from public, anon, authenticated;
grant execute on function public.policy_history_page(uuid,text,integer,timestamptz,uuid,uuid,text,jsonb)
  to service_role;

-- An intent-scoped lock serializes distinct event IDs for the same payment.
-- The journal doubles as a durable reversal marker, even before checkout.
alter table public.payment_events add column if not exists payment_intent text;
alter table public.payment_events add column if not exists outcome text;
create index if not exists payment_events_reversal_idx on public.payment_events(payment_intent)
  where outcome in ('revoked', 'refunded');

grant select, insert on public.payment_events to service_role;
grant select, insert, update on public.profiles, public.lifetime_licenses to service_role;
grant insert on public.audit_logs to service_role;

create or replace function public.apply_payment_event(p_id text, p_type text, p_change jsonb)
returns boolean language plpgsql security invoker set search_path = ''
as $$
declare
  v_intent text := p_change->>'intent';
  v_action text := p_change->>'action';
  v_session text := p_change->>'session';
  v_owner uuid := (p_change->>'userId')::uuid;
  v_license record;
begin
  if v_action is null or v_action not in ('active', 'refunded', 'revoked', 'zero_amount', 'ignored')
    or (v_action in ('active','refunded','revoked') and nullif(v_intent,'') is null) then
    raise exception 'Invalid transition';
  end if;
  if v_intent is not null then
    perform pg_advisory_xact_lock(hashtextextended(v_intent, 1));
  end if;
  insert into public.payment_events(event_id, event_type, payment_intent, outcome)
    values (p_id, p_type, v_intent, v_action) on conflict (event_id) do nothing;
  if not found then return false; end if;

  if v_action = 'active' then
    if v_owner is null or nullif(v_session,'') is null or coalesce((p_change->>'amount')::bigint, 0) <= 0 then
      raise exception 'Incomplete checkout';
    end if;
    -- Revocations are terminal. A later purchase has a different intent.
    if exists (select from public.payment_events where payment_intent = v_intent and outcome in ('refunded','revoked'))
       or exists (select from public.lifetime_licenses where provider = 'stripe'
          and (payment_intent = v_intent or provider_reference = v_session)) then
      return true;
    end if;
    insert into public.profiles as p(id, stripe_customer_id)
      values (v_owner, p_change->>'customer')
      on conflict (id) do update set stripe_customer_id = coalesce(excluded.stripe_customer_id, p.stripe_customer_id);
    insert into public.lifetime_licenses(user_id, provider, provider_reference, stripe_customer_id,
                                      payment_intent, status, purchased_at)
      values (v_owner, 'stripe', v_session, p_change->>'customer', v_intent, 'active',
              to_timestamp((p_change->>'created')::double precision));
    insert into public.audit_logs(actor, action, subject_type, subject_id, user_id, metadata)
      values ('stripe_webhook', 'license.activated', 'lifetime_license', v_session, v_owner,
              jsonb_build_object('amount_total', p_change->'amount', 'currency', p_change->'currency'));
  elsif v_action in ('refunded','revoked') then
    for v_license in
      update public.lifetime_licenses set status = v_action, payment_intent = v_intent,
                                         revoked_at = coalesce(revoked_at, now())
      where provider = 'stripe' and (payment_intent = v_intent or (payment_intent is null and provider_reference = v_session))
        and (status = 'active' or (status = 'revoked' and v_action = 'refunded'))
      returning id, user_id
    loop
      insert into public.audit_logs(actor, action, subject_type, subject_id, user_id, metadata)
        values ('stripe_webhook', 'license.' || v_action, 'lifetime_license', v_license.id, v_license.user_id,
                jsonb_build_object('reason', p_type));
    end loop;
  elsif v_action = 'zero_amount' then
    insert into public.audit_logs(actor, action, subject_type, subject_id)
      values ('stripe_webhook', 'license.rejected_zero_amount', 'checkout_session', v_session);
  end if;
  return true;
end;
$$;

revoke all on function public.apply_payment_event(text,text,jsonb) from public, anon, authenticated;
grant execute on function public.apply_payment_event(text,text,jsonb) to service_role;

-- A pilot is scoped to one account. Its keys and receipts are separate from
-- the legacy devices table, whose rows the browser can edit directly.
create table if not exists public.pilot_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  paused boolean not null default false
);
create table if not exists public.pilot_revisions (
  user_id uuid references public.pilot_accounts on delete cascade,
  revision integer check (revision between 1 and 100),
  operation_id uuid not null,
  backup jsonb not null check (jsonb_typeof(backup) = 'object' and octet_length(backup::text) <= 262144
    and not (backup->'settings' ?| array['mustWork','mustBlock'])),
  source integer,
  created_at timestamptz not null default clock_timestamp(),
  primary key (user_id, revision),
  unique(user_id, operation_id)
);
create table if not exists public.pilot_browsers (
  id uuid primary key default gen_random_uuid(),
  public_key text not null unique,
  last_sequence bigint not null,
  code_hash text unique,
  expires_at timestamptz default clock_timestamp() + interval '5 minutes',
  user_id uuid references public.pilot_accounts on delete cascade,
  label text,
  approval text,
  observed_at timestamptz,
  desired integer,
  result text check (result in ('pending','applied','declined','failed')),
  checked_at timestamptz,
  digest text check (digest ~ '^[0-9a-f]{64}$'),
  adapter text,
  foreign key (user_id,desired) references public.pilot_revisions (user_id,revision) on delete cascade
);
create index if not exists pilot_browsers_account_idx on public.pilot_browsers(user_id, desired);
create index if not exists pilot_browsers_expiry_idx on public.pilot_browsers(expires_at) where expires_at is not null;

alter table public.pilot_accounts enable row level security;
alter table public.pilot_revisions enable row level security;
alter table public.pilot_browsers enable row level security;
revoke all on public.pilot_accounts, public.pilot_revisions, public.pilot_browsers from public, anon, authenticated, service_role;
grant select, insert, update, delete on public.pilot_accounts, public.pilot_browsers to service_role;
grant select, insert on public.pilot_revisions to service_role;

create or replace function public.pilot_owner(p_user_id uuid, p_command jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  op text := p_command->>'action';
  requested integer := (p_command->>'revision')::integer;
  base integer := (p_command->>'base')::integer;
  restore_from integer := (p_command->>'source')::integer;
  operation uuid := (p_command->>'operationId')::uuid;
  current_rev integer;
  is_paused boolean;
  body jsonb;
  selected uuid[];
  prior public.pilot_revisions%rowtype;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_user_id::text, 2));
  if op = 'erase' then
    delete from public.pilot_accounts where user_id = p_user_id;
    return '{"revision":0,"paused":false,"devices":[]}'::jsonb;
  end if;
  insert into public.pilot_accounts(user_id) values(p_user_id) on conflict do nothing;
  select paused into is_paused from public.pilot_accounts where user_id = p_user_id;
  select coalesce(max(revision),0) into current_rev from public.pilot_revisions where user_id = p_user_id;
  if op = 'read' then
    select backup into body from public.pilot_revisions where user_id = p_user_id and revision = requested;
    if not found then return '{"error":"missing"}'; end if;
    return jsonb_build_object('backup', body);
  elsif op = 'pair' then
    if (select count(*) from public.pilot_browsers where user_id = p_user_id and (expires_at is null or expires_at > now())) >= 100
      then return '{"error":"device_limit"}'; end if;
    update public.pilot_browsers set user_id = p_user_id, code_hash = null,
      approval = p_command->>'approval', label = p_command->>'label'
      where code_hash = p_command->>'codeHash' and expires_at > clock_timestamp() and user_id is null;
    if not found then return '{"error":"missing"}'; end if;
  elsif op = 'revoke' then
    delete from public.pilot_browsers where id = (p_command->>'deviceId')::uuid and user_id = p_user_id;
    if not found then return '{"error":"missing"}'; end if;
  elsif op in ('pause','resume') then
    is_paused := op = 'pause';
    update public.pilot_accounts set paused = is_paused where user_id = p_user_id;
  elsif op in ('publish','restore') then
    if op = 'restore' then
      select backup into body from public.pilot_revisions where user_id = p_user_id and revision = restore_from;
      if not found then return '{"error":"missing"}'; end if;
    else
      body := p_command->'backup';
    end if;
    select * into prior from public.pilot_revisions where user_id = p_user_id and operation_id = operation;
    if found then
      if prior.backup is distinct from body or prior.source is distinct from restore_from or prior.revision <> base + 1 then
        return '{"error":"operation_conflict"}';
      end if;
    else
      if base is distinct from current_rev then return '{"error":"revision_conflict"}'; end if;
      if current_rev >= 100 then return '{"error":"revision_limit"}'; end if;
      current_rev := current_rev + 1;
      insert into public.pilot_revisions(user_id,revision,operation_id,backup,source)
        values(p_user_id,current_rev,operation,body,restore_from);
    end if;
  elsif op = 'assign' then
    if is_paused then return '{"error":"paused"}'; end if;
    if requested <> current_rev or current_rev = 0 then return '{"error":"revision_conflict"}'; end if;
    selected := array(select jsonb_array_elements_text(p_command->'deviceIds')::uuid);
    if cardinality(selected) = 0 or cardinality(selected) <> (
      select count(*) from public.pilot_browsers where id = any(selected) and user_id = p_user_id and expires_at is null
    ) then return '{"error":"missing"}'; end if;
    -- A first assignment is exactly one browser. Subsequent waves require
    -- fresh readback from every existing recipient of this revision.
    if not exists (select from public.pilot_browsers where user_id = p_user_id and desired = requested) then
      if cardinality(selected) <> 1 then return '{"error":"one_canary_required"}'; end if;
    elsif exists (select from public.pilot_browsers where user_id = p_user_id and desired = requested
      and (result is distinct from 'applied' or checked_at is null or checked_at < now() - interval '10 minutes')) then
      return '{"error":"checks_incomplete"}';
    end if;
    update public.pilot_browsers set desired = requested, result = 'pending', checked_at = null, digest = null, adapter = null
      where user_id = p_user_id and id = any(selected) and desired is distinct from requested;
  elsif op is distinct from 'status' then
    raise exception 'Invalid operation';
  end if;
  return jsonb_build_object('revision', current_rev, 'paused', is_paused, 'devices', (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', id, 'label', label, 'approval', approval, 'desired', desired, 'result', result,
      'digest', digest, 'adapter', adapter, 'observedAt', observed_at, 'checkedAt', checked_at,
      'stale', observed_at is null or observed_at < now() - interval '10 minutes'
        or (desired is not null and (checked_at is null or checked_at < now() - interval '10 minutes'))
    ) order by label,id), '[]')
    from public.pilot_browsers where user_id = p_user_id and (expires_at is null or expires_at > clock_timestamp())
  ));
end;
$$;

create or replace function public.pilot_device(p_key text, p_command jsonb)
returns jsonb language plpgsql security invoker set search_path = ''
as $$
declare
  op text := p_command->>'action';
  seq bigint := (p_command->>'at')::bigint;
  browser public.pilot_browsers%rowtype;
  owner_id uuid;
  is_paused boolean;
  receipt_at timestamptz;
  response jsonb;
begin
  if abs(extract(epoch from clock_timestamp()) * 1000 - seq) > 120000 then return '{"error":"expired"}'; end if;
  if op = 'begin' then
    delete from public.pilot_browsers where expires_at <= clock_timestamp();
    insert into public.pilot_browsers(public_key, last_sequence, code_hash)
      values(p_key,seq,p_command->>'codeHash') on conflict do nothing;
    if not found then return '{"error":"exists"}'; end if;
    return '{"pending":true}';
  end if;
  select user_id into owner_id from public.pilot_browsers where public_key = p_key;
  if owner_id is not null then perform pg_advisory_xact_lock(hashtextextended(owner_id::text, 2)); end if;
  select * into browser from public.pilot_browsers where public_key = p_key for update;
  if not found or browser.last_sequence >= seq or browser.user_id is distinct from owner_id then
    return '{"error":"unknown"}';
  end if;
  if op = 'forget' then
    delete from public.pilot_browsers where id = browser.id;
    return '{"removed":true}';
  end if;
  if owner_id is null then return '{"error":"pending"}'; end if;
  if op = 'confirm' then
    if browser.expires_at is null or browser.expires_at <= clock_timestamp() or
      browser.approval is distinct from p_command->>'approval' then return '{"error":"invalid"}'; end if;
    update public.pilot_browsers set approval = null, expires_at = null,
      observed_at = clock_timestamp(), last_sequence = seq where id = browser.id;
    return '{"paired":true}';
  end if;
  if browser.expires_at is not null then return '{"error":"unconfirmed"}'; end if;
  select paused into is_paused from public.pilot_accounts where user_id = owner_id;
  if op = 'ack' then
    receipt_at := to_timestamp((p_command->>'checkedAt')::double precision / 1000);
    if browser.desired is null or browser.desired is distinct from (p_command->>'revision')::integer
      or (browser.checked_at is not null and browser.checked_at >= receipt_at)
      or browser.result in ('failed','declined')
      or (browser.result = 'applied' and p_command->>'result' = 'applied' and browser.digest is distinct from p_command->>'digest')
    then return '{"error":"stale"}'; end if;
    if p_command->>'result' <> 'applied' then
      update public.pilot_accounts set paused = true where user_id = owner_id;
    end if;
    update public.pilot_browsers set checked_at = receipt_at, digest = p_command->>'digest',
      adapter = p_command->>'adapter', result = p_command->>'result' where id = browser.id;
    response := '{"received":true}';
  elsif op = 'poll' then
    response := jsonb_build_object('paused', is_paused, 'revision', browser.desired, 'result', browser.result);
    if not is_paused and browser.desired is not null and browser.desired is distinct from (p_command->>'known')::integer then
      response := response || jsonb_build_object('backup', (
        select backup from public.pilot_revisions where user_id = owner_id and revision = browser.desired
      ));
    end if;
  else
    raise exception 'Invalid operation';
  end if;
  update public.pilot_browsers set observed_at = clock_timestamp(), last_sequence = seq where id = browser.id;
  return response;
end;
$$;

revoke all on function public.pilot_owner(uuid,jsonb), public.pilot_device(text,jsonb) from public, anon, authenticated;
grant execute on function public.pilot_owner(uuid,jsonb), public.pilot_device(text,jsonb) to service_role;

-- One optional, schedule-only copy per account. Keep a revision without content
-- after deletion so a disconnected editor cannot silently resurrect the week.
create table public.week_plans (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision integer not null check (revision >= 0),
  plan jsonb check (plan is null or (
    octet_length(plan::text) <= 8192
    and jsonb_typeof(plan) = 'object'
    and plan ?& array['kind','version','windows','rulePackVersion']
    and plan - array['kind','version','windows','rulePackVersion'] = '{}'::jsonb
    and plan @> '{"kind":"aegis-week","version":1}'::jsonb
    and jsonb_typeof(plan->'windows') = 'array'
    and jsonb_array_length(plan->'windows') between 1 and 8
  )),
  updated_at timestamptz
);
alter table public.week_plans enable row level security;
revoke all on public.week_plans from public, anon, authenticated, service_role;

-- Only the authenticated server endpoint has execution privileges. It validates
-- every preset, time and overlap before invoking this transaction.
create function public.manage_week_plan(p_user_id uuid, p_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  current_week public.week_plans%rowtype;
  desired jsonb;
  expected integer;
begin
  if p_command->>'action' = 'read' then
    select * into current_week from public.week_plans where user_id = p_user_id;
  elsif p_command->>'action' in ('save', 'delete') then
    expected := (p_command->>'base')::integer;
    if expected is null or expected < 0 then raise exception 'invalid base'; end if;
    if p_command->>'action' = 'save' then
      desired := p_command->'plan';
      if desired is null then raise exception 'missing plan'; end if;
    end if;
    insert into public.week_plans(user_id, revision)
      values (p_user_id, 0) on conflict do nothing;
    select * into strict current_week from public.week_plans
      where user_id = p_user_id for update;
    if current_week.revision = expected then
      update public.week_plans set revision = revision + 1,
        plan = desired, updated_at = clock_timestamp()
        where user_id = p_user_id returning * into current_week;
    elsif current_week.revision - 1 <> expected or current_week.plan is distinct from desired then
      return jsonb_build_object('error', 'revision_conflict');
    end if;
    -- Repeating the last write after a lost response returns the same revision.
  else
    raise exception 'invalid action';
  end if;
  return jsonb_build_object('plan', current_week.plan, 'revision',
    coalesce(current_week.revision, 0), 'updatedAt', current_week.updated_at);
end;
$$;
revoke all on function public.manage_week_plan(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.manage_week_plan(uuid, jsonb) to service_role;

-- Six numbered slots bound storage per account. A deleted slot keeps only
-- its revision and date, so an offline editor cannot restore it by accident.
create table public.space_slots (
  user_id uuid not null references auth.users(id) on delete cascade,
  slot smallint not null check (slot between 1 and 6),
  revision integer not null default 0 check (revision >= 0),
  updated_at timestamptz not null default clock_timestamp(),
  document jsonb,
  primary key (user_id, slot),
  check (document is null or (
    jsonb_typeof(document) = 'object'
    and octet_length(document::text) <= 300000
    and document ?& array['kind','version','name','policy','week']
    and document - array['kind','version','name','policy','week'] = '{}'::jsonb
    and document @> '{"kind":"aegis-space","version":1}'::jsonb
    and jsonb_typeof(document->'name') = 'string'
    and char_length(document->>'name') between 1 and 48
    and document @> '{"policy":{"kind":"aegis-policy","version":1}}'::jsonb
    and (document#>'{policy,settings}') is not null
    and jsonb_typeof(document#>'{policy,settings}') = 'object'
    and (document#>'{policy,settings}') - array['activePolicyId','enabledCategories','strictMode','exportFormat','allowDomains','blockDomains'] = '{}'::jsonb
    and (document->'week' = 'null'::jsonb or document->'week' @> '{"kind":"aegis-week","version":1}'::jsonb)
  ))
);
alter table public.space_slots enable row level security;
revoke all on public.space_slots from public, anon, authenticated, service_role;

-- The server validates the full file and takes the user id from the verified
-- session. Listing must not return exception lists or schedule contents.
create function public.manage_space(p_user_id uuid, p_command jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  op text := p_command->>'action';
  idx integer := (p_command->>'slot')::integer;
  expected integer := (p_command->>'base')::integer;
  current_slot public.space_slots%rowtype;
  desired jsonb;
begin
  if op = 'list' then
    return jsonb_build_object('slots', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'slot', slot, 'revision', revision, 'name', document->>'name',
        'pack', document#>>'{policy,rulePackVersion}', 'updatedAt', updated_at
      ) order by slot),'[]'::jsonb) from public.space_slots where user_id = p_user_id
    ));
  end if;
  if idx is null or idx not between 1 and 6 or expected is null or expected < 0
    then raise exception 'invalid slot or revision'; end if;
  if op = 'open' then
    select * into current_slot from public.space_slots where user_id = p_user_id and slot = idx;
    if not found or current_slot.revision <> expected or current_slot.document is null then
      return jsonb_build_object('error','revision_conflict');
    end if;
  elsif op in ('save','delete') then
    if op = 'save' then
      desired := p_command->'document';
      if desired is null then raise exception 'missing document'; end if;
      insert into public.space_slots(user_id,slot) values (p_user_id,idx) on conflict do nothing;
    end if;
    select * into current_slot from public.space_slots
      where user_id = p_user_id and slot = idx for update;
    if not found or current_slot.revision <> expected then
      if not found or current_slot.revision <> expected + 1 or current_slot.document is distinct from desired then
        return jsonb_build_object('error','revision_conflict');
      end if;
    elsif op = 'delete' and current_slot.document is null then
      return jsonb_build_object('error','revision_conflict');
    else
      update public.space_slots set revision = revision + 1, document = desired, updated_at = clock_timestamp()
        where user_id = p_user_id and slot = idx returning * into current_slot;
    end if;
  else
    raise exception 'invalid action';
  end if;
  return jsonb_build_object('slot', idx,'revision',current_slot.revision,
    'updatedAt',current_slot.updated_at,'document',current_slot.document);
end;
$$;
revoke all on function public.manage_space(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.manage_space(uuid,jsonb) to service_role;

-- One read for an explicitly selected group of saved Spaces. Requiring the
-- revisions from the list keeps a concurrent replacement out of the result.
create function public.compare_spaces(p_user_id uuid, p_refs jsonb)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  requested integer;
  valid integer;
  result jsonb;
begin
  if p_user_id is null or jsonb_typeof(p_refs) is distinct from 'array' then
    raise exception 'invalid space selection';
  end if;
  requested := jsonb_array_length(p_refs);
  if requested not between 1 and 6 then
    raise exception 'invalid space selection';
  end if;
  select count(distinct (ref->>'slot')) into valid
    from jsonb_array_elements(p_refs) as item(ref)
    where ref = jsonb_build_object('slot', ref->'slot', 'base', ref->'base')
      and jsonb_typeof(ref->'slot') = 'number'
      and (ref->>'slot') ~ '^[1-6]$'
      and jsonb_typeof(ref->'base') = 'number'
      and (ref->>'base') ~ '^[1-9][0-9]{0,9}$'
      and (ref->'base') <= '2147483647'::jsonb;
  if valid <> requested then
    raise exception 'invalid space selection';
  end if;

  -- Never return the valid subset when even one row is missing or stale.
  select case when count(*) = requested then
    jsonb_build_object('records', jsonb_agg(jsonb_build_object(
      'slot', s.slot, 'revision', s.revision, 'updatedAt', s.updated_at, 'document', s.document
    ) order by item.ord))
    else jsonb_build_object('error', 'revision_conflict') end
    into result
    from jsonb_array_elements(p_refs) with ordinality as item(ref, ord)
    join public.space_slots s on s.user_id = p_user_id
      and s.slot = (ref->>'slot')::integer and s.revision = (ref->>'base')::integer
      and s.document is not null;
  return result;
end;
$$;
revoke all on function public.compare_spaces(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.compare_spaces(uuid,jsonb) to service_role;
