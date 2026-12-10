import { DomainError, requiresController, resources } from './model.ts'
import type {
  Actor, AgentExecution, Command, CommandOptions, CommandResult, Mission, OperationEvent, OperationState,
} from './model.ts'
import {
  assessRoute, availableStock, fitsStock, missionUnderway, runPlanning, stockIsValid, stockTotal, subtractStock, unmetStock, vehicleOccupied,
} from './planning.ts'

function requireRouteAndVehicle(state: OperationState, mission: Mission, now: Date) {
  const route = state.routes.find((item) => item.id === mission.routeId)
  const vehicle = state.vehicles.find((item) => item.id === mission.vehicleId)
  if (!route || !vehicle || route.zoneId !== mission.zoneId || route.supplierId !== mission.supplierId) {
    throw new DomainError('The route or vehicle assignment is incomplete. Run the agents again.', 409)
  }
  const risk = assessRoute(route, state.roadReports, now)
  if (!risk.dispatchable) throw new DomainError(risk.summary, 409)
  if (vehicle.availability !== 'available' || vehicleOccupied(state, vehicle.id, mission.id)) {
    throw new DomainError('The assigned vehicle is unavailable. Run the agents again.', 409)
  }
  return { route, vehicle }
}

function validateAssignment(state: OperationState, mission: Mission, now: Date) {
  const supplier = state.suppliers.find((item) => item.id === mission.supplierId)
  const zone = state.zones.find((item) => item.id === mission.zoneId)
  if (!supplier || !zone) throw new DomainError('The depot or zone assignment is incomplete. Run the agents again.', 409)
  if (mission.priority !== zone.severity) throw new DomainError('Zone priority changed since the mission was proposed.', 409)
  const { route, vehicle } = requireRouteAndVehicle(state, mission, now)
  if (!stockIsValid(mission.cargo) || stockTotal(mission.cargo) === 0
    || !Number.isSafeInteger(vehicle.capacity) || stockTotal(mission.cargo) > vehicle.capacity
    || !fitsStock(availableStock(state, supplier, mission.id), mission.cargo)
    || !fitsStock(unmetStock(state, zone, mission.id), mission.cargo)) {
    throw new DomainError('The proposed cargo exceeds current demand, stock or vehicle capacity. Run the agents again.', 409)
  }
  return { route, supplier, zone }
}

function validateApproval(mission: Mission, now: Date) {
  if (mission.status !== 'approved' || !mission.approval?.actorId
    || !Number.isFinite(Date.parse(mission.approval.at)) || Date.parse(mission.approval.at) > now.getTime()) {
    throw new DomainError('Current controller approval is required before dispatch.', 409)
  }
  return mission.approval
}

function validateApprovedAssignment(state: OperationState, mission: Mission, now: Date, evidenceRenewed = false) {
  const approval = validateApproval(mission, now)
  const assignment = validateAssignment(state, mission, now)
  if (evidenceRenewed || approval.evidenceAt !== assignment.route.evidence.observedAt) {
    throw new DomainError('Route evidence changed after approval. This mission requires replanning and approval.', 409)
  }
  return assignment
}

