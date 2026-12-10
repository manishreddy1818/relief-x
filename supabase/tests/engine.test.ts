import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyCommand } from '../functions/_shared/relief/engine.ts'
import type { Actor, CommandOptions, OperationState, Route, Stock } from '../functions/_shared/relief/model.ts'
import { assessRoute } from '../functions/_shared/relief/planning.ts'
import { createScenarioState } from '../functions/_shared/relief/scenarios.ts'

const now = new Date('2026-12-10T09:00:00.000Z')
const timestamp = now.toISOString()
const controller: Actor = { id: 'controller-a', role: 'controller' }
const operator: Actor = { id: 'operator-b', role: 'operator' }
const stock = (water: number, meals: number, medical: number): Stock => ({ water, meals, medical })
const options = (requestId: string, at = now): CommandOptions => ({ now: at, requestId, provenance: 'exercise' })

function fixture(): OperationState {
  function route(id: string, supplierId: string, corridor: string, hazard: Route['hazard'], distanceKm: number): Route {
    return {
      id, supplierId, zoneId: 'ward', name: id, corridors: [corridor],
      points: [[13, 80], [13.01, 80.01]], distanceKm, durationMin: 20, hazard,
      evidence: { status: 'confirmed_open', source: 'Exercise field desk', provenance: 'exercise', observedAt: timestamp },
    }
  }
  return {
    scenarioId: 'chennai-flood', revision: 0, updatedAt: timestamp,
    zones: [{ id: 'ward', name: 'Central Ward', district: 'Demo', position: [13.01, 80.01],
      radiusMeters: 500, population: 105, severity: 'critical', demand: stock(100, 30, 5), notes: '' }],
    suppliers: [
      { id: 'depot-a', name: 'Depot A', district: 'Demo', position: [13, 80], inventory: stock(68, 25, 5) },
      { id: 'depot-b', name: 'Depot B', district: 'Demo', position: [13.02, 80], inventory: stock(150, 90, 10) },
    ],
    vehicles: [
      { id: 'RX-01', name: 'Large', kind: 'Medium truck', capacity: 110, availability: 'available' },
      { id: 'RX-02', name: 'Small', kind: 'Utility van', capacity: 70, availability: 'available' },
      { id: 'RX-03', name: 'Maintenance', kind: 'Heavy truck', capacity: 200, availability: 'maintenance' },
    ],
    routes: [route('direct', 'depot-a', 'Main Road', 'low', 8), route('alternative', 'depot-b', 'Bypass', 'moderate', 12)],
    roadReports: [], assessments: [], missions: [], executions: [], events: [],
  }
}

test('passes structured data through four agents and plans within inventory and distinct vehicle limits', async () => {
  const initial = fixture()
  const result = await applyCommand(initial, { type: 'run' }, operator, options('plan'))
  assert.deepEqual(result.executions.map(({ agent, status }) => [agent, status]), [
    ['situation', 'completed'], ['supply', 'completed'], ['route', 'completed'], ['mission', 'completed'],
  ])
  for (const execution of result.executions) {
    assert.ok(Object.keys(JSON.parse(JSON.stringify(execution.output))).length > 0)
    assert.equal(execution.runId, 'plan')
  }
  assert.deepEqual(result.state.missions.map(({ status, routeId, vehicleId, cargo }) => ({ status, routeId, vehicleId, cargo })), [
    { status: 'pending_approval', routeId: 'direct', vehicleId: 'RX-01', cargo: stock(68, 25, 5) },
    { status: 'pending_approval', routeId: 'alternative', vehicleId: 'RX-02', cargo: stock(32, 5, 0) },
  ])
  assert.deepEqual(result.state.suppliers, initial.suppliers)
  assert.equal(result.state.revision, 1)
  assert.equal(result.events.at(-1)?.kind, 'planning')
  const repeated = await applyCommand(initial, { type: 'run' }, operator, options('plan'))
  assert.deepEqual(repeated.state.missions, result.state.missions)
  assert.deepEqual(repeated.executions.map(({ output }) => output), result.executions.map(({ output }) => output))
  assert.deepEqual(initial.missions, [])
})

