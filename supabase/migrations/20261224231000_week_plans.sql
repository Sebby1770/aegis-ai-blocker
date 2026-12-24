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
