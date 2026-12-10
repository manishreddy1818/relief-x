import { DomainError, resources } from './model.ts'
import type {
  AgentExecution, AgentId, CommandOptions, JsonObject, JsonValue, Mission, OperationState, RoadReport,
  Route, RouteAssessment, Severity, Stock, Supplier, Vehicle, Zone,
} from './model.ts'
import { getScenario } from './scenarios.ts'

const priority: Record<Severity, number> = { critical: 0, high: 1, moderate: 2 }
const knownProvenance = ['exercise', 'operator', 'external']
const reservingStatuses = new Set<Mission['status']>(['approved', 'dispatched', 'en_route'])
const committedStatuses = new Set<Mission['status']>([...reservingStatuses, 'delivered'])
const cargoOrder = ['medical', 'water', 'meals'] as const
const hour = 60 * 60 * 1000

export function stockTotal(stock: Stock): number {
  return resources.reduce((total, resource) => total + stock[resource], 0)
}

export function subtractStock(stock: Stock, cargo: Stock): Stock {
  return { water: stock.water - cargo.water, meals: stock.meals - cargo.meals, medical: stock.medical - cargo.medical }
}

function sumStock(items: Stock[]): Stock {
  return items.reduce((sum, stock) => ({
    water: sum.water + stock.water, meals: sum.meals + stock.meals, medical: sum.medical + stock.medical,
  }), { water: 0, meals: 0, medical: 0 })
}

export function fitsStock(available: Stock, cargo: Stock): boolean {
  return resources.every((resource) => available[resource] >= cargo[resource])
}

export function stockIsValid(value: unknown): value is Stock {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return resources.every((resource) => typeof record[resource] === 'number'
    && Number.isSafeInteger(record[resource]) && Number(record[resource]) >= 0)
}

export function availableStock(state: OperationState, supplier: Supplier, ignoreMissionId?: string): Stock {
  return state.missions
    .filter((mission) => mission.supplierId === supplier.id && mission.status === 'approved' && mission.id !== ignoreMissionId)
    .reduce((available, mission) => subtractStock(available, mission.cargo), { ...supplier.inventory })
}

export function unmetStock(state: OperationState, zone: Zone, ignoreMissionId?: string): Stock {
  const demand = state.missions
    .filter((mission) => mission.zoneId === zone.id && committedStatuses.has(mission.status) && mission.id !== ignoreMissionId)
    .reduce((remaining, mission) => subtractStock(remaining, mission.cargo), { ...zone.demand })
  return { water: Math.max(0, demand.water), meals: Math.max(0, demand.meals), medical: Math.max(0, demand.medical) }
}

export function vehicleOccupied(state: OperationState, vehicleId: string, ignoreMissionId?: string): boolean {
  return state.missions.some((mission) => mission.vehicleId === vehicleId
    && reservingStatuses.has(mission.status) && mission.id !== ignoreMissionId)
}

export function missionUnderway({ status }: Mission): boolean {
  return status === 'dispatched' || status === 'en_route'
}

export function hasValidRoutePoints(points: unknown): points is Route['points'] {
  if (!Array.isArray(points) || points.length < 2) return false
  for (const point of points) {
    if (!Array.isArray(point) || point.length !== 2) return false
    const [latitude, longitude] = point
    if (!Number.isFinite(latitude) || Math.abs(latitude) > 90 || !Number.isFinite(longitude) || Math.abs(longitude) > 180) return false
  }
  return true
}