test('mission trace records the constraints and eligible route alternatives used in selecting a proposal', async () => {
  const result = await applyCommand(fixture(), { type: 'run' }, operator, options('selection'))
  const output = result.executions.find(({ agent }) => agent === 'mission')?.output
  const proposals = output?.proposals
  assert.ok(Array.isArray(proposals))
  const first = proposals[0]
  assert.ok(first && typeof first === 'object' && !Array.isArray(first))
  assert.equal(first.routeId, 'direct')
  assert.equal(first.vehicleId, 'RX-01')
  assert.deepEqual(first.selection, {
    zonePriority: 'critical', routeRisk: 'low', distanceKm: 8, durationMin: 20, vehicleCapacity: 110, allocatedUnits: 98,
    depotStockBefore: stock(68, 25, 5), zoneDemandBefore: stock(100, 30, 5),
    alternatives: [{ routeId: 'alternative', supplierId: 'depot-b', risk: 'elevated', maxUnits: 110 }],
  })
  assert.ok(Array.isArray(output?.selectionOrder))
  assert.ok(output.selectionOrder.indexOf('routeRisk') < output.selectionOrder.indexOf('allocatedUnits'))
})

test('approval reserves cargo without dispatch and controller dispatch deducts inventory exactly once', async () => {
  const { state: planned } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const missionId = planned.missions[0].id
  await assert.rejects(() => applyCommand(planned, { type: 'approve', missionId }, operator, options('unauthorized')), { status: 403 })
  await assert.rejects(() => applyCommand(planned, { type: 'dispatch', missionId }, controller, options('unapproved')), { status: 409 })

  const approved = await applyCommand(planned, { type: 'approve', missionId }, controller, options('approval'))
  assert.equal(approved.state.missions[0].status, 'approved')
  assert.equal(approved.state.missions[0].approval?.actorId, controller.id)
  assert.deepEqual(approved.state.suppliers[0].inventory, stock(68, 25, 5))
  assert.equal(approved.events[0].actorId, controller.id)
  await assert.rejects(() => applyCommand(approved.state, { type: 'dispatch', missionId }, operator, options('unauthorized-dispatch')), { status: 403 })

  const dispatched = await applyCommand(approved.state, { type: 'dispatch', missionId }, controller, options('dispatch'))
  assert.equal(dispatched.state.missions[0].status, 'dispatched')
  assert.deepEqual(dispatched.state.suppliers[0].inventory, stock(0, 0, 0))
  await assert.rejects(() => applyCommand(dispatched.state, { type: 'dispatch', missionId }, controller, options('duplicate-dispatch')), { status: 409 })

  const delivered = await applyCommand(dispatched.state, { type: 'deliver', missionId }, operator, options('delivery'))
  assert.equal(delivered.state.missions[0].status, 'delivered')
  assert.deepEqual(delivered.state.suppliers[0].inventory, stock(0, 0, 0))
})

test('held drafts remain planned across reruns and must rejoin approval review before dispatch', async () => {
  const { state: pending } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const { id: missionId, vehicleId } = pending.missions[0]
  const { state: held } = await applyCommand(pending, { type: 'hold_mission', missionId }, operator, options('hold'))
  assert.equal(held.missions[0].status, 'planned')
  await assert.rejects(() => applyCommand(held, { type: 'approve', missionId }, controller, options('approve-held')), { status: 409 })
  const { state: replanned } = await applyCommand(held, { type: 'run' }, operator, options('rerun'))
  assert.deepEqual(replanned.missions.find(({ id }) => id === missionId), held.missions[0])
  assert.ok(!replanned.missions.some((mission) => mission.vehicleId === vehicleId && mission.status === 'pending_approval'))
  assert.deepEqual(replanned.suppliers, pending.suppliers)
  const { state: submitted } = await applyCommand(replanned, { type: 'submit_mission', missionId }, operator, options('submit'))
  assert.equal(submitted.missions.find(({ id }) => id === missionId)?.status, 'pending_approval')
  const stale = new Date('2026-12-11T10:00:00.000Z')
  await assert.rejects(() => applyCommand(held, { type: 'submit_mission', missionId }, operator, options('submit-stale', stale)), { status: 409 })
})

