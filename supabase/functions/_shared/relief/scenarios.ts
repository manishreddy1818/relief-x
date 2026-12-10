import type {
  AgentExecution, Mission, OperationState, Position, Route, Scenario, ScenarioId, Severity, Stock, Supplier, Vehicle, Zone,
} from './model.ts'

export const scenarios: Scenario[] = [
  { id: 'chennai-flood', name: 'Chennai Flood Response', kind: 'Flood', region: 'Tamil Nadu, India', incidentId: 'RX-014', center: [12.994, 80.217], mapLabel: 'CHENNAI METRO', condition: 'Monsoon flooding' },
  { id: 'bhuj-earthquake', name: 'Kutch Earthquake Response', kind: 'Earthquake', region: 'Gujarat, India', incidentId: 'RX-021', center: [23.245, 69.678], mapLabel: 'KUTCH DISTRICT', condition: 'Seismic disruption' },
  { id: 'odisha-cyclone', name: 'Odisha Cyclone Response', kind: 'Cyclone', region: 'Odisha, India', incidentId: 'RX-027', center: [20.286, 86.575], mapLabel: 'ODISHA COAST', condition: 'Cyclone landfall' },
  { id: 'bengaluru-disruption', name: 'Bengaluru Supply Disruption', kind: 'Supply disruption', region: 'Karnataka, India', incidentId: 'RX-032', center: [12.971, 77.609], mapLabel: 'BENGALURU METRO', condition: 'Regional stock shortage' },
]

export function getScenario(id: ScenarioId): Scenario {
  const scenario = scenarios.find((item) => item.id === id)
  if (!scenario) throw new Error('Unknown exercise scenario.')
  return scenario
}

const stock = (water: number, meals: number, medical: number): Stock => ({ water, meals, medical })

function zone(id: string, name: string, district: string, position: Position, population: number, severity: Severity, demand: Stock, notes: string, radiusMeters = 1000): Zone {
  return { id, name, district, position, radiusMeters, population, severity, demand, notes }
}

function supplier(id: string, name: string, district: string, position: Position, inventory: Stock): Supplier {
  return { id, name, district, position, inventory }
}

const chennaiZones = [
  zone('adyar', 'Adyar Basin', 'South Chennai', [13.0133, 80.256], 4820, 'critical', stock(680, 410, 110), 'Low-lying neighbourhoods around the river need water and ready-to-eat meals.', 1450),
  zone('velachery', 'Velachery', 'South Chennai', [12.9815, 80.2184], 3650, 'critical', stock(530, 450, 60), 'Priority delivery to the ward relief point from a verified corridor.', 1450),
  zone('pallikaranai', 'Pallikaranai', 'Chengalpattu', [12.9444, 80.2102], 2900, 'high', stock(420, 240, 60), 'Exercise reports show access uncertainty near the marsh.', 1340),
  zone('saidapet', 'Saidapet', 'Central Chennai', [13.0243, 80.220], 2120, 'high', stock(310, 205, 65), 'Relief desk receiving pre-positioned water supplies.'),
  zone('thiruvanmiyur', 'Thiruvanmiyur', 'South Chennai', [12.9887, 80.2596], 3330, 'moderate', stock(285, 205, 40), 'Coastal shelter is accepting family meal packs.'),
  zone('nungambakkam', 'Nungambakkam', 'Central Chennai', [13.0562, 80.2348], 1600, 'moderate', stock(145, 130, 25), 'Monitor stock at the community distribution site.', 730),
]

const chennaiSuppliers = [
  supplier('guindy', 'Guindy Relief Hub', 'Guindy', [13.0085, 80.183], stock(785, 515, 110)),
  supplier('taramani', 'Taramani Depot', 'Taramani', [12.9661, 80.2488], stock(410, 390, 100)),
  supplier('porur', 'Porur Logistics Yard', 'Porur', [13.0375, 80.1565], stock(550, 220, 165)),
]

type AlternateLayout = {
  zones: [string, Position, string][]
  suppliers: [string, Position][]
  corridor: string
  bypass: string
}

