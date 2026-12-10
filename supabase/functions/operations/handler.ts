import { createClient } from 'npm:@supabase/supabase-js@2.120.0'
import type { PostgrestError, SupabaseClient } from 'npm:@supabase/supabase-js@2.120.0'
import { corsHeaders } from 'npm:@supabase/supabase-js@2.120.0/cors'
import { applyCommand } from '../_shared/relief/engine.ts'
import { DomainError } from '../_shared/relief/model.ts'
import type { Actor, Command, OperationRequest, OperationResponse, OperationState, ScenarioId } from '../_shared/relief/model.ts'
import { createScenarioState } from '../_shared/relief/scenarios.ts'
import { createAdviser, getExternalContext } from './providers.ts'
import { isSameCommand, parseOperationRequest, requiredBearerToken } from './request.ts'

const headers = {
  ...corsHeaders,
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

const planningCommands: Command['type'][] = ['run', 'inventory_update', 'road_update', 'confirm_route', 'zone_update', 'vehicle_update']
const controllerCommands: Command['type'][] = ['confirm_route', 'approve', 'dispatch', 'cancel_mission']

function json(data: OperationResponse | { error: string }, status = 200): Response {
  return Response.json(data, { status, headers })
}

function databaseFailure(error: PostgrestError, operation: string): never {
  if (error.code === '42501') throw new DomainError('Your role cannot perform this operation.', 403)
  if (error.code === '40001') throw new DomainError(error.message, 409)
  console.error(`Relief database ${operation} failed`, error.code)
  throw new DomainError('The shared exercise database is unavailable.', 503)
}

function serviceClient(): SupabaseClient {
  const url = Deno.env.get('SUPABASE_URL')
  const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new DomainError('The exercise backend is unavailable.', 503)
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
}

async function requireMember(service: SupabaseClient, token: string): Promise<Actor> {
  const { data, error } = await service.auth.getUser(token)
  if (error?.status && error.status >= 500) throw new DomainError('Supabase Auth is temporarily unavailable.', 503)
  if (error || !data.user) throw new DomainError('Your session expired. Sign in again.', 401)

  const membership = await service.from('relief_memberships').select('role').eq('user_id', data.user.id).maybeSingle()
  if (membership.error) databaseFailure(membership.error, 'membership lookup')
  const role: unknown = membership.data?.role
  if (role !== 'viewer' && role !== 'operator' && role !== 'controller') throw new DomainError('This account has no exercise membership.', 403)
  return { id: data.user.id, role }
}

async function readState(service: SupabaseClient, scenarioId: ScenarioId): Promise<OperationState> {
  const { data, error } = await service.from('relief_workspaces').select('state').eq('scenario_id', scenarioId).maybeSingle()
  if (error) databaseFailure(error, 'snapshot read')
  if (data) return data.state as OperationState

  const initial = await service.rpc('relief_initialize', { p_scenario_id: scenarioId, p_state: createScenarioState(scenarioId) })
  if (initial.error) databaseFailure(initial.error, 'workspace initialization')
  return initial.data as OperationState
}

function requireCommandRole(actor: Actor, command: Command): void {
  if (actor.role === 'viewer') throw new DomainError('Your role can view this exercise only.', 403)
  if (controllerCommands.includes(command.type) && actor.role !== 'controller') {
    throw new DomainError('This operation requires a controller.', 403)
  }
}

async function runCommand(
  service: SupabaseClient,
  actor: Actor,
  payload: Extract<OperationRequest, { action: 'command' }>,
): Promise<OperationState> {
  const { scenarioId, requestId, expectedRevision, command } = payload
  requireCommandRole(actor, command)
  const state = await readState(service, scenarioId)

  const previous = await service.from('relief_commands').select('actor_id, command')
    .eq('scenario_id', scenarioId).eq('request_id', requestId).maybeSingle()
  if (previous.error) databaseFailure(previous.error, 'request replay lookup')
  if (previous.data) {
    if (previous.data.actor_id !== actor.id || !isSameCommand(previous.data.command, command)) {
      throw new DomainError('The request ID belongs to a different command.', 409)
    }
    return readState(service, scenarioId)
  }
  if (expectedRevision !== state.revision) throw new DomainError('The exercise changed. Refresh and retry the operation.', 409)

  const plans = planningCommands.includes(command.type)
  const external = plans ? await getExternalContext(state) : undefined
  const result = await applyCommand(state, command, actor, {
    requestId,
    now: new Date(),
    provenance: 'operator',
    external,
    advise: plans ? createAdviser() : undefined,
  })
  const committed = await service.rpc('relief_commit', {
    p_scenario_id: scenarioId,
    p_actor_id: actor.id,
    p_request_id: requestId,
    p_expected_revision: expectedRevision,
    p_command: command,
    p_state: result.state,
    p_events: result.events,
    p_executions: result.executions,
  })
  if (committed.error) databaseFailure(committed.error, 'command commit')
  return committed.data as OperationState
}

async function readPayload(request: Request): Promise<OperationRequest> {
  const raw = await request.text()
  if (raw.length > 16_384) throw new DomainError('The request body is too large.', 413)
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    throw new DomainError('Expected a JSON operations request.')
  }
  return parseOperationRequest(value)
}

export async function handleOperation(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (request.method !== 'POST') return json({ error: 'Use POST for operations requests.' }, 405)

  try {
    const token = requiredBearerToken(request.headers)
    const payload = await readPayload(request)
    const service = serviceClient()
    const actor = await requireMember(service, token)
    const state = payload.action === 'snapshot'
      ? await readState(service, payload.scenarioId)
      : await runCommand(service, actor, payload)
    return json({ actor, state })
  } catch (error) {
    if (error instanceof DomainError) return json({ error: error.message }, error.status)
    console.error('Unexpected relief operations failure', error instanceof Error ? error.name : typeof error)
    return json({ error: 'The operation could not be completed.' }, 500)
  }
}