test('recording departure preserves committed cargo and legacy en-route arrivals still work', async () => {
  const { state: pending } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const { id: missionId, cargo, vehicleId } = pending.missions[0]
  await assert.rejects(() => applyCommand(pending, { type: 'start_transit', missionId }, operator, options('premature')), { status: 409 })
  const { state: approved } = await applyCommand(pending, { type: 'approve', missionId }, controller, options('approve'))
  const { state: dispatched } = await applyCommand(approved, { type: 'dispatch', missionId }, controller, options('dispatch'))
  const replanned = await applyCommand(dispatched, { type: 'road_update', corridorId: 'Main Road', status: 'closed', note: 'Access suspended.' }, operator, options('closed'))
  const heldOnRoad = replanned.state.missions.find(({ id }) => id === missionId)
  assert.equal(heldOnRoad?.status, 'dispatched')
  assert.deepEqual(heldOnRoad?.cargo, cargo)
  assert.match(heldOnRoad?.reviewNote ?? '', /Main Road/)
  assert.ok(!replanned.state.missions.some((mission) => mission.vehicleId === vehicleId && mission.status === 'pending_approval'))
  await assert.rejects(() => applyCommand(replanned.state, { type: 'start_transit', missionId }, operator, options('closed-departure')), { status: 409 })
  const { state: retrospective } = await applyCommand(replanned.state, { type: 'deliver', missionId }, operator, options('reported-arrival'))
  assert.equal(retrospective.missions.find(({ id }) => id === missionId)?.status, 'delivered')
  assert.deepEqual(retrospective.suppliers, dispatched.suppliers)
  const { state: underway } = await applyCommand(dispatched, { type: 'start_transit', missionId }, operator, options('depart'))
  assert.equal(underway.missions[0].status, 'en_route')
  assert.deepEqual(underway.suppliers, dispatched.suppliers)
  const legacy = createScenarioState('chennai-flood', now)
  const { state: arrived } = await applyCommand(legacy, { type: 'deliver', missionId: 'MS-013' }, operator, options('legacy-arrival'))
  assert.equal(arrived.missions.find(({ id }) => id === 'MS-013')?.status, 'delivered')
})

test('departure requires current vehicle readiness without charging committed cargo again', async () => {
  const { state: pending } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const { id: missionId, vehicleId } = pending.missions[0]
  const { state: approved } = await applyCommand(pending, { type: 'approve', missionId }, controller, options('approve'))
  const { state: dispatched } = await applyCommand(approved, { type: 'dispatch', missionId }, controller, options('dispatch'))
  const { state: held } = await applyCommand(dispatched, { type: 'vehicle_update', vehicleId, availability: 'maintenance' }, operator, options('hold'))
  await assert.rejects(() => applyCommand(held, { type: 'start_transit', missionId }, operator, options('departure-hold')), { status: 409 })
  assert.deepEqual(held.suppliers, dispatched.suppliers)
  const { state: ready } = await applyCommand(held, { type: 'vehicle_update', vehicleId, availability: 'available' }, operator, options('ready'))
  const { state: departed } = await applyCommand(ready, { type: 'start_transit', missionId }, operator, options('departure'))
  assert.equal(departed.missions.find(({ id }) => id === missionId)?.status, 'en_route')
  assert.deepEqual(departed.suppliers, dispatched.suppliers)
})

