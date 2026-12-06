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