const alternatives: Record<Exclude<ScenarioId, 'chennai-flood'>, AlternateLayout> = {
  'bhuj-earthquake': {
    zones: [['Bhuj Old City', [23.251, 69.668], 'Medical kits requested at the community triage point.'], ['Madhapar', [23.235, 69.724], 'Inspect the approach before staging relief supplies.'], ['Kodki', [23.271, 69.595], 'The community centre is receiving water.'], ['Mirjapar', [23.212, 69.614], 'Confirm alternate access with the exercise field desk.']],
    suppliers: [['Bhuj Relief Depot', [23.27, 69.698]], ['Mankuva Supply Hub', [23.211, 69.559]], ['Madhapar Staging Yard', [23.257, 69.744]]],
    corridor: 'Bhuj–Madhapar Road', bypass: 'Bhuj Ring Road',
  },
  'odisha-cyclone': {
    zones: [['Paradeep Coast', [20.257, 86.678], 'Coastal shelters requested water and dry ration packs.'], ['Kujang', [20.312, 86.568], 'Priority shelter resupply possible from the inland approach.'], ['Atharbanki', [20.293, 86.639], 'Check the low-lying access segment.'], ['Ersama', [20.169, 86.502], 'District relief workers are coordinating distribution.']],
    suppliers: [['Kujang Relief Depot', [20.338, 86.539]], ['Tirtol Supply Hub', [20.312, 86.39]], ['Paradeep Inland Yard', [20.318, 86.603]]],
    corridor: 'Cuttack–Paradeep Road', bypass: 'Kujang Inland Road',
  },
  'bengaluru-disruption': {
    zones: [['Shivajinagar', [12.984, 77.605], 'Community distribution point requested meal packs.'], ['Indiranagar', [12.975, 77.641], 'Exercise inventory shows low potable water stock.'], ['Jayanagar', [12.932, 77.58], 'Neighbourhood demand is concentrated at two relief points.'], ['Rajajinagar', [12.997, 77.55], 'Dispatch window depends on vehicle availability.']],
    suppliers: [['Yeshwanthpur Supply Hub', [13.023, 77.551]], ['Domlur Staging Depot', [12.96, 77.639]], ['Wilson Garden Depot', [12.946, 77.6]]],
    corridor: 'Old Airport Road', bypass: 'Inner Ring Road',
  },
}