test('cancellation releases approvals and failure holds the vehicle without restoring cargo', async () => {
  const { state: pending } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const { id: missionId, vehicleId } = pending.missions[0]
  const cancelledCommand = { type: 'cancel_mission', missionId, note: '  Controller stood the mission down.  ' } as const
  const failedCommand = { type: 'fail_mission', missionId, note: '  Vehicle requires inspection. ' } as const
  const { state: approved } = await applyCommand(pending, { type: 'approve', missionId }, controller, options('approve'))
  await assert.rejects(() => applyCommand(approved, cancelledCommand, operator, options('cancel-forbidden')), { status: 403 })
  await assert.rejects(() => applyCommand(approved, failedCommand, operator, options('fail-premature')), { status: 409 })
  const { state: cancelled } = await applyCommand(approved, cancelledCommand, controller, options('cancel'))
  assert.equal(cancelled.missions[0].status, 'cancelled')
  assert.equal(cancelled.missions[0].reviewNote, 'Controller stood the mission down.')
  assert.deepEqual(cancelled.suppliers, approved.suppliers)
  const { state: replacement } = await applyCommand(cancelled, { type: 'run' }, operator, options('replace-cancelled'))
  assert.ok(replacement.missions.some((mission) => mission.vehicleId === vehicleId && mission.status === 'pending_approval'))

  const { state: dispatched } = await applyCommand(approved, { type: 'dispatch', missionId }, controller, options('dispatch'))
  await assert.rejects(() => applyCommand(dispatched, cancelledCommand, controller, options('cancel-underway')), { status: 409 })
  await assert.rejects(() => applyCommand(dispatched, { ...failedCommand, note: '  x  ' }, operator, options('fail-no-note')), { status: 400 })
  const { state: failed } = await applyCommand(dispatched, failedCommand, operator, options('fail'))
  assert.equal(failed.missions[0].status, 'failed')
  assert.equal(failed.missions[0].reviewNote, 'Vehicle requires inspection.')
  assert.equal(failed.vehicles.find(({ id }) => id === vehicleId)?.availability, 'maintenance')
  assert.deepEqual(failed.suppliers, dispatched.suppliers)
  const { state: updated } = await applyCommand(failed, { type: 'run' }, operator, options('replace-failed'))
  assert.ok(updated.missions.some(({ status }) => status === 'pending_approval'))
  assert.ok(!updated.missions.some((mission) => mission.vehicleId === vehicleId && mission.status === 'pending_approval'))
  const { state: ready } = await applyCommand(updated, { type: 'vehicle_update', vehicleId, availability: 'available' }, operator, options('readiness'))
  assert.ok(ready.missions.some((mission) => mission.vehicleId === vehicleId && mission.status === 'pending_approval'))
})

test('agent records derive readable actions, warnings and duration from the executed stages', async () => {
  const initial = fixture()
  initial.routes[1].hazard = 'high'
  const result = await applyCommand(initial, { type: 'run' }, operator, {
    ...options('timed'),
    advise: async ({ agent }) => {
      if (agent === 'situation') await new Promise<void>((resolve) => setTimeout(resolve, 18))
      return { summary: 'Review the reported conditions.' }
    },
  })
  assert.ok((result.executions[0].durationMs ?? 0) >= 12)
  for (const execution of result.executions) {
    assert.ok(execution.inputSummary?.trim())
    assert.ok(Array.isArray(execution.recommendations))
    assert.ok(Array.isArray(execution.warnings))
    assert.equal(execution.durationMs, Date.parse(execution.completedAt) - Date.parse(execution.startedAt))
  }
  assert.ok(result.executions[0].recommendations?.some((note) => note.includes('Central Ward')))
  assert.ok(result.executions[2].warnings?.some((note) => note.includes('alternative') && /high/i.test(note)))
  assert.ok(result.executions[3].recommendations?.some((note) => note.includes('MS-001')))
})

test('exercise seed includes an initial incident and labels vehicle depots', () => {
  const seeded = createScenarioState('chennai-flood', now)
  assert.ok(seeded.events.some(({ kind, detail }) => kind === 'incident' && /exercise/i.test(detail)))
  assert.ok(seeded.vehicles.every(({ depotId }) => seeded.suppliers.some(({ id }) => id === depotId)))
  assert.ok(seeded.executions.every(({ id, durationMs }) => id.startsWith('initial-') && durationMs === undefined))
})

test('blocks dispatch when route-wide evidence has expired after approval', async () => {
  const { state: planned } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const missionId = planned.missions[0].id
  const { state: approved } = await applyCommand(planned, { type: 'approve', missionId }, controller, options('approval'))
  const twoDaysLater = new Date('2026-12-12T09:00:00.000Z')
  await assert.rejects(() => applyCommand(approved, { type: 'dispatch', missionId }, controller, options('dispatch', twoDaysLater)), { status: 409 })
  assert.equal(approved.missions[0].status, 'approved')
  assert.deepEqual(approved.suppliers[0].inventory, stock(68, 25, 5))
})

test('falls back to deterministic results after two rejected advisory attempts', async () => {
  const deterministic = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const result = await applyCommand(fixture(), { type: 'run' }, operator, {
    ...options('plan'),
    advise: async ({ agent }) => {
      if (agent === 'situation') return { summary: 'Review unmet demand.' }
      if (agent === 'route') return { summary: 'The route is safe.' }
      if (agent === 'supply') return { summary: 'Check stock.', operation: 'dispatch' }
      throw new Error('Provider unavailable')
    },
  })
  assert.deepEqual(result.state.missions, deterministic.state.missions)
  assert.equal(result.executions.find((execution) => execution.agent === 'situation')?.reasoningSource, 'model')
  assert.deepEqual(result.executions.filter((execution) => execution.agent === 'route').map(({ status }) => status), [
    'retrying', 'failed', 'completed',
  ])
  assert.equal(result.executions.at(-1)?.reasoningSource, 'deterministic')
})

