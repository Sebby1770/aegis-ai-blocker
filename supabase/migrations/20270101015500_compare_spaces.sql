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
