export const scenarioIds = [
  'chennai-flood', 'bhuj-earthquake', 'odisha-cyclone', 'bengaluru-disruption',
] as const
export type ScenarioId = typeof scenarioIds[number]

export const resources = ['water', 'meals', 'medical'] as const
export type Resource = typeof resources[number]
export type Stock = Record<Resource, number>
export type Position = [latitude: number, longitude: number]
export type Severity = 'critical' | 'high' | 'moderate'
export type Role = 'viewer' | 'operator' | 'controller'
export type Provenance = 'exercise' | 'operator' | 'external'
export type Availability = 'available' | 'maintenance'

export interface Scenario {
  id: ScenarioId
  name: string
  kind: string
  region: string
  incidentId: string
  center: Position
  mapLabel: string
  condition: string
}

export interface Zone {
  id: string
  name: string
  district: string
  position: Position
  radiusMeters: number
  population: number
  severity: Severity
  demand: Stock
  notes: string
}

export interface Supplier {
  id: string
  name: string
  district: string
  position: Position
  inventory: Stock
}

export interface Vehicle {
  id: string
  name: string
  kind: 'Medium truck' | 'Heavy truck' | 'Utility van'
  capacity: number
  availability: Availability
  depotId?: string
}

export type RoadStatus = 'closed' | 'open' | 'unverified'
export interface RoadReport {
  corridorId: string
  status: RoadStatus
  note: string
  reportedAt: string
  provenance: Provenance
  actorId: string
}

export interface Route {
  id: string
  name: string
  supplierId: string
  zoneId: string
  points: Position[]
  distanceKm: number
  durationMin: number
  corridors: string[]
  hazard: 'low' | 'moderate' | 'high'
  evidence: {
    status: 'confirmed_open' | 'unverified'
    observedAt: string
    source: string
    provenance: Provenance
  }
}

export type Risk = 'low' | 'elevated' | 'high' | 'unknown' | 'blocked'
export interface RouteAssessment {
  routeId: string
  risk: Risk
  dispatchable: boolean
  summary: string
  assessedAt: string
}

export type MissionStatus =
  | 'planned' | 'pending_approval' | 'approved' | 'dispatched' | 'en_route'
  | 'delivered' | 'failed' | 'cancelled' | 'replan_required' | 'superseded'
export interface Mission {
  id: string
  orderId: string
  zoneId: string
  supplierId: string
  routeId: string
  vehicleId: string
  cargo: Stock
  priority: Severity
  status: MissionStatus
  createdAt: string
  updatedAt: string
  approval?: { actorId: string; at: string; evidenceAt: string }
  reviewNote?: string
}

export const agentIds = ['situation', 'supply', 'route', 'mission'] as const
export type AgentId = typeof agentIds[number]
export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue }
export type JsonObject = { [key: string]: JsonValue }
export interface AgentExecution {
  id: string
  runId: string
  agent: AgentId
  status: 'completed' | 'retrying' | 'failed'
  attempt: number
  startedAt: string
  completedAt: string
  summary: string
  output: JsonObject
  reasoningSource: 'deterministic' | 'model'
  inputSummary?: string
  recommendations?: string[]
  warnings?: string[]
  durationMs?: number
}

export type EventKind = 'incident' | 'inventory' | 'road' | 'fleet' | 'planning' | 'approval' | 'dispatch' | 'delivery' | 'review'
export interface OperationEvent {
  id: string
  kind: EventKind
  title: string
  detail: string
  at: string
  actorId: string
  entityId?: string
}

export interface WeatherObservation {
  provenance: 'external'
  provider: string
  observedAt: string
  temperatureC: number
  precipitationMm: number
  windKph: number
}

export interface RoutingObservation {
  provenance: 'external'
  provider: string
  observedAt: string
  routeId: string
  distanceKm: number
  durationMin: number
}

export interface ExternalContext {
  weather?: WeatherObservation
  routing?: RoutingObservation
}

export interface OperationState {
  scenarioId: ScenarioId
  revision: number
  updatedAt: string
  lastRunAt?: string
  external?: ExternalContext
  zones: Zone[]
  suppliers: Supplier[]
  vehicles: Vehicle[]
  routes: Route[]
  roadReports: RoadReport[]
  assessments: RouteAssessment[]
  missions: Mission[]
  executions: AgentExecution[]
  events: OperationEvent[]
}

export interface Actor {
  id: string
  role: Role
}

export type Command =
  | { type: 'run' }
  | { type: 'inventory_update'; supplierId: string; resource: Resource; quantity: number }
  | { type: 'road_update'; corridorId: string; status: RoadStatus; note: string }
  | { type: 'confirm_route'; routeId: string; note: string }
  | { type: 'zone_update'; zoneId: string; severity: Severity; population: number; demand: Stock }
  | { type: 'vehicle_update'; vehicleId: string; availability: Availability }
  | { type: 'approve' | 'dispatch' | 'deliver'; missionId: string }
  | { type: 'hold_mission' | 'submit_mission' | 'start_transit'; missionId: string }
  | { type: 'cancel_mission' | 'fail_mission'; missionId: string; note: string }

const planningCommands = new Set<Command['type']>(['run', 'inventory_update', 'road_update', 'confirm_route', 'zone_update', 'vehicle_update'])
const controllerCommands = new Set<Command['type']>(['confirm_route', 'approve', 'dispatch', 'cancel_mission'])

export function isPlanningCommand(type: Command['type']): boolean {
  return planningCommands.has(type)
}

export function requiresController(type: Command['type']): boolean {
  return controllerCommands.has(type)
}

export type OperationRequest =
  | { action: 'snapshot'; scenarioId: ScenarioId }
  | { action: 'command'; scenarioId: ScenarioId; requestId: string; expectedRevision: number; command: Command }

export interface OperationResponse {
  state: OperationState
  actor: Actor
}

export interface CommandResult {
  state: OperationState
  events: OperationEvent[]
  executions: AgentExecution[]
}

export interface AdvisoryInput {
  agent: AgentId
  summary: string
  output: JsonObject
}

export interface CommandOptions {
  now: Date
  requestId: string
  provenance: 'exercise' | 'operator'
  external?: ExternalContext
  advise?: (input: AdvisoryInput) => Promise<unknown>
  onExecution?: (execution: AgentExecution) => void
}

export class DomainError extends Error {
  readonly status: number

  constructor(message: string, status = 400) {
    super(message)
    this.name = 'DomainError'
    this.status = status
  }
}