test('execution retention keeps whole planning runs when advisory retries cross the record limit', async () => {
  const initial = fixture()
  const sample = await applyCommand(initial, { type: 'run' }, operator, options('sample'))
  initial.executions = Array.from({ length: 49 }, (_, index) => sample.executions.map((record) => ({
    ...record, id: `historical-${index}:${record.agent}`, runId: `historical-${index}`,
  }))).flat()
  let retried = false
  const result = await applyCommand(initial, { type: 'run' }, operator, {
    ...options('newest'),
    advise: async ({ agent }) => {
      if (agent === 'situation' && !retried) {
        retried = true
        throw new Error('Temporary advisory failure')
      }
      return { summary: 'Review the reported conditions.' }
    },
  })
  assert.equal(result.executions.length, 5)
  const recent = result.state.executions
  assert.equal(recent.filter(({ runId }) => runId === 'newest').length, 5)
  assert.equal(recent.filter(({ runId }) => runId === 'historical-47').length, 4)
  assert.equal(recent.filter(({ runId }) => runId === 'historical-48').length, 0)
  assert.ok(recent.length <= 200)
})

test('a road closure replaces an approved plan while retaining dispatched cargo and route', async () => {
  const initial = fixture()
  initial.zones[0].demand = stock(165, 30, 5)
  initial.suppliers[0].inventory = stock(180, 50, 20)
  const { state: planned } = await applyCommand(initial, { type: 'run' }, operator, options('plan'))
  const [first, second] = planned.missions
  assert.equal(second.routeId, 'direct')
  const { state: firstApproved } = await applyCommand(planned, { type: 'approve', missionId: first.id }, controller, options('a1'))
  const { state: firstDispatched } = await applyCommand(firstApproved, { type: 'dispatch', missionId: first.id }, controller, options('d1'))
  const { state: firstEnRoute } = await applyCommand(firstDispatched, { type: 'start_transit', missionId: first.id }, operator, options('t1'))
  const { state: secondApproved } = await applyCommand(firstEnRoute, { type: 'approve', missionId: second.id }, controller, options('a2'))

  const response = await applyCommand(secondApproved, {
    type: 'road_update', corridorId: 'Main Road', status: 'closed', note: 'Access suspended.',
  }, operator, options('closure'))
  const replaced = response.state.missions.find(({ id }) => id === second.id)
  const inTransit = response.state.missions.find(({ id }) => id === first.id)
  const replacement = response.state.missions.find(({ status }) => status === 'pending_approval')
  assert.equal(replaced?.status, 'replan_required')
  assert.equal(replaced?.approval, undefined)
  assert.equal(inTransit?.status, 'en_route')
  assert.equal(inTransit?.routeId, 'direct')
  assert.deepEqual(inTransit?.cargo, first.cargo)
  assert.match(inTransit?.reviewNote ?? '', /Main Road/i)
  assert.equal(replacement?.routeId, 'alternative')
  assert.equal(replacement?.approval, undefined)
  assert.deepEqual(response.state.suppliers, secondApproved.suppliers)
  assert.equal(response.state.assessments.find(({ routeId }) => routeId === 'direct')?.risk, 'blocked')
  assert.deepEqual(response.events.map(({ kind }) => kind), ['road', 'review', 'review', 'planning'])
  await assert.rejects(() => applyCommand(response.state, { type: 'dispatch', missionId: second.id }, controller, options('stale')), { status: 409 })
})

test('an inventory reduction releases an overcommitted approval and allocates the remaining stock', async () => {
  const { state: planned } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const missionId = planned.missions[0].id
  const { state: approved } = await applyCommand(planned, { type: 'approve', missionId }, controller, options('a1'))
  const response = await applyCommand(approved, {
    type: 'inventory_update', supplierId: 'depot-a', resource: 'water', quantity: 0,
  }, operator, options('stock'))
  assert.equal(response.state.missions.find(({ id }) => id === missionId)?.status, 'replan_required')
  const replacement = response.state.missions.filter(({ status }) => status === 'pending_approval')
  assert.deepEqual(replacement.find(({ supplierId }) => supplierId === 'depot-a')?.cargo, stock(0, 25, 5))
  assert.equal(replacement.find(({ supplierId }) => supplierId === 'depot-b')?.cargo.water, 100)
  assert.equal(response.state.suppliers[0].inventory.water, 0)
  assert.equal(response.executions.length, 4)
  assert.deepEqual(response.events.map(({ kind }) => kind), ['inventory', 'review', 'planning'])
})