export function assessRoute(route: Route, reports: RoadReport[], now: Date): RouteAssessment {
  const assessedAt = now.toISOString()
  function assessment(risk: RouteAssessment['risk'], summary: string): RouteAssessment {
    return { routeId: route.id, risk, dispatchable: risk === 'low' || risk === 'elevated', summary, assessedAt }
  }

  const latest = new Map<string, RoadReport>()
  for (const report of reports) {
    const previous = latest.get(report.corridorId)
    if (!previous || Date.parse(report.reportedAt) > Date.parse(previous.reportedAt)) latest.set(report.corridorId, report)
  }

  const relevant = route.corridors.map((corridor) => latest.get(corridor)).filter((report) => report !== undefined)
  const closure = relevant.find((report) => report.status === 'closed')
  if (closure) return assessment('blocked', `Closure reported on ${closure.corridorId}.`)
  const uncertain = relevant.find((report) => report.status !== 'open' || !knownProvenance.includes(report.provenance)
    || !Number.isFinite(Date.parse(report.reportedAt)) || Date.parse(report.reportedAt) > now.getTime())
  if (uncertain) return assessment('unknown', `Access on ${uncertain.corridorId} is unverified.`)

  const evidence = route.evidence
  const age = now.getTime() - Date.parse(evidence?.observedAt ?? '')
  const maximumAge = hour * (evidence?.provenance === 'exercise' ? 24 : 6)
  if (evidence?.status !== 'confirmed_open' || !evidence.source?.trim() || !knownProvenance.includes(evidence.provenance)
    || !Number.isFinite(age) || age < 0 || age > maximumAge || route.corridors.length === 0) {
    return assessment('unknown', 'Current route-wide access evidence is required.')
  }

  if (!Number.isFinite(route.distanceKm) || route.distanceKm <= 0 || !Number.isFinite(route.durationMin)
    || route.durationMin <= 0 || !hasValidRoutePoints(route.points)) return assessment('unknown', 'Route geometry and travel estimates are incomplete.')
  if (route.hazard === 'high') return assessment('high', 'High reported hazard exposure holds this route.')
  const provenance = evidence.provenance === 'exercise' ? 'Exercise' : evidence.provenance === 'operator' ? 'Operator-reported' : 'External'
  if (route.hazard === 'moderate') return assessment('elevated', `${provenance} access evidence. Elevated reported hazard exposure.`)
  if (route.hazard === 'low') return assessment('low', `${provenance} access evidence. Low reported hazard exposure.`)
  return assessment('unknown', 'Reported hazard exposure is missing.')
}

type Demand = { zoneId: string; severity: Severity; population: number; unmet: Stock }
type Supply = { supplierId: string; available: Stock; offers: { zoneId: string; cargo: Stock }[] }
type RouteChoice = { routeId: string; supplierId: string; zoneId: string; distanceKm: number; durationMin: number; risk: 'low' | 'elevated' }

function situationAgent(state: OperationState): Demand[] {
  return state.zones
    .map((zone) => ({ zoneId: zone.id, severity: zone.severity, population: zone.population, unmet: unmetStock(state, zone) }))
    .sort((a, b) => priority[a.severity] - priority[b.severity] || b.population - a.population || a.zoneId.localeCompare(b.zoneId))
}

function supplyAgent(state: OperationState, demands: Demand[]): Supply[] {
  return state.suppliers.map((supplier) => {
    const available = availableStock(state, supplier)
    const offers = demands
      .map(({ zoneId, unmet }) => ({ zoneId, cargo: fitCargo(unmet, available, stockTotal(unmet)) }))
      .filter(({ cargo }) => stockTotal(cargo) > 0)
    return { supplierId: supplier.id, available, offers }
  })
}

function routeAgent(state: OperationState, supplies: Supply[], now: Date) {
  const assessments = state.routes.map((route) => assessRoute(route, state.roadReports, now))
  const choices: RouteChoice[] = []
  for (const [index, route] of state.routes.entries()) {
    const { risk } = assessments[index]
    if (risk !== 'low' && risk !== 'elevated') continue
    if (!supplies.some((supply) => supply.supplierId === route.supplierId
      && supply.offers.some(({ zoneId }) => zoneId === route.zoneId))) continue
    choices.push({
      routeId: route.id, supplierId: route.supplierId, zoneId: route.zoneId, distanceKm: route.distanceKm, durationMin: route.durationMin, risk,
    })
  }
  return { assessments, choices }
}

function fitCargo(demand: Stock, supply: Stock, capacity: number): Stock {
  const cargo: Stock = { water: 0, meals: 0, medical: 0 }
  for (const resource of cargoOrder) {
    cargo[resource] = Math.max(0, Math.min(demand[resource], supply[resource], capacity))
    capacity -= cargo[resource]
  }
  return cargo
}

type Candidate = { route: RouteChoice; vehicle: Vehicle; cargo: Stock; units: number }
type FeasibleRoute = Pick<RouteChoice, 'routeId' | 'supplierId' | 'risk'> & { maxUnits: number }
type MissionProposal = {
  mission: Mission
  selection: {
    zonePriority: Severity
    routeRisk: RouteChoice['risk']
    distanceKm: number
    durationMin: number
    vehicleCapacity: number
    allocatedUnits: number
    depotStockBefore: Stock
    zoneDemandBefore: Stock
    alternatives: FeasibleRoute[]
  }
}

const selectionOrder = [
  'zonePriority', 'estimatedPopulation', 'zoneId', 'routeRisk', 'allocatedUnits',
  'distanceKm', 'durationMin', 'vehicleCapacity', 'routeId', 'vehicleId',
]

