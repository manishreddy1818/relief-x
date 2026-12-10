import { z } from 'npm:zod@4.3.6'
import { DomainError, resources, scenarioIds } from '../_shared/relief/model.ts'
import type { Command, OperationRequest } from '../_shared/relief/model.ts'

const entityId = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,99}$/)
const quantity = z.number().int().min(0).max(1_000_000_000)
const bodyLimitBytes = 16_384

const commandSchema: z.ZodType<Command> = z.discriminatedUnion('type', [
  z.strictObject({ type: z.literal('run') }),
  z.strictObject({ type: z.literal('inventory_update'), supplierId: entityId, resource: z.enum(resources), quantity }),
  z.strictObject({
    type: z.literal('road_update'),
    corridorId: z.string().trim().min(1).max(150),
    status: z.enum(['closed', 'open', 'unverified']),
    note: z.string().trim().min(1).max(500),
  }),
  z.strictObject({ type: z.literal('confirm_route'), routeId: entityId, note: z.string().trim().min(3).max(240) }),
  z.strictObject({
    type: z.literal('zone_update'),
    zoneId: entityId,
    severity: z.enum(['critical', 'high', 'moderate']),
    population: quantity,
    demand: z.strictObject({ water: quantity, meals: quantity, medical: quantity }),
  }),
  z.strictObject({ type: z.literal('vehicle_update'), vehicleId: entityId, availability: z.enum(['available', 'maintenance']) }),
  z.strictObject({ type: z.enum(['approve', 'dispatch', 'deliver']), missionId: entityId }),
  z.strictObject({ type: z.enum(['hold_mission', 'submit_mission', 'start_transit']), missionId: entityId }),
  z.strictObject({
    type: z.enum(['cancel_mission', 'fail_mission']), missionId: entityId, note: z.string().trim().min(3).max(240),
  }),
])

const requestSchema: z.ZodType<OperationRequest> = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('snapshot'), scenarioId: z.enum(scenarioIds) }),
  z.strictObject({
    action: z.literal('command'),
    scenarioId: z.enum(scenarioIds),
    requestId: z.uuid(),
    expectedRevision: z.number().int().min(0).max(2_147_483_646),
    command: commandSchema,
  }),
])

export function parseOperationRequest(body: unknown): OperationRequest {
  const result = requestSchema.safeParse(body)
  if (result.success) return result.data
  const field = result.error.issues[0]?.path.map(String).join('.')
  throw new DomainError(field ? `Invalid value for ${field}.` : 'Invalid operations request.')
}

export async function readOperationRequest(request: Request): Promise<OperationRequest> {
  const reader = request.body?.getReader()
  if (!reader) throw new DomainError('Expected a JSON operations request.')
  const decoder = new TextDecoder('utf-8', { fatal: true })
  let bytesRead = 0
  let raw = ''

  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      bytesRead += value.byteLength
      if (bytesRead > bodyLimitBytes) throw new DomainError('The request body is too large.', 413)
      raw += decoder.decode(value, { stream: true })
    }
    return parseOperationRequest(JSON.parse(raw + decoder.decode()))
  } catch (error) {
    void reader.cancel().catch(() => {})
    if (error instanceof DomainError) throw error
    throw new DomainError('Expected a JSON operations request.')
  } finally {
    reader.releaseLock()
  }
}

export function isSameCommand(stored: unknown, command: Command): boolean {
  const parsed = commandSchema.safeParse(stored)
  return parsed.success && JSON.stringify(parsed.data) === JSON.stringify(command)
}

export function requiredBearerToken(headers: Headers): string {
  const match = /^Bearer ([^\s]+)$/i.exec(headers.get('Authorization') ?? '')
  if (!match) throw new DomainError('Sign in to access the shared exercise.', 401)
  return match[1]
}