test('an open segment report does not promote missing route-wide evidence', async () => {
  const initial = fixture()
  initial.routes[0].evidence.status = 'unverified'
  initial.routes[1].evidence.observedAt = '2026-12-10T10:00:00.000Z'
  const { state } = await applyCommand(initial, {
    type: 'road_update', corridorId: 'Main Road', status: 'open', note: 'Segment reported open.',
  }, operator, options('open'))
  assert.deepEqual(state.assessments.map(({ risk, dispatchable }) => ({ risk, dispatchable })), [
    { risk: 'unknown', dispatchable: false }, { risk: 'unknown', dispatchable: false },
  ])
  assert.deepEqual(state.missions, [])
})

for (const status of ['closed', 'unverified'] as const) {
  test(`a previously ${status} corridor requires fresh route-wide inspection after reopening`, async () => {
    const { state: pending } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
    const missionId = pending.missions[0].id
    const { state: approved } = await applyCommand(pending, { type: 'approve', missionId }, controller, options('approve'))
    const { state: restricted } = await applyCommand(approved, {
      type: 'road_update', corridorId: 'Main Road', status, note: 'Field desk reports restricted access.',
    }, operator, options('restrict', new Date(now.getTime() + 10_000)))
    const { state: reopened } = await applyCommand(restricted, {
      type: 'road_update', corridorId: 'Main Road', status: 'open', note: 'Segment reported open.',
    }, operator, options('reopen', new Date(now.getTime() + 20_000)))
    assert.equal(reopened.assessments.find(({ routeId }) => routeId === 'direct')?.risk, 'unknown')
    assert.equal(reopened.routes.find(({ id }) => id === 'direct')?.evidence.status, 'unverified')
    assert.equal(reopened.assessments.find(({ routeId }) => routeId === 'alternative')?.risk, 'elevated')
    assert.equal(reopened.missions.find(({ id }) => id === missionId)?.approval, undefined)
    assert.ok(!reopened.missions.some(({ routeId, status: phase }) => routeId === 'direct' && phase === 'pending_approval'))

    const { state: verified } = await applyCommand(reopened, {
      type: 'confirm_route', routeId: 'direct', note: 'Controller reinspected the complete exercise route.',
    }, controller, options('inspect', new Date(now.getTime() + 30_000)))
    assert.equal(verified.assessments.find(({ routeId }) => routeId === 'direct')?.risk, 'low')
    const replacement = verified.missions.find(({ routeId, status: phase }) => routeId === 'direct' && phase === 'pending_approval')
    assert.ok(replacement)
    assert.notEqual(replacement.id, missionId)
    assert.equal(replacement.approval, undefined)
  })
}

test('malformed coordinates make verified route records ineligible', () => {
  const route = fixture().routes[0]
  const invalid: Route['points'][] = [
    [[Number.NaN, 80], [13, 81]],
    [[13, Number.POSITIVE_INFINITY], [13, 81]],
    [[-91, 80], [13, 81]],
    [[13, 181], [13, 81]],
  ]
  for (const points of invalid) {
    const assessment = assessRoute({ ...route, points }, [], now)
    assert.equal(assessment.risk, 'unknown')
    assert.equal(assessment.dispatchable, false)
  }
})

