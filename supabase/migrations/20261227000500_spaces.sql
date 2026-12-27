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