export async function applyCommand(
  previous: OperationState,
  command: Command,
  actor: Actor,
  options: CommandOptions,
): Promise<CommandResult> {
  if (!actor?.id?.trim() || (actor.role !== 'operator' && actor.role !== 'controller')) {
    throw new DomainError('This operation requires an authorised operator.', 403)
  }
  if (requiresController(command.type) && actor.role !== 'controller') {
    throw new DomainError('This operation requires a controller.', 403)
  }
  if (!options.requestId?.trim() || !Number.isFinite(options.now.getTime())) {
    throw new DomainError('A valid request identifier and operation time are required.')
  }

  const at = options.now.toISOString()
  let state = { ...previous, ...(options.external ? { external: options.external } : {}) }
  const events: OperationEvent[] = []
  const executions: AgentExecution[] = []

  function record(kind: OperationEvent['kind'], title: string, detail: string, entityId?: string) {
    events.push({
      id: `${options.requestId}:event:${events.length + 1}`, kind, title, detail, at, actorId: actor.id,
      ...(entityId ? { entityId } : {}),
    })
  }

  function reconcileMissions(renewedRouteId?: string) {
    const accepted = state.missions.filter((mission) => missionUnderway(mission) || mission.status === 'delivered')
    const updates = new Map<string, Mission>()
    for (const mission of accepted) {
      if (!missionUnderway(mission)) continue
      const route = state.routes.find(({ id }) => id === mission.routeId)
      const vehicle = state.vehicles.find(({ id }) => id === mission.vehicleId)
      const assessment = route && assessRoute(route, state.roadReports, options.now)
      const note = !assessment ? 'Assigned route evidence is missing.'
        : !assessment.dispatchable ? assessment.summary
          : vehicle?.availability !== 'available' ? 'Assigned vehicle has a new availability issue.' : undefined
      if (!note || mission.reviewNote === note) continue
      updates.set(mission.id, { ...mission, reviewNote: note, updatedAt: at })
      record('review', `Mission ${mission.id} needs field review`, note, mission.id)
    }

    const approved = state.missions.filter(({ status }) => status === 'approved')
      .sort((a, b) => (a.approval?.at ?? a.createdAt).localeCompare(b.approval?.at ?? b.createdAt) || a.id.localeCompare(b.id))
    const held = state.missions.filter(({ status }) => status === 'planned')
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))
    const pending = state.missions.filter(({ status }) => status === 'pending_approval')
    const validated = { ...state, missions: accepted }
    for (const mission of [...approved, ...held, ...pending]) {
      try {
        if (mission.status === 'approved') {
          validateApprovedAssignment(validated, mission, options.now, mission.routeId === renewedRouteId)
          accepted.push(mission)
        } else {
          validateAssignment(validated, mission, options.now)
          // Honor held drafts in this planning pass without reserving their cargo.
          if (mission.status === 'planned') accepted.push({ ...mission, status: 'approved' })
        }
      } catch (error) {
        if (!(error instanceof DomainError) || error.status !== 409) throw error
        const changed: Mission = { ...mission, status: 'replan_required', reviewNote: error.message, updatedAt: at }
        delete changed.approval
        updates.set(mission.id, changed)
        record('review', `Mission ${mission.id} requires replanning`, error.message, mission.id)
      }
    }
    if (updates.size) state = { ...state, missions: state.missions.map((mission) => updates.get(mission.id) ?? mission) }
  }

  async function plan(renewedRouteId?: string) {
    reconcileMissions(renewedRouteId)
    const planned = await runPlanning(state, options)
    state = { ...state, assessments: planned.assessments, missions: planned.missions, lastRunAt: at }
    executions.push(...planned.executions)
    const pending = planned.proposed.length
    const outstanding = planned.unfilled.length
    record('planning', 'Relief plan updated', `${pending} awaiting approval · ${outstanding} ${outstanding === 1 ? 'zone' : 'zones'} with unmet demand.`)
  }

  function setMission(next: Mission) {
    state = { ...state, missions: state.missions.map((mission) => mission.id === next.id ? next : mission) }
  }

  switch (command.type) {
    case 'run':
      await plan()
      break
    case 'inventory_update': {
      if (!resources.includes(command.resource) || !Number.isSafeInteger(command.quantity) || command.quantity < 0) {
        throw new DomainError('Select a resource and enter a non-negative whole inventory quantity.')
      }
      const supplier = state.suppliers.find(({ id }) => id === command.supplierId)
      if (!supplier) throw new DomainError('The requested depot was not found.', 404)
      const previousQuantity = supplier.inventory[command.resource]
      state = {
        ...state,
        suppliers: state.suppliers.map((item) => item.id === supplier.id
          ? { ...item, inventory: { ...item.inventory, [command.resource]: command.quantity } }
          : item),
      }
      record('inventory', 'Depot inventory updated', `${supplier.name} · ${command.resource} ${previousQuantity} → ${command.quantity}`, supplier.id)
      await plan()
      break
    }
    case 'road_update': {
      if (!['closed', 'open', 'unverified'].includes(command.status)
        || typeof command.note !== 'string' || command.note.trim().length > 500) {
        throw new DomainError('Select a road condition and use a report note of up to 500 characters.')
      }
      if (!state.routes.some(({ corridors }) => corridors.includes(command.corridorId))) {
        throw new DomainError('The requested road corridor was not found.', 404)
      }
      const note = command.note.trim()
      const prior = state.roadReports.find(({ corridorId }) => corridorId === command.corridorId)
      const reopening = command.status === 'open' && (prior?.status === 'closed' || prior?.status === 'unverified')
      const routes = reopening ? state.routes.map((route) => (
        route.corridors.includes(command.corridorId) && route.evidence?.status === 'confirmed_open'
          ? { ...route, evidence: { ...route.evidence, status: 'unverified' as const } }
          : route
      )) : state.routes
      state = {
        ...state, routes,
        roadReports: [
          { corridorId: command.corridorId, status: command.status, note, reportedAt: at, provenance: options.provenance, actorId: actor.id },
          ...state.roadReports.filter(({ corridorId }) => corridorId !== command.corridorId),
        ],
      }
      const title = command.status === 'closed' ? 'Road closure reported' : command.status === 'open' ? 'Road opening reported' : 'Road access awaiting verification'
      record('road', title, [command.corridorId, note, reopening && 'Fresh route-wide inspection required.'].filter(Boolean).join(' · '), command.corridorId)
      await plan()
      break
    }
    case 'confirm_route': {
      const note = typeof command.note === 'string' ? command.note.trim() : ''
      if (note.length < 3 || note.length > 240) {
        throw new DomainError('Enter a route inspection note of 3 to 240 characters.')
      }
      const route = state.routes.find(({ id }) => id === command.routeId)
      if (!route) throw new DomainError('The requested route was not found.', 404)
      state = {
        ...state,
        routes: state.routes.map((item) => item.id === route.id ? {
          ...item,
          evidence: { status: 'confirmed_open', observedAt: at, source: 'Exercise controller verification', provenance: 'exercise' },
        } : item),
      }
      record('road', 'Exercise route inspection recorded', `${route.name} · ${note}`, route.id)
      await plan(route.id)
      break
    }
    case 'zone_update': {
      if (!['critical', 'high', 'moderate'].includes(command.severity) || !Number.isSafeInteger(command.population)
        || command.population < 0 || !stockIsValid(command.demand)) {
        throw new DomainError('Select a severity and enter whole, non-negative population and demand values.')
      }
      const zone = state.zones.find(({ id }) => id === command.zoneId)
      if (!zone) throw new DomainError('The requested impact zone was not found.', 404)
      const { severity, population, demand: { water, meals, medical } } = command
      state = {
        ...state,
        zones: state.zones.map((item) => item.id === zone.id
          ? { ...item, severity, population, demand: { water, meals, medical } }
          : item),
      }
      record('incident', 'Affected zone updated', `${zone.name} · ${severity} priority · ${population} affected`, zone.id)
      await plan()
      break
    }
    case 'vehicle_update': {
      if (!['available', 'maintenance'].includes(command.availability)) throw new DomainError('Select a valid vehicle availability.')
      const vehicle = state.vehicles.find(({ id }) => id === command.vehicleId)
      if (!vehicle) throw new DomainError('The requested vehicle was not found.', 404)
      state = {
        ...state,
        vehicles: state.vehicles.map((item) => item.id === vehicle.id ? { ...item, availability: command.availability } : item),
      }
      record('fleet', 'Vehicle availability updated', `${vehicle.id} · ${command.availability}`, vehicle.id)
      await plan()
      break
    }
    case 'approve':
    case 'dispatch':
    case 'hold_mission':
    case 'submit_mission':
    case 'start_transit':
    case 'cancel_mission':
    case 'fail_mission':
    case 'deliver': {
      const mission = state.missions.find((item) => item.id === command.missionId)
      if (!mission) throw new DomainError('The requested mission was not found.', 404)
      const destination = state.zones.find(({ id }) => id === mission.zoneId)?.name ?? mission.zoneId
      if (command.type === 'approve') {
        if (mission.status !== 'pending_approval') throw new DomainError('Only pending missions can be approved.', 409)
        const { route } = validateAssignment(state, mission, options.now)
        setMission({
          ...mission, status: 'approved', updatedAt: at,
          approval: { actorId: actor.id, at, evidenceAt: route.evidence.observedAt },
        })
        record('approval', `Mission ${mission.id} approved`, `${destination} · ${mission.vehicleId}`, mission.id)
      } else if (command.type === 'dispatch') {
        const { supplier } = validateApprovedAssignment(state, mission, options.now)
        state = { ...state, suppliers: state.suppliers.map((item) => item.id === supplier.id
          ? { ...item, inventory: subtractStock(item.inventory, mission.cargo) }
          : item) }
        setMission({ ...mission, status: 'dispatched', updatedAt: at })
        record('dispatch', `Mission ${mission.id} dispatched`, `${destination} · ${mission.vehicleId}`, mission.id)
      } else if (command.type === 'hold_mission') {
        if (mission.status !== 'pending_approval') throw new DomainError('Only missions awaiting approval can be held as drafts.', 409)
        setMission({ ...mission, status: 'planned', updatedAt: at })
        record('planning', `Mission ${mission.id} held as planned`, `${destination} · ${mission.vehicleId}`, mission.id)
      } else if (command.type === 'submit_mission') {
        if (mission.status !== 'planned') throw new DomainError('Only planned missions can be submitted for approval.', 409)
        validateAssignment(state, mission, options.now)
        setMission({ ...mission, status: 'pending_approval', updatedAt: at })
        record('planning', `Mission ${mission.id} submitted for approval`, `${destination} · ${mission.vehicleId}`, mission.id)
      } else if (command.type === 'start_transit') {
        if (mission.status !== 'dispatched') throw new DomainError('Only dispatched missions can be marked en route.', 409)
        requireRouteAndVehicle(state, mission, options.now)
        setMission({ ...mission, status: 'en_route', updatedAt: at })
        record('dispatch', `Mission ${mission.id} departure recorded`, `${destination} · ${mission.vehicleId}`, mission.id)
      } else if (command.type === 'cancel_mission' || command.type === 'fail_mission') {
        const cancelling = command.type === 'cancel_mission'
        const note = typeof command.note === 'string' ? command.note.trim() : ''
        if (note.length < 3 || note.length > 240) throw new DomainError('Enter a mission status note of 3 to 240 characters.')
        if (cancelling) {
          if (!['planned', 'pending_approval', 'approved', 'replan_required'].includes(mission.status)) {
            throw new DomainError('Only pre-dispatch missions can be cancelled.', 409)
          }
        } else {
          if (!missionUnderway(mission)) throw new DomainError('Only dispatched or en-route missions can be marked failed.', 409)
          state = { ...state, vehicles: state.vehicles.map((vehicle) => vehicle.id === mission.vehicleId
            ? { ...vehicle, availability: 'maintenance' }
            : vehicle) }
        }
        const status = cancelling ? 'cancelled' : 'failed'
        setMission({ ...mission, status, reviewNote: note, updatedAt: at })
        record('review', `Mission ${mission.id} ${status}`, cancelling ? note : `${note} · ${mission.vehicleId} held for inspection.`, mission.id)
      } else {
        if (!missionUnderway(mission)) throw new DomainError('Only dispatched or en-route missions can be marked delivered.', 409)
        setMission({ ...mission, status: 'delivered', updatedAt: at })
        record('delivery', `Mission ${mission.id} delivered`, `${destination} · ${stockTotal(mission.cargo)} reported units`, mission.id)
      }
      break
    }
    default:
      throw new DomainError('That operation is not supported.')
  }

  const history = executions.concat(previous.executions)
  const recent = history.slice(0, 200)
  const splitRunId = history[recent.length]?.runId
  // Drop a run that crosses the snapshot limit so its retained trace contains every attempt.
  const complete = splitRunId && splitRunId === recent.at(-1)?.runId
    ? recent.filter(({ runId }) => runId !== splitRunId)
    : recent
  state = {
    ...state, revision: previous.revision + 1, updatedAt: at,
    events: [...events].reverse().concat(previous.events).slice(0, 160),
    executions: complete,
  }
  return { state, events, executions }
}
