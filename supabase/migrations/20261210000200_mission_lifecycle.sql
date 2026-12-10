-- Extend the command allowlist and require controller membership for cancellation.
-- CREATE OR REPLACE preserves the function's service-role grant.
create or replace function public.relief_commit(
  p_scenario_id text,
  p_actor_id uuid,
  p_expected_revision integer,
  p_request_id uuid,
  p_command jsonb,
  p_state jsonb,
  p_events jsonb,
  p_executions jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  member_role text;
  action_type text := p_command->>'type';
  current_workspace public.relief_workspaces%rowtype;
  previous_command public.relief_commands%rowtype;
  next_revision integer;
begin
  if action_type is null or action_type not in (
    'run', 'inventory_update', 'road_update', 'confirm_route', 'zone_update', 'vehicle_update',
    'approve', 'dispatch', 'deliver', 'hold_mission', 'submit_mission', 'start_transit', 'cancel_mission', 'fail_mission'
  ) then
    raise exception 'Unknown operations command' using errcode = '22023';
  end if;

  select role into member_role from public.relief_memberships where user_id = p_actor_id for share;
  if member_role is null or member_role = 'viewer'
    or (action_type in ('confirm_route', 'approve', 'dispatch', 'cancel_mission') and member_role <> 'controller') then
    raise exception 'Your role cannot perform this operation' using errcode = '42501';
  end if;

  select * into strict current_workspace
  from public.relief_workspaces where scenario_id = p_scenario_id for update;

  select * into previous_command
  from public.relief_commands where scenario_id = p_scenario_id and request_id = p_request_id;
  if found then
    if previous_command.actor_id is distinct from p_actor_id or previous_command.command is distinct from p_command then
      raise exception 'The request ID belongs to a different command' using errcode = '40001';
    end if;
    return current_workspace.state;
  end if;

  if current_workspace.revision is distinct from p_expected_revision then
    raise exception 'The exercise changed. Refresh and retry the operation.' using errcode = '40001';
  end if;
  next_revision := current_workspace.revision + 1;

  if jsonb_typeof(p_events) is distinct from 'array' or jsonb_typeof(p_executions) is distinct from 'array' then
    raise exception 'The audit payload is invalid' using errcode = '22023';
  end if;

  update public.relief_workspaces
  set state = p_state, revision = next_revision, updated_at = now()
  where scenario_id = p_scenario_id;

  insert into public.relief_commands (scenario_id, request_id, actor_id, actor_role, revision, command)
  values (p_scenario_id, p_request_id, p_actor_id, member_role, next_revision, p_command);

  insert into public.relief_events (scenario_id, revision, event_id, actor_id, kind, occurred_at, payload)
  select p_scenario_id, next_revision, entry->>'id', (entry->>'actorId')::uuid,
    entry->>'kind', (entry->>'at')::timestamptz, entry
  from jsonb_array_elements(p_events) as entry;

  if exists (select 1 from jsonb_array_elements(p_events) as entry where (entry->>'actorId')::uuid <> p_actor_id) then
    raise exception 'The audit actor must match the command actor' using errcode = '23514';
  end if;

  insert into public.relief_agent_executions (
    scenario_id, revision, execution_id, run_id, agent, status, attempt, completed_at, payload
  )
  select p_scenario_id, next_revision, entry->>'id', entry->>'runId', entry->>'agent', entry->>'status',
    (entry->>'attempt')::integer, (entry->>'completedAt')::timestamptz, entry
  from jsonb_array_elements(p_executions) as entry;

  return p_state;
end;
$$;