function compareCandidates(a: Candidate, b: Candidate): number {
  const risk = (route: RouteChoice) => route.risk === 'low' ? 0 : 1
  return risk(a.route) - risk(b.route)
    || b.units - a.units
    || a.route.distanceKm - b.route.distanceKm
    || a.route.durationMin - b.route.durationMin
    || a.vehicle.capacity - b.vehicle.capacity
    || a.route.routeId.localeCompare(b.route.routeId)
    || a.vehicle.id.localeCompare(b.vehicle.id)
}

function missionAgent(state: OperationState, demands: Demand[], supplies: Supply[], choices: RouteChoice[], now: string) {
  const held = state.missions.filter(({ status }) => status === 'planned')
  const vehicles = state.vehicles.filter((vehicle) => vehicle.availability === 'available'
    && Number.isSafeInteger(vehicle.capacity) && vehicle.capacity > 0 && !vehicleOccupied(state, vehicle.id)
    && !held.some((mission) => mission.vehicleId === vehicle.id))
  const stockByDepot = new Map(supplies.map((supply) => [supply.supplierId, supply.available]))
  const demandByZone = new Map(demands.map(({ zoneId, unmet }) => [zoneId, unmet]))
  for (const mission of held) {
    const supply = stockByDepot.get(mission.supplierId)
    const demand = demandByZone.get(mission.zoneId)
    if (supply && demand) {
      stockByDepot.set(mission.supplierId, subtractStock(supply, mission.cargo))
      demandByZone.set(mission.zoneId, subtractStock(demand, mission.cargo))
    }
  }
  const proposals: MissionProposal[] = []
  const unfilled: { zoneId: string; cargo: Stock }[] = []
  const existingDrafts = state.missions.filter((mission) => mission.status === 'pending_approval')
  let next = state.missions.reduce((max, mission) => {
    const number = Number(/^MS-(\d+)$/.exec(mission.id)?.[1] ?? 0)
    return Math.max(max, number)
  }, 0) + 1

  for (const demand of demands) {
    let remaining = demandByZone.get(demand.zoneId)!
    const approaches = choices.filter((route) => route.zoneId === demand.zoneId)
    while (stockTotal(remaining) > 0 && vehicles.length > 0) {
      let best: Candidate | undefined
      const feasibleRoutes: FeasibleRoute[] = []
      for (const route of approaches) {
        const supply = stockByDepot.get(route.supplierId)
        if (!supply) continue
        let maxUnits = 0
        for (const vehicle of vehicles) {
          const cargo = fitCargo(remaining, supply, vehicle.capacity)
          const candidate = { route, vehicle, cargo, units: stockTotal(cargo) }
          maxUnits = Math.max(maxUnits, candidate.units)
          if (candidate.units > 0 && (!best || compareCandidates(candidate, best) < 0)) best = candidate
        }
        if (maxUnits > 0) feasibleRoutes.push({ routeId: route.routeId, supplierId: route.supplierId, risk: route.risk, maxUnits })
      }
      if (!best) break

      const { route, vehicle, cargo } = best
      const prior = existingDrafts.find((mission) => mission.zoneId === demand.zoneId && mission.priority === demand.severity
        && mission.supplierId === route.supplierId && mission.routeId === route.routeId && mission.vehicleId === vehicle.id
        && resources.every((resource) => mission.cargo[resource] === cargo[resource]))
      const number = String(next).padStart(3, '0')
      const mission: Mission = prior ?? {
        id: `MS-${number}`, orderId: `RO-${number}`, zoneId: demand.zoneId, supplierId: route.supplierId,
        routeId: route.routeId, vehicleId: vehicle.id, cargo, priority: demand.severity,
        status: 'pending_approval', createdAt: now, updatedAt: now,
      }
      if (!prior) next += 1
      const supply = stockByDepot.get(route.supplierId)!
      if (!stockIsValid(cargo) || !fitsStock(remaining, cargo) || !fitsStock(supply, cargo) || stockTotal(cargo) > vehicle.capacity) {
        throw new DomainError('The proposed allocation did not pass validation.', 500)
      }
      proposals.push({
        mission,
        selection: {
          zonePriority: demand.severity, routeRisk: route.risk, distanceKm: route.distanceKm,
          durationMin: route.durationMin, vehicleCapacity: vehicle.capacity, allocatedUnits: best.units,
          depotStockBefore: supply, zoneDemandBefore: remaining,
          alternatives: feasibleRoutes.filter(({ routeId }) => routeId !== route.routeId),
        },
      })
      vehicles.splice(vehicles.indexOf(vehicle), 1)
      stockByDepot.set(route.supplierId, subtractStock(supply, cargo))
      remaining = subtractStock(remaining, cargo)
    }
    if (stockTotal(remaining) > 0) unfilled.push({ zoneId: demand.zoneId, cargo: remaining })
  }
  return { proposals, unfilled }
}