export function createScenarioState(id: ScenarioId, now = new Date()): OperationState {
  const scenario = getScenario(id)
  const at = (minutes: number) => new Date(now.getTime() - minutes * 60_000).toISOString()
  const isChennai = id === 'chennai-flood'
  const alternate = isChennai ? undefined : alternatives[id]
  const zones = alternate ? alternate.zones.map(([name, position, notes], index) => zone(
    `z${index + 1}`, name, scenario.region.split(',')[0], position,
    [3180, 2350, 1480, 960][index], index < 2 ? 'critical' : index === 2 ? 'high' : 'moderate',
    stock(410 - index * 65, 300 - index * 40, 90 - index * 10), notes, 1250,
  )) : structuredClone(chennaiZones)
  const suppliers = alternate ? alternate.suppliers.map(([name, position], index) => supplier(
    `s${index + 1}`, name, scenario.region.split(',')[0], position, stock(450 - index * 70, 250 - index * 30, 95 - index * 15),
  )) : structuredClone(chennaiSuppliers)
  const vehicles: Vehicle[] = [
    { id: 'RX-01', name: 'Atlas 01', kind: 'Heavy truck', capacity: 620, availability: 'available', depotId: suppliers[0].id },
    { id: 'RX-02', name: 'Ranger 02', kind: 'Medium truck', capacity: 440, availability: 'available', depotId: suppliers[0].id },
    { id: 'RX-03', name: 'Atlas 03', kind: 'Heavy truck', capacity: 580, availability: 'available', depotId: suppliers[0].id },
    { id: 'RX-04', name: 'Rapid 04', kind: 'Utility van', capacity: 240, availability: 'available', depotId: suppliers[1].id },
    { id: 'RX-05', name: 'Ranger 05', kind: 'Medium truck', capacity: 400, availability: 'available', depotId: suppliers[2].id },
    { id: 'RX-06', name: 'Rapid 06', kind: 'Utility van', capacity: 220, availability: 'available', depotId: suppliers[1].id },
    { id: 'RX-07', name: 'Ranger 07', kind: 'Medium truck', capacity: 420, availability: 'available', depotId: suppliers[2].id },
    { id: 'RX-08', name: 'Atlas 08', kind: 'Heavy truck', capacity: 680, availability: 'maintenance', depotId: suppliers[2].id },
  ]

  function route(routeId: string, name: string, supplierId: string, zoneId: string, distanceKm: number, durationMin: number, corridor: string, hazard: Route['hazard'], waypoints: Position[] = [], verified = true): Route {
    return {
      id: routeId, name, supplierId, zoneId, distanceKm, durationMin, corridors: [corridor], hazard,
      points: [suppliers.find((item) => item.id === supplierId)!.position, ...waypoints, zones.find((item) => item.id === zoneId)!.position],
      evidence: { status: verified ? 'confirmed_open' : 'unverified', observedAt: at(18), source: verified ? 'Exercise field desk' : 'Exercise report pending', provenance: 'exercise' },
    }
  }

  const routes = alternate ? [
    route('r-01', 'Central relief corridor', 's1', 'z1', 8.7, 24, alternate.corridor, 'low', [[(suppliers[0].position[0] + zones[0].position[0]) / 2, zones[0].position[1]]]),
    route('r-02', 'Primary staging corridor', 's1', 'z2', 14.6, 33, alternate.corridor, 'low'),
    route('r-03', 'Secondary staging corridor', 's2', 'z2', 19.4, 43, alternate.bypass, 'moderate', [[suppliers[1].position[0], zones[1].position[1]]]),
    route('r-04', 'Restricted approach', 's3', 'z3', 17.1, 45, 'Local approach', 'high', [], false),
    route('r-05', 'District distribution route', 's2', 'z4', 21.3, 47, alternate.bypass, 'low'),
  ] : [
    route('r-adyar', 'Guindy → Adyar Basin', 'guindy', 'adyar', 10.6, 27, 'Sardar Patel Road', 'low', [[13.0086, 80.1893], [13.0102, 80.1959], [13.0109, 80.2032], [13.009, 80.210], [13.0123, 80.2185], [13.0096, 80.2254], [13.0074, 80.236], [13.0076, 80.2448], [13.0139, 80.2509]]),
    route('r-velachery', 'Guindy → Velachery', 'guindy', 'velachery', 8.8, 24, 'Inner Ring Road', 'low', [[13.001, 80.1876], [12.996, 80.1942], [12.993, 80.1983], [12.9871, 80.1975], [12.9784, 80.2059], [12.9769, 80.2149]]),
    route('r-velachery-alt', 'Taramani → Velachery', 'taramani', 'velachery', 12.4, 35, 'Velachery Main Road', 'moderate', [[12.9589, 80.2451], [12.9578, 80.2347], [12.9619, 80.2257], [12.9691, 80.2251], [12.9757, 80.2191]]),
    route('r-saidapet', 'Porur → Saidapet', 'porur', 'saidapet', 9.3, 29, 'Arcot Road', 'low', [[13.0419, 80.1642], [13.0472, 80.1799], [13.0474, 80.1894], [13.0399, 80.2012], [13.0342, 80.2128]]),
    route('r-thiruvanmiyur', 'Taramani → Thiruvanmiyur', 'taramani', 'thiruvanmiyur', 6.2, 18, 'Taramani Link Road', 'low', [[12.9799, 80.2451], [12.9842, 80.2544]]),
    route('r-nungambakkam', 'Porur → Nungambakkam', 'porur', 'nungambakkam', 12.2, 32, 'Arcot Road', 'moderate', [[13.0458, 80.1713], [13.045, 80.2045], [13.0509, 80.2111], [13.0572, 80.225]]),
    route('r-pallikaranai', 'Taramani → Pallikaranai', 'taramani', 'pallikaranai', 9.2, 31, 'Pallikaranai Marsh Approach', 'high', [[12.9571, 80.2398], [12.9494, 80.2288]], false),
  ]

  function mission(number: string, routeId: string, vehicleId: string, cargo: Stock, status: Mission['status'], age: number): Mission {
    const route = routes.find((item) => item.id === routeId)!
    return {
      id: `MS-${number}`, orderId: `RO-${number}`, zoneId: route.zoneId, supplierId: route.supplierId,
      routeId, vehicleId, cargo, priority: zones.find((item) => item.id === route.zoneId)!.severity,
      status, createdAt: at(age + 12), updatedAt: at(age),
      ...(status === 'en_route' || status === 'delivered' ? { approval: { actorId: 'exercise-controller', at: at(age + 4), evidenceAt: at(age + 8) } } : {}),
    }
  }

  const missions = isChennai ? [
    mission('013', 'r-adyar', 'RX-01', stock(280, 190, 42), 'en_route', 8),
    mission('012', 'r-velachery', 'RX-02', stock(200, 160, 40), 'pending_approval', 13),
    mission('011', 'r-saidapet', 'RX-05', stock(170, 110, 25), 'en_route', 21),
    mission('010', 'r-thiruvanmiyur', 'RX-04', stock(105, 80, 24), 'delivered', 37),
  ] : [
    mission('013', 'r-01', 'RX-01', stock(200, 110, 38), 'en_route', 8),
    mission('012', 'r-02', 'RX-02', stock(120, 130, 34), 'pending_approval', 13),
    mission('010', 'r-05', 'RX-04', stock(75, 65, 15), 'delivered', 37),
  ]

  const execution = (agent: AgentExecution['agent'], summary: string, count: number): AgentExecution => ({
    id: `initial-${agent}`, runId: 'initial-exercise', agent, status: 'completed', attempt: 1,
    startedAt: at(14), completedAt: at(13), summary, output: { recordsReviewed: count }, reasoningSource: 'deterministic',
  })

  return {
    scenarioId: id, revision: 0, updatedAt: at(0), lastRunAt: at(13),
    zones, suppliers, vehicles, routes, missions,
    roadReports: isChennai ? [{ corridorId: 'Pallikaranai Marsh Approach', status: 'closed', note: 'Access suspended in the exercise due to standing water.', reportedAt: at(16), provenance: 'exercise', actorId: 'exercise-field-desk' }] : [],
    assessments: routes.map((item) => {
      const blocked = item.id === 'r-pallikaranai'
      const verified = item.evidence.status === 'confirmed_open'
      return {
        routeId: item.id, risk: blocked ? 'blocked' : !verified ? 'unknown' : item.hazard === 'moderate' ? 'elevated' : 'low',
        dispatchable: verified && !blocked,
        summary: blocked ? 'Exercise closure reported on the marsh approach.' : !verified ? 'A current access report is required.' : item.hazard === 'moderate' ? 'Exercise access confirmed. Local hazard exposure is elevated.' : 'Exercise access confirmed with low reported hazard exposure.',
        assessedAt: at(13),
      }
    }),
    executions: [
      execution('situation', `${zones.length} affected zones assessed`, zones.length),
      execution('supply', `${suppliers.length} depots matched to demand`, suppliers.length),
      execution('route', `${routes.length} corridors evaluated`, routes.length),
      execution('mission', 'Relief orders ready for review', missions.length),
    ],
    events: [
      { id: 'initial-route', kind: 'dispatch', title: 'Mission MS-013 dispatched', detail: `${zones[0].name} · ${vehicles[0].id} · Exercise`, at: at(8), actorId: 'exercise-controller', entityId: 'MS-013' },
      { id: 'initial-plan', kind: 'planning', title: 'Relief plan prepared', detail: 'MS-012 is waiting for controller approval.', at: at(13), actorId: 'exercise-orchestrator', entityId: 'MS-012' },
      { id: 'initial-report', kind: isChennai ? 'road' : 'incident', title: isChennai ? 'Road closure reported' : 'Initial situation report', detail: isChennai ? 'Pallikaranai Marsh Approach · Exercise' : `${scenario.condition} · Exercise`, at: at(16), actorId: 'exercise-field-desk' },
      { id: 'initial-stock', kind: 'inventory', title: 'Depot inventory reconciled', detail: `${suppliers.length} exercise depots reported stock.`, at: at(28), actorId: 'exercise-logistics-desk' },
      ...(isChennai ? [{
        id: 'initial-incident', kind: 'incident' as const, title: 'Initial situation report',
        detail: `${scenario.condition} · Exercise`, at: at(34), actorId: 'exercise-field-desk', entityId: scenario.incidentId,
      }] : []),
    ],
  }
}