test('controller route inspection restores expired exercise evidence while closures remain blocked', async () => {
  const later = new Date('2026-12-11T10:00:00.000Z')
  const { state: closed } = await applyCommand(fixture(), {
    type: 'road_update', corridorId: 'Bypass', status: 'closed', note: 'Access suspended.',
  }, operator, options('closure'))
  const { state: expired } = await applyCommand(closed, { type: 'run' }, operator, options('expired', later))
  assert.deepEqual(expired.assessments.map(({ risk }) => risk), ['unknown', 'blocked'])

  const command = { type: 'confirm_route', routeId: 'direct', note: '  Exercise field inspection complete.  ' } as const
  await assert.rejects(() => applyCommand(expired, command, operator, options('unauthorized', later)), { status: 403 })
  await assert.rejects(() => applyCommand(expired, { ...command, note: '  ok  ' }, controller, options('invalid-note', later)), { status: 400 })
  const renewed = await applyCommand(expired, command, controller, options('inspect', later))
  assert.deepEqual(renewed.state.routes[0].evidence, {
    status: 'confirmed_open', observedAt: later.toISOString(), source: 'Exercise controller verification', provenance: 'exercise',
  })
  assert.deepEqual(renewed.state.assessments.map(({ risk }) => risk), ['low', 'blocked'])
  assert.equal(renewed.executions.length, 4)
  assert.equal(renewed.events[0].kind, 'road')
  assert.equal(renewed.events[0].actorId, controller.id)
  assert.equal(renewed.events[0].detail, 'direct · Exercise field inspection complete.')
  assert.ok(renewed.state.missions.some(({ routeId, status }) => routeId === 'direct' && status === 'pending_approval'))

  const { state: inspectedClosed } = await applyCommand(renewed.state, { ...command, routeId: 'alternative' }, controller, options('inspect-closed', later))
  assert.equal(inspectedClosed.assessments[1].risk, 'blocked')
  assert.equal(inspectedClosed.assessments[1].dispatchable, false)
})

test('a new route inspection invalidates its existing approval even within the same millisecond', async () => {
  const { state: planned } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const missionId = planned.missions[0].id
  const { state: approved } = await applyCommand(planned, { type: 'approve', missionId }, controller, options('approve'))
  const { state } = await applyCommand(approved, {
    type: 'confirm_route', routeId: 'direct', note: 'Rechecked exercise route.',
  }, controller, options('new-inspection'))
  const original = state.missions.find(({ id }) => id === missionId)
  assert.equal(original?.status, 'replan_required')
  assert.equal(original?.approval, undefined)
  const replacement = state.missions.find(({ routeId, status }) => routeId === 'direct' && status === 'pending_approval')
  assert.ok(replacement)
  assert.equal(replacement.approval, undefined)
  await assert.rejects(() => applyCommand(state, { type: 'dispatch', missionId }, controller, options('invalid-dispatch')), { status: 409 })
})

test('reports resource shortages from actual depot offers before route selection', async () => {
  const initial = fixture()
  initial.zones[0].demand = stock(250, 100, 25)
  const result = await applyCommand(initial, { type: 'run' }, operator, options('shortage'))
  assert.deepEqual(result.executions[1].output.stockShortfall, stock(32, 0, 10))
  const depots = result.executions[1].output.depots
  assert.ok(Array.isArray(depots))
  assert.deepEqual(depots[0], {
    supplierId: 'depot-a', available: stock(68, 25, 5),
    offers: [{ zoneId: 'ward', cargo: stock(68, 25, 5) }],
  })
})

test('a vehicle maintenance update retires its drafts without affecting other vehicles', async () => {
  const { state: planned } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const mission = planned.missions[0]
  const { state } = await applyCommand(planned, {
    type: 'vehicle_update', vehicleId: mission.vehicleId, availability: 'maintenance',
  }, operator, options('maintenance'))
  assert.equal(state.missions.find(({ id }) => id === mission.id)?.status, 'replan_required')
  assert.deepEqual(state.missions.filter(({ status }) => status === 'pending_approval').map(({ vehicleId }) => vehicleId), ['RX-02'])
})

test('a zone demand update prevents approval of cargo above the updated requirement', async () => {
  const { state: planned } = await applyCommand(fixture(), { type: 'run' }, operator, options('plan'))
  const missionId = planned.missions[0].id
  const { state } = await applyCommand(planned, {
    type: 'zone_update', zoneId: 'ward', severity: 'moderate', population: 10, demand: stock(8, 4, 0),
  }, operator, options('zone update'))
  assert.equal(state.missions.find(({ id }) => id === missionId)?.status, 'replan_required')
  assert.deepEqual(state.missions.find(({ status }) => status === 'pending_approval')?.cargo, stock(8, 4, 0))
  await assert.rejects(() => applyCommand(state, { type: 'approve', missionId }, controller, options('stale')), { status: 409 })
})
