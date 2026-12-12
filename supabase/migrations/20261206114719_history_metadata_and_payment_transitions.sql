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
