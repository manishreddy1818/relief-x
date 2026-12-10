-- Run as the database owner after applying the migrations.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000011', 'relief-controller@example.invalid'),
  ('00000000-0000-4000-8000-000000000012', 'relief-operator@example.invalid'),
  ('00000000-0000-4000-8000-000000000013', 'relief-viewer@example.invalid'),
  ('00000000-0000-4000-8000-000000000014', 'relief-outsider@example.invalid');

insert into public.relief_memberships (user_id, role) values
  ('00000000-0000-4000-8000-000000000011', 'controller'),
  ('00000000-0000-4000-8000-000000000012', 'operator'),
  ('00000000-0000-4000-8000-000000000013', 'viewer');

set local role service_role;

do $test$
declare
  initial_state jsonb := '{"scenarioId":"chennai-flood","revision":0}';
  next_state jsonb := '{"scenarioId":"chennai-flood","revision":1}';
  run_command jsonb := '{"type":"run"}';
  confirm_command jsonb := '{"type":"confirm_route","routeId":"r-velachery","note":"Exercise corridor inspected"}';
  run_event jsonb := '[{"id":"event-a","kind":"planning","actorId":"00000000-0000-4000-8000-000000000011","at":"2026-12-10T01:00:00Z"}]';
  execution jsonb := '[{"id":"execution-a","runId":"run-a","agent":"situation","status":"completed","attempt":1,"completedAt":"2026-12-10T01:00:01Z"}]';
  controller_id uuid := '00000000-0000-4000-8000-000000000011';
  operator_id uuid := '00000000-0000-4000-8000-000000000012';
  viewer_id uuid := '00000000-0000-4000-8000-000000000013';
  request_id uuid := '00000000-0000-4000-8000-000000000021';
  lifecycle_action text;
  lifecycle_revision integer := 2;
begin
  if public.relief_initialize('chennai-flood', initial_state) is distinct from initial_state then
    raise exception 'initialize must return the initial workspace';
  end if;

  begin
    perform public.relief_commit('chennai-flood', viewer_id, 0, request_id, run_command, next_state, '[]', '[]');
    raise exception 'viewers must be rejected by the database command boundary';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.relief_commit('chennai-flood', operator_id, 0, request_id, '{"type":"approve"}', next_state, '[]', '[]');
    raise exception 'operators must be rejected when approving';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.relief_commit('chennai-flood', operator_id, 0, request_id, '{"type":"dispatch"}', next_state, '[]', '[]');
    raise exception 'operators must be rejected when dispatching';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.relief_commit('chennai-flood', operator_id, 0, request_id, confirm_command, next_state, '[]', '[]');
    raise exception 'operators must be rejected when confirming route evidence';
  exception when insufficient_privilege then null;
  end;

  if public.relief_commit('chennai-flood', controller_id, 0, request_id, run_command, next_state, run_event, execution) is distinct from next_state then
    raise exception 'the committed workspace must advance by one revision';
  end if;

  if public.relief_commit('chennai-flood', controller_id, 0, request_id, run_command, next_state, run_event, execution) is distinct from next_state then
    raise exception 'an exact command replay must return the existing state';
  end if;

  begin
    perform public.relief_commit('chennai-flood', controller_id, 1, request_id, '{"type":"deliver"}', next_state, '[]', '[]');
    raise exception 'a request ID must not be accepted for a different command';
  exception when serialization_failure then null;
  end;

  begin
    perform public.relief_commit('chennai-flood', controller_id, 0, '00000000-0000-4000-8000-000000000022', run_command, next_state, '[]', '[]');
    raise exception 'a stale non-replay command must be rejected';
  exception when serialization_failure then null;
  end;

  begin
    perform public.relief_commit('chennai-flood', controller_id, 1, '00000000-0000-4000-8000-000000000022', run_command, '{"scenarioId":"chennai-flood","revision":2}', '[{"id":"missing-actor"}]', '[]');
    raise exception 'an invalid audit payload must roll back the state update';
  exception when not_null_violation or check_violation then null;
  end;

  if (select revision from public.relief_workspaces where scenario_id = 'chennai-flood') <> 1
    or (select count(*) from public.relief_commands where scenario_id = 'chennai-flood') <> 1
    or (select count(*) from public.relief_events where scenario_id = 'chennai-flood') <> 1
    or (select count(*) from public.relief_agent_executions where scenario_id = 'chennai-flood') <> 1 then
    raise exception 'state, commands, events and executions must commit exactly once';
  end if;

  if public.relief_commit('chennai-flood', controller_id, 1, '00000000-0000-4000-8000-000000000023', confirm_command,
    '{"scenarioId":"chennai-flood","revision":2}', '[]', '[]') is distinct from '{"scenarioId":"chennai-flood","revision":2}'::jsonb then
    raise exception 'controllers must be allowed to confirm route evidence';
  end if;

  begin
    perform public.relief_commit('chennai-flood', operator_id, 2, '00000000-0000-4000-8000-000000000030',
      '{"type":"cancel_mission","missionId":"MS-012","note":"Stand down."}', '{"scenarioId":"chennai-flood","revision":3}', '[]', '[]');
    raise exception 'operators must be rejected when cancelling a mission';
  exception when insufficient_privilege then null;
  end;

  foreach lifecycle_action in array array['hold_mission', 'submit_mission', 'start_transit', 'fail_mission', 'cancel_mission']
  loop
    next_state := jsonb_set(initial_state, '{revision}', to_jsonb(lifecycle_revision + 1));
    if public.relief_commit(
      'chennai-flood',
      case when lifecycle_action = 'cancel_mission' then controller_id else operator_id end,
      lifecycle_revision,
      ('00000000-0000-4000-8000-00000000003' || lifecycle_revision::text)::uuid,
      jsonb_build_object('type', lifecycle_action, 'missionId', 'MS-012', 'note', 'Exercise field report.'),
      next_state, '[]', '[]'
    ) is distinct from next_state then
      raise exception 'lifecycle command % must advance the workspace revision', lifecycle_action;
    end if;
    lifecycle_revision := lifecycle_revision + 1;
  end loop;
