-- Run on an isolated migrated test database as postgres. Every write rolls
-- back, including the fixture users. No real Stripe credentials are needed.
begin;
insert into auth.users(id) values ('29437d35-ebb0-440f-900c-9b3f98532d62'), ('7d0fcdaf-82e4-43a6-a483-11466f74164e');
set local role service_role;
do $test$
declare
  owner_id uuid := '29437d35-ebb0-440f-900c-9b3f98532d62';
  outsider uuid := '7d0fcdaf-82e4-43a6-a483-11466f74164e';
  payload jsonb := jsonb_build_object('settings', '{}', 'private', repeat('x', 247000));
  checkout jsonb := jsonb_build_object('action','active','session','cs_A','intent','pi_A',
                                       'userId',owner_id,'created',12345,'amount',100);
  page jsonb;
  command jsonb;
  canary uuid;
  second_id uuid;
  seq bigint;
  profile_key text;
  pair_code text;
  receipt jsonb;
begin
  assert not has_function_privilege('authenticated','public.apply_payment_event(text,text,jsonb)','execute');
  assert not has_function_privilege('anon','public.pilot_owner(uuid,jsonb)','execute');
  assert not has_table_privilege('authenticated','public.pilot_browsers','select');
  assert not has_table_privilege('service_role','public.pilot_revisions','update');

  for i in 1..12 loop
    page := public.policy_history_page(owner_id,'save',10,null,null,gen_random_uuid(),'Example ' || i,payload);
  end loop;
  assert jsonb_array_length(page) = 10 and octet_length(page::text) < 10240 and not (page->0 ? 'backup');
  assert jsonb_array_length(public.manage_policy_history(owner_id,'list')) = 10;
  assert public.policy_history_page(outsider,'list',10) = '[]';
  assert public.policy_history_page(owner_id,'list',2,(page->1->>'createdAt')::timestamptz,
           (page->1->>'id')::uuid)->0 = page->2;

  assert public.apply_payment_event('evt_A','completed',checkout);
  assert not public.apply_payment_event('evt_A','completed',checkout);
  assert public.apply_payment_event('evt_B','refunded','{"action":"refunded","intent":"pi_A"}');
  assert public.apply_payment_event('evt_C','late_paid',checkout);
  assert (select status = 'refunded' from public.lifetime_licenses where payment_intent = 'pi_A');
  assert public.apply_payment_event('evt_D','disputed','{"action":"revoked","intent":"pi_B"}');
  assert public.apply_payment_event('evt_E','late_paid',checkout || '{"session":"cs_B","intent":"pi_B"}'::jsonb);
  assert not exists(select from public.lifetime_licenses where payment_intent = 'pi_B');
  begin
    perform public.apply_payment_event('evt_interrupted','invalid',checkout || '{"session":"cs_C","intent":"pi_C","amount":0}'::jsonb);
    raise exception 'Invalid checkout was accepted';
  exception when raise_exception then
    if sqlerrm <> 'Incomplete checkout' then raise; end if;
  end;
  assert not exists(select from public.payment_events where event_id = 'evt_interrupted');
  assert public.apply_payment_event('evt_interrupted','valid',checkout || '{"session":"cs_C","intent":"pi_C"}'::jsonb);

  command := jsonb_build_object('action','publish','base',0,'operationId',gen_random_uuid(),'backup',payload);
  assert public.pilot_owner(owner_id, command)->>'revision' = '1';
  assert public.pilot_owner(owner_id, command)->>'revision' = '1';
  assert public.pilot_owner(owner_id, command || '{"backup":{}}'::jsonb)->>'error' = 'operation_conflict';
  assert public.pilot_owner(owner_id, command || jsonb_build_object('operationId',gen_random_uuid()))->>'error' = 'revision_conflict';
  assert public.pilot_owner(outsider,'{"action":"read","revision":1}')->>'error' = 'missing';

  seq := floor(extract(epoch from clock_timestamp())*1000);
  for i in 1..2 loop
    profile_key := 'browser_' || i;
    pair_code := 'hash_' || i;
    assert public.pilot_device(profile_key,jsonb_build_object('action','begin','at',seq,'codeHash',pair_code))->>'pending' = 'true';
    command := jsonb_build_object('action','pair','codeHash',pair_code,'approval','aabbccdd','label',profile_key);
    page := public.pilot_owner(owner_id,command);
    assert public.pilot_owner(outsider,command)->>'error' = 'missing';
    assert public.pilot_device(profile_key,jsonb_build_object('action','poll','at',seq+1,'known',0))->>'error' = 'unconfirmed';
    assert public.pilot_device(profile_key,jsonb_build_object('action','confirm','at',seq+1,'approval','wrong'))->>'error' = 'invalid';
    assert public.pilot_device(profile_key,jsonb_build_object('action','confirm','at',seq+2,'approval','aabbccdd'))->>'paired' = 'true';
  end loop;
  canary := (page->'devices'->0->>'id')::uuid;
  second_id := (page->'devices'->1->>'id')::uuid;
  assert public.pilot_owner(outsider,jsonb_build_object('action','revoke','deviceId',canary))->>'error' = 'missing';
  command := jsonb_build_object('action','assign','revision',1,'deviceIds',array[canary,second_id]);
  assert public.pilot_owner(owner_id,command)->>'error' = 'one_canary_required';
  assert public.pilot_owner(owner_id,command || jsonb_build_object('deviceIds',array[canary]))->'devices'->0->>'result' = 'pending';
  assert public.pilot_owner(owner_id,command)->>'error' = 'checks_incomplete';
  assert public.pilot_device('browser_1',jsonb_build_object('action','poll','at',seq+3,'known',0))->'backup' = payload;
  assert not (public.pilot_device('browser_2',jsonb_build_object('action','poll','at',seq+3,'known',0)) ? 'backup');
  receipt := jsonb_build_object('action','ack','at',seq+4,'checkedAt',seq+4,'revision',1,
                                'digest',repeat('a',64),'adapter','2.4.0','result','applied');
  assert public.pilot_device('browser_1',receipt)->>'received' = 'true';
  assert public.pilot_device('browser_1',receipt)->>'error' = 'unknown';
  assert public.pilot_owner(owner_id,command)->'devices'->1->>'result' = 'pending';
  assert public.pilot_device('browser_2',receipt || '{"result":"failed","digest":null}'::jsonb)->>'received' = 'true';
  assert public.pilot_owner(owner_id,command)->>'error' = 'paused';
  assert public.pilot_owner(owner_id,jsonb_build_object('action','restore','base',1,'source',1,'operationId',gen_random_uuid()))->>'revision' = '2';
  assert public.pilot_owner(owner_id,'{"action":"read","revision":2}')->'backup' = payload;
  perform public.pilot_owner(owner_id,jsonb_build_object('action','revoke','deviceId',canary));
  assert public.pilot_device('browser_1',jsonb_build_object('action','poll','at',seq+5,'known',0))->>'error' = 'unknown';
  perform public.pilot_owner(owner_id,'{"action":"erase"}');
  assert not exists(select from public.pilot_browsers where user_id = owner_id);
  assert not exists(select from public.pilot_revisions where user_id = owner_id);
end;
$test$;
rollback;