function isJson(value: unknown): value is JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return true
  if (typeof value === 'number') return Number.isFinite(value)
  if (Array.isArray(value)) return value.every(isJson)
  return typeof value === 'object' && Object.getPrototypeOf(value) === Object.prototype && Object.values(value).every(isJson)
}

function adviceSummary(result: unknown): string {
  if (!result || typeof result !== 'object' || Object.keys(result).length !== 1 || !('summary' in result) || typeof result.summary !== 'string') {
    throw new Error('Invalid advisory structure.')
  }
  const summary = result.summary.trim()
  if (!summary || summary.length > 420 || /\b(safe|safest|guaranteed|dispatch immediately|cleared to dispatch|verified open|hazard[- ]free)\b/i.test(summary)) {
    throw new Error('Advisory did not pass validation.')
  }
  return summary
}

async function getAdvice(advise: NonNullable<CommandOptions['advise']>, input: Parameters<typeof advise>[0]) {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      advise(input),
      new Promise<never>((_resolve, reject) => { timer = setTimeout(() => reject(new Error('Advisory timed out.')), 4000) }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

export async function runPlanning(state: OperationState, options: CommandOptions) {
  const executions: AgentExecution[] = []
  const commandTime = options.now.getTime()
  const clockStart = performance.now()
  const elapsed = () => Math.round(performance.now() - clockStart)
  const at = (milliseconds: number) => new Date(commandTime + milliseconds).toISOString()
  const zoneNames = new Map(state.zones.map(({ id, name }) => [id, name]))
  const depotNames = new Map(state.suppliers.map(({ id, name }) => [id, name]))
  const routeNames = new Map(state.routes.map(({ id, name }) => [id, name]))

  type Notes = Required<Pick<AgentExecution, 'inputSummary' | 'recommendations' | 'warnings'>>
  async function recordAgent(agent: AgentId, stageStart: number, summary: string, output: JsonObject, notes: Notes) {
    if (!isJson(output)) throw new DomainError('An agent returned invalid operational data.', 500)

    let attemptStart = stageStart
    function record(attempt: number, status: AgentExecution['status'], executionSummary: string, advisory?: string) {
      const completed = elapsed()
      const execution: AgentExecution = {
        id: `${options.requestId}:${agent}:${attempt}`, runId: options.requestId, agent, status, attempt,
        startedAt: at(attemptStart), completedAt: at(completed), durationMs: completed - attemptStart,
        summary: executionSummary, inputSummary: notes.inputSummary,
        recommendations: status === 'completed' ? notes.recommendations : [],
        warnings: status === 'completed' ? notes.warnings : [...notes.warnings, executionSummary],
        output: advisory ? { ...output, advisory } : output, reasoningSource: advisory ? 'model' : 'deterministic',
      }
      executions.push(execution)
      options.onExecution?.(execution)
    }

    if (!options.advise) {
      record(1, 'completed', summary)
      return
    }

    for (const attempt of [1, 2]) {
      let advisory: string
      try {
        advisory = adviceSummary(await getAdvice(options.advise, { agent, summary, output: structuredClone(output) }))
      } catch {
        record(attempt, attempt === 1 ? 'retrying' : 'failed',
          attempt === 1 ? 'Advisory unavailable. Retrying.' : 'Advisory unavailable. Continuing with the deterministic result.')
        attemptStart = elapsed()
        continue
      }
      record(attempt, 'completed', summary, advisory)
      return
    }
    record(3, 'completed', summary)
  }

  const situationStart = elapsed()
  const demands = situationAgent(state)
  const scenario = getScenario(state.scenarioId)
  const totalUnmet = sumStock(demands.map(({ unmet }) => unmet))
  const affected = demands.filter(({ unmet }) => stockTotal(unmet) > 0)
  await recordAgent('situation', situationStart, `${demands.length} affected zones assessed`, {
    disaster: { kind: scenario.kind, region: scenario.region, condition: scenario.condition, provenance: 'exercise' },
    zones: demands, totalUnmet,
    ...(state.external?.weather ? { weatherContext: { ...state.external.weather } } : {}),
  }, {
    inputSummary: `${demands.length} affected zones and ${state.missions.filter(({ status }) => committedStatuses.has(status)).length} committed missions reviewed for the ${scenario.kind.toLowerCase()} exercise.`,
    recommendations: affected.slice(0, 4).map(({ zoneId, unmet }) => `Review ${stockTotal(unmet)} unmet units at ${zoneNames.get(zoneId) ?? zoneId}.`),
    warnings: affected.filter(({ severity }) => severity === 'critical')
      .map(({ zoneId }) => `${zoneNames.get(zoneId) ?? zoneId} has outstanding critical-priority demand.`),
  })
  const supplyStart = elapsed()
  const supplies = supplyAgent(state, demands)
  const shortage = subtractStock(totalUnmet, sumStock(supplies.map(({ available }) => available)))
  const stockShortfall = { water: Math.max(0, shortage.water), meals: Math.max(0, shortage.meals), medical: Math.max(0, shortage.medical) }
  await recordAgent('supply', supplyStart, `${supplies.length} depots matched · ${stockTotal(stockShortfall)} units short`, {
    depots: supplies, stockShortfall,
  }, {
    inputSummary: `${demands.length} zone demand assessments compared with ${supplies.length} depot inventories and existing stock reservations.`,
    recommendations: supplies.flatMap(({ supplierId, offers }) => offers.slice(0, 1).map(({ zoneId, cargo }) => (
      `Review ${stockTotal(cargo)} units from ${depotNames.get(supplierId) ?? supplierId} for ${zoneNames.get(zoneId) ?? zoneId}.`
    ))),
    warnings: resources.filter((resource) => stockShortfall[resource] > 0)
      .map((resource) => `Available ${resource} stock is ${stockShortfall[resource]} units below outstanding demand.`),
  })
  const routeStart = elapsed()
  const routes = routeAgent(state, supplies, options.now)
  await recordAgent('route', routeStart, `${routes.assessments.length} routes assessed · ${routes.assessments.filter(({ dispatchable }) => dispatchable).length} eligible for review`, {
    assessments: routes.assessments.map((assessment) => ({ ...assessment })),
    candidateRoutes: routes.choices,
    ...(state.external?.routing ? { routingContext: { ...state.external.routing } } : {}),
  }, {
    inputSummary: `${routes.assessments.length} route records and ${state.roadReports.length} corridor reports checked against ${supplies.reduce((count, depot) => count + depot.offers.length, 0)} depot offers.`,
    recommendations: routes.choices.slice(0, 5).map(({ routeId, distanceKm, risk }) => (
      `Review ${routeNames.get(routeId) ?? routeId} · ${distanceKm} km · ${risk} reported risk.`
    )),
    warnings: routes.assessments.filter(({ dispatchable }) => !dispatchable)
      .map(({ routeId, summary }) => `${routeNames.get(routeId) ?? routeId} · ${summary}`),
  })
  const missionStart = elapsed()
  const { proposals, unfilled } = missionAgent(state, demands, supplies, routes.choices, at(0))
  const proposed = proposals.map(({ mission }) => mission)
  await recordAgent('mission', missionStart, `${proposed.length} relief ${proposed.length === 1 ? 'order' : 'orders'} ready for approval`, {
    selectionOrder,
    proposals: proposals.map(({ mission: { id, orderId, routeId, supplierId, vehicleId, zoneId, cargo, status }, selection }) => (
      { id, orderId, routeId, supplierId, vehicleId, zoneId, cargo, status, selection }
    )),
    unmetAfterPlanning: unfilled,
  }, {
    inputSummary: `${routes.choices.length} eligible routes, ${state.vehicles.length} vehicle records and ${state.missions.filter(({ status }) => status === 'planned').length} held drafts considered.`,
    recommendations: proposals.map(({ mission: { id, zoneId, supplierId, vehicleId }, selection }) => (
      `Review ${id} for ${selection.allocatedUnits} units from ${depotNames.get(supplierId) ?? supplierId} to ${zoneNames.get(zoneId) ?? zoneId} via a route with ${selection.routeRisk} reported risk, using ${vehicleId}.`
    )),
    warnings: unfilled.map(({ zoneId, cargo }) => `${zoneNames.get(zoneId) ?? zoneId} has ${stockTotal(cargo)} units unassigned after planning.`),
  })
  const proposalIds = new Set(proposed.map(({ id }) => id))
  const history = state.missions.filter((mission) => !proposalIds.has(mission.id)).map((mission): Mission => (
    mission.status === 'pending_approval' ? { ...mission, status: 'superseded', updatedAt: at(0) } : mission
  ))
  return { executions, assessments: routes.assessments, missions: [...proposed, ...history], proposed, unfilled }
}