end;
$test$;

reset role;
set local role authenticated;
set local "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000014';

do $test$
begin
  if (select count(*) from public.relief_workspaces) <> 0
    or (select count(*) from public.relief_events) <> 0
    or (select count(*) from public.relief_agent_executions) <> 0 then
    raise exception 'an unassigned authenticated user must not read operations';
  end if;
end;
$test$;

set local "request.jwt.claim.sub" = '00000000-0000-4000-8000-000000000011';

do $test$
begin
  if (select count(*) from public.relief_memberships) <> 1
    or (select count(*) from public.relief_workspaces where scenario_id = 'chennai-flood') <> 1 then
    raise exception 'controllers must read shared workspaces and their own membership';
  end if;

  begin
    update public.relief_workspaces set revision = 99 where scenario_id = 'chennai-flood';
    raise exception 'clients must have no direct workspace write access';
  exception when insufficient_privilege then null;
  end;

  begin
    perform public.relief_initialize('chennai-flood', '{"scenarioId":"chennai-flood","revision":0}');
    raise exception 'clients must have no direct command RPC access';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set local role anon;

do $test$
begin
  begin
    perform scenario_id from public.relief_workspaces;
    raise exception 'anonymous clients must have no workspace read access';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;

do $test$
declare
  mutation_rpc regprocedure := 'public.relief_commit(text, uuid, integer, uuid, jsonb, jsonb, jsonb, jsonb)'::regprocedure;
begin
  if has_function_privilege('anon', mutation_rpc, 'execute')
    or has_function_privilege('authenticated', mutation_rpc, 'execute')
    or not has_function_privilege('service_role', mutation_rpc, 'execute') then
    raise exception 'the final mutation RPC must execute only through the service role';
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'relief_workspaces'
  ) then
    raise exception 'the realtime publication must include shared workspaces';
  end if;
end;
$test$;

rollback;
