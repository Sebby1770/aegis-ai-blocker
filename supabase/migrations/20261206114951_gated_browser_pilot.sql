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
