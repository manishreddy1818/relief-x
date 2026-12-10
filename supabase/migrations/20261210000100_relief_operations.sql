create table public.relief_memberships (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('viewer', 'operator', 'controller')),
  created_at timestamptz not null default now()
);

create table public.relief_workspaces (
  scenario_id text primary key check (scenario_id in (
    'chennai-flood', 'bhuj-earthquake', 'odisha-cyclone', 'bengaluru-disruption'
  )),
  revision integer not null check (revision >= 0),
  state jsonb not null check (
    (state->>'scenarioId') is not distinct from scenario_id
    and jsonb_typeof(state->'revision') is not distinct from 'number'
    and (state->>'revision') is not distinct from revision::text
  ),
  updated_at timestamptz not null default now()
);

create table public.relief_commands (
  scenario_id text not null references public.relief_workspaces (scenario_id),
  request_id uuid not null,
  actor_id uuid not null,
  actor_role text not null check (actor_role in ('operator', 'controller')),
  revision integer not null check (revision > 0),
  command jsonb not null,
  created_at timestamptz not null default now(),
  primary key (scenario_id, request_id),
  unique (scenario_id, revision)
);

create table public.relief_events (
  scenario_id text not null,
  revision integer not null,
  event_id text not null,
  actor_id uuid not null,
  kind text not null check (kind in (
    'incident', 'inventory', 'road', 'fleet', 'planning', 'approval', 'dispatch', 'delivery', 'review'
  )),
  occurred_at timestamptz not null,
  payload jsonb not null,
  primary key (scenario_id, event_id),
  foreign key (scenario_id, revision) references public.relief_commands (scenario_id, revision)
);

create table public.relief_agent_executions (
  scenario_id text not null,
  revision integer not null,
  execution_id text not null,
  run_id text not null,
  agent text not null check (agent in ('situation', 'supply', 'route', 'mission')),
  status text not null check (status in ('completed', 'retrying', 'failed')),
  attempt integer not null check (attempt > 0),
  completed_at timestamptz not null,
  payload jsonb not null,
  primary key (scenario_id, execution_id),
  foreign key (scenario_id, revision) references public.relief_commands (scenario_id, revision)
);

create index relief_events_revision on public.relief_events (scenario_id, revision);
create index relief_agent_executions_revision on public.relief_agent_executions (scenario_id, revision);

alter table public.relief_memberships enable row level security;
alter table public.relief_workspaces enable row level security;
alter table public.relief_commands enable row level security;
alter table public.relief_events enable row level security;
alter table public.relief_agent_executions enable row level security;

revoke all on public.relief_memberships, public.relief_workspaces, public.relief_commands,
  public.relief_events, public.relief_agent_executions from public, anon, authenticated, service_role;
grant select on public.relief_memberships, public.relief_workspaces, public.relief_commands,
  public.relief_events, public.relief_agent_executions to authenticated, service_role;

create policy relief_membership_read_own on public.relief_memberships for select to authenticated
  using (user_id = (select auth.uid()));

create policy relief_workspaces_read_member on public.relief_workspaces for select to authenticated
  using (exists (select 1 from public.relief_memberships where user_id = (select auth.uid())));

create policy relief_commands_read_member on public.relief_commands for select to authenticated
  using (exists (select 1 from public.relief_memberships where user_id = (select auth.uid())));

create policy relief_events_read_member on public.relief_events for select to authenticated
  using (exists (select 1 from public.relief_memberships where user_id = (select auth.uid())));

create policy relief_executions_read_member on public.relief_agent_executions for select to authenticated
  using (exists (select 1 from public.relief_memberships where user_id = (select auth.uid())));

alter publication supabase_realtime add table public.relief_workspaces;

create function public.relief_initialize(p_scenario_id text, p_state jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  snapshot jsonb;
begin
  insert into public.relief_workspaces (scenario_id, revision, state)
  values (p_scenario_id, 0, p_state)
  on conflict (scenario_id) do nothing;

  select state into strict snapshot from public.relief_workspaces where scenario_id = p_scenario_id;
  return snapshot;
end;
$$;

create function public.relief_commit(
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
    'run', 'inventory_update', 'road_update', 'confirm_route', 'zone_update', 'vehicle_update', 'approve', 'dispatch', 'deliver'
  ) then
    raise exception 'Unknown operations command' using errcode = '22023';
  end if;

  select role into member_role from public.relief_memberships where user_id = p_actor_id for share;
  if member_role is null or member_role = 'viewer'
    or (action_type in ('confirm_route', 'approve', 'dispatch') and member_role <> 'controller') then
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

revoke all on function public.relief_initialize(text, jsonb) from public, anon, authenticated;
revoke all on function public.relief_commit(text, uuid, integer, uuid, jsonb, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.relief_initialize(text, jsonb) to service_role;
grant execute on function public.relief_commit(text, uuid, integer, uuid, jsonb, jsonb, jsonb, jsonb) to service_role;
