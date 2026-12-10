import { useState } from 'react'
import { ArrowRight, ArrowUpRight, Boxes, ChevronRight, ClipboardList, MapPin, Search, Truck, Warehouse } from 'lucide-react'
import { resources, type MissionStatus, type OperationState, type Resource, type Severity } from '../../supabase/functions/_shared/relief/model.ts'
import { unmetStock } from '../../supabase/functions/_shared/relief/planning.ts'
import { getDepotInventory, getNetworkInventory, getVehicleAssignment, getVehiclePlacement, getVehicleReadiness, type VehicleReadiness } from '../lib/operations-directory'
import { stockColors, stockIcons, type View } from '../lib/presentation'
import { missionStatuses, number, resourceNames, total } from '../lib/utils'
import { type Detail, MissionTable } from './dashboard'
import { Button } from './ui/button'
import { SeverityBadge } from './ui/operation-detail'
import './directories.css'

type DirectoryProps = { state: OperationState; open: (detail: Detail) => void }

function matchesQuery(query: string, ...values: (string | undefined)[]): boolean {
  const term = query.trim().toLowerCase()
  return term === '' || values.some((value) => value?.toLowerCase().includes(term))
}

const balanceColumns = [
  { key: 'onHand', name: 'On hand' },
  { key: 'reserved', name: 'Reserved' },
  { key: 'available', name: 'Available' },
  { key: 'unmet', name: 'Outstanding demand' },
  { key: 'shortage', name: 'Shortfall' },
] as const

function SupplyDirectory({ state, open }: DirectoryProps) {
  const [search, setSearch] = useState('')
  const [resourceFilter, setResourceFilter] = useState<Resource | 'all'>('all')
  const shownResources: readonly Resource[] = resourceFilter === 'all' ? resources : [resourceFilter]
  const network = getNetworkInventory(state)
  const depots = state.suppliers.filter((depot) => matchesQuery(search, depot.name, depot.district, depot.id))

  return <section className="operations-directory supply-directory" aria-label="Supply network directory">
    <section className="panel directory-table-panel">
      <header className="panel-header">
        <div className="panel-heading"><span className="panel-heading-icon"><Boxes size={17} aria-hidden="true" /></span><h2>Network balance</h2></div>
      </header>
      <table className="directory-data-table network-balance-table" aria-label="Network balance" role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Resource</th>
          {balanceColumns.map(({ key, name }) => <th scope="col" role="columnheader" key={key}>{name}</th>)}
        </tr></thead>
        <tbody role="rowgroup">{resources.map((resource) => {
          const Icon = stockIcons[resource]
          return <tr key={resource} role="row">
            <th scope="row" role="rowheader"><span className={`directory-resource tone-${stockColors[resource]}`}><Icon size={15} aria-hidden="true" />{resourceNames[resource]}</span></th>
            {balanceColumns.map(({ key, name }) => <td className={key === 'available' ? 'directory-available' : undefined} key={key} role="cell">
              <span className="directory-cell-label" aria-hidden="true">{name}</span>
              {key === 'shortage' && network.shortage[resource] > 0
                ? <span className="directory-shortfall">{number.format(network.shortage[resource])}</span>
                : number.format(network[key][resource])}
            </td>)}
          </tr>
        })}</tbody>
      </table>
    </section>

    <section className="panel directory-table-panel" aria-label="Depot inventory">
      <header className="panel-header directory-toolbar">
        <div className="panel-heading"><span className="panel-heading-icon"><Warehouse size={17} aria-hidden="true" /></span>
          <div><h2>Supply depots</h2><p>{depots.length} of {state.suppliers.length} exercise depots</p></div></div>
        <div className="register-filters">
          <label className="search-field"><Search size={16} aria-hidden="true" /><span className="sr-only">Search supply depots</span><input type="search" placeholder="Search depots" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="select-filter"><span className="sr-only">Filter by resource</span><select value={resourceFilter} onChange={(event) => setResourceFilter(event.target.value as typeof resourceFilter)}>
            <option value="all">All resources</option>{resources.map((item) => <option key={item} value={item}>{resourceNames[item]}</option>)}
          </select></label>
        </div>
      </header>
      {depots.length > 0 ? <table className="directory-data-table depot-inventory-table" aria-label="Supply depot inventory">
        <thead><tr><th scope="col">Resource</th><th scope="col">On hand</th><th scope="col">Reserved</th><th scope="col">Available</th></tr></thead>
        {depots.map((depot) => {
          const inventory = getDepotInventory(state, depot)
          return <tbody key={depot.id}>
            <tr className="depot-group-heading"><th scope="rowgroup" colSpan={4}>
              <div className="depot-group-header">
                <div className="depot-group-name"><strong>{depot.name}</strong><span>{depot.district}</span></div>
                <Button variant="ghost" size="sm" onClick={() => open({ kind: 'supplier', id: depot.id })} aria-label={`View ${depot.name} inventory`}>View inventory <ArrowRight size={14} aria-hidden="true" /></Button>
              </div>
            </th></tr>
            {shownResources.map((resource) => {
              const Icon = stockIcons[resource]
              return <tr key={resource}>
                <th scope="row"><span className={`directory-resource tone-${stockColors[resource]}`}><Icon size={14} aria-hidden="true" />{resourceNames[resource]}</span></th>
                <td>{number.format(inventory.onHand[resource])}</td><td>{number.format(inventory.reserved[resource])}</td>
                <td className={inventory.available[resource] ? 'directory-available' : 'directory-zero'}>{number.format(inventory.available[resource])}</td>
              </tr>
            })}
          </tbody>
        })}
      </table> : <p className="empty-state">No supply depots match this search.</p>}
    </section>
  </section>
}

const readinessStatus: Record<VehicleReadiness, string> = {
  Available: 'status-delivered', Proposed: 'status-planned', Reserved: 'status-approved',
  'In use': 'status-en_route', Maintenance: 'status-pending_approval',
}

function FleetDirectory({ state, open }: DirectoryProps) {
  const [search, setSearch] = useState('')
  const [readinessFilter, setReadinessFilter] = useState<VehicleReadiness | 'all'>('all')
  const readinessOptions = Object.keys(readinessStatus) as VehicleReadiness[]
  const vehicles = state.vehicles.map((vehicle) => {
    const assignment = getVehicleAssignment(state, vehicle.id)
    return { vehicle, assignment, readiness: getVehicleReadiness(vehicle, assignment), location: getVehiclePlacement(state, vehicle) }
  })
  const results = vehicles.filter(({ vehicle, assignment, readiness, location }) => (readinessFilter === 'all' || readinessFilter === readiness)
    && matchesQuery(search, vehicle.id, vehicle.name, vehicle.kind, assignment?.id, location.label))

  return <section className="operations-directory fleet-directory" aria-label="Fleet directory">
    <section className="panel fleet-panel">
      <header className="panel-header">
        <div className="panel-heading"><span className="panel-heading-icon"><Truck size={17} aria-hidden="true" /></span><div><h2>Vehicle register</h2><p>{results.length} of {vehicles.length} exercise vehicles</p></div></div>
      </header>
      <div className="fleet-filter-bar">
        <ul className="fleet-readiness-counts" aria-label="Fleet readiness counts">
          {readinessOptions.map((readiness) => <li className={`status ${readinessStatus[readiness]}`} key={readiness}>
            <i />{readiness} <strong className="mono">{number.format(vehicles.filter((item) => item.readiness === readiness).length)}</strong>
          </li>)}
        </ul>
        <div className="register-filters">
          <label className="search-field"><Search size={16} aria-hidden="true" /><span className="sr-only">Search fleet vehicles</span><input type="search" placeholder="Search vehicles" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
          <label className="select-filter"><span className="sr-only">Filter by vehicle readiness</span><select value={readinessFilter} onChange={(event) => setReadinessFilter(event.target.value as typeof readinessFilter)}>
            <option value="all">All readiness</option>{readinessOptions.map((readiness) => <option key={readiness} value={readiness}>{readiness}</option>)}
          </select></label>
        </div>
      </div>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Exercise vehicle register"><table className="mission-table fleet-table directory-fleet-table" role="table">
        <thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Vehicle</th><th scope="col" role="columnheader">Readiness</th><th scope="col" role="columnheader">Last recorded location</th><th scope="col" role="columnheader">Current assignment</th><th className="fleet-capacity-heading" scope="col" role="columnheader">Capacity</th><th scope="col" role="columnheader"><span className="sr-only">View vehicle</span></th></tr></thead>
        <tbody role="rowgroup">{results.map(({ vehicle, assignment, readiness, location }) => (
          <tr key={vehicle.id} role="row">
            <td className="fleet-cell-vehicle" role="cell"><strong>{vehicle.name}</strong><small className="mono">{vehicle.id} · {vehicle.kind}</small></td>
            <td className="fleet-cell-readiness" role="cell"><span className={`status ${readinessStatus[readiness]}`}><i />{readiness}</span></td>
            <td className="fleet-cell-location" role="cell"><span className="fleet-cell-label" aria-hidden="true">Last recorded location</span><strong>{location.label}</strong><small>{location.detail}</small></td>
            <td className="fleet-cell-assignment" role="cell"><span className="fleet-cell-label" aria-hidden="true">Current assignment</span>{assignment ? <><button className="text-action mono" onClick={() => open({ kind: 'mission', id: assignment.id })}>{assignment.id}</button>
              <small>{number.format(total(assignment.cargo))} cargo units</small></> : <span className="quiet">Unassigned</span>}</td>
            <td className="fleet-cell-capacity" role="cell"><span className="fleet-cell-label" aria-hidden="true">Capacity</span><strong className="mono">{number.format(vehicle.capacity)} units</strong></td>
            <td className="fleet-cell-action" role="cell"><Button variant="ghost" size="icon" onClick={() => open({ kind: 'vehicle', id: vehicle.id })} aria-label={`View ${vehicle.name}`}><ArrowUpRight size={16} aria-hidden="true" /></Button></td>
          </tr>
        ))}</tbody>
      </table>{!results.length && <p className="empty-state">No vehicles match these filters.</p>}</div>
    </section>
  </section>
}

const zonePriority: Record<Severity, number> = { critical: 0, high: 1, moderate: 2 }

function ZonesDirectory({ state, open }: DirectoryProps) {
  const [selectedId, setSelectedId] = useState<string>()
  const zones = state.zones.toSorted((a, b) => zonePriority[a.severity] - zonePriority[b.severity]
    || b.population - a.population || a.id.localeCompare(b.id))
  const selected = zones.find((zone) => zone.id === selectedId) ?? zones[0]
  if (!selected) return <p className="panel empty-state">No affected zones are recorded in this exercise.</p>
  const outstanding = unmetStock(state, selected)

  return <div className="operations-directory zones-directory">
    <section className="panel zone-priority-panel" aria-label="Zone priority list">
      <header className="panel-header"><div className="panel-heading">
        <span className="panel-heading-icon"><MapPin size={17} aria-hidden="true" /></span>
        <div><h2>Zone priority</h2><p>{number.format(zones.length)} affected zones</p></div>
      </div></header>
      <ol className="zone-priority-list" aria-label="Affected zones by severity">
        {zones.map((zone) => <li key={zone.id}>
          <button type="button" className="zone-priority-row" aria-pressed={selected.id === zone.id} onClick={() => setSelectedId(zone.id)}>
            <span className="zone-row-identity"><strong>{zone.name}</strong><small>{zone.district}</small></span>
            <span className="zone-row-population"><strong>{number.format(zone.population)}</strong><small>Estimated affected</small></span>
            <SeverityBadge severity={zone.severity} /><ChevronRight size={14} aria-hidden="true" />
          </button>
        </li>)}
      </ol>
    </section>

    <section className="panel zone-assessment-panel" aria-label="Selected zone assessment">
      <header className="panel-header"><div className="panel-heading">
        <span className="panel-heading-icon"><ClipboardList size={17} aria-hidden="true" /></span><h2>Field assessment</h2>
      </div><Button size="sm" onClick={() => open({ kind: 'zone', id: selected.id })} aria-label={`Review ${selected.name}`}>Review zone <ArrowUpRight size={14} aria-hidden="true" /></Button></header>
      <div className="zone-assessment-content">
        <div className="zone-assessment-identity"><div><h3>{selected.name}</h3><p>{selected.district}</p></div><SeverityBadge severity={selected.severity} /></div>
        <p className="zone-assessment-notes">{selected.notes || 'No field notes recorded.'}</p>
        <dl className="zone-assessment-metrics">
          <div><dt>Estimated affected</dt><dd>{number.format(selected.population)}</dd></div>
          <div><dt>Outstanding supply</dt><dd>{number.format(total(outstanding))} units</dd></div>
        </dl>
        <table className="directory-data-table zone-demand-table" aria-label="Zone supply demand">
          <thead><tr><th scope="col">Resource</th><th scope="col">Requested</th><th scope="col">Outstanding</th></tr></thead>
          <tbody>{resources.map((resource) => {
            const Icon = stockIcons[resource]
            return <tr key={resource}>
              <th scope="row"><span className={`directory-resource tone-${stockColors[resource]}`}><Icon size={14} aria-hidden="true" />{resourceNames[resource]}</span></th>
              <td>{number.format(selected.demand[resource])}</td><td className="directory-available">{number.format(outstanding[resource])}</td>
            </tr>
          })}</tbody>
        </table>
      </div>
    </section>
  </div>
}

export function Registers({ state, view, open, initialMissionStatus = 'all' }: DirectoryProps & { view: Exclude<View, 'overview' | 'agents'>; initialMissionStatus?: MissionStatus | 'all' }) {
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState<MissionStatus | 'all'>(initialMissionStatus)
  const [priority, setPriority] = useState<Severity | 'all'>('all')

  if (view === 'supply') return <SupplyDirectory state={state} open={open} />

  if (view === 'zones') return <ZonesDirectory state={state} open={open} />

  if (view === 'fleet') return <FleetDirectory state={state} open={open} />

  const missions = state.missions.filter((mission) => (status === 'all' || status === mission.status)
    && (priority === 'all' || priority === mission.priority)
    && matchesQuery(query, mission.id, mission.orderId, mission.vehicleId, state.zones.find((zone) => zone.id === mission.zoneId)?.name))
  return <>
    <div className="register-filters mission-register-filters">
      <label className="search-field"><Search size={17} /><span className="sr-only">Search missions</span><input type="search" placeholder="Search mission, order, or destination" value={query} onChange={(event) => setQuery(event.target.value)} /></label>
      <label className="select-filter"><span className="sr-only">Filter mission status</span><select value={status} onChange={(event) => setStatus(event.target.value as typeof status)}>
        <option value="all">All statuses</option>{Object.entries(missionStatuses).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
      </select></label>
      <label className="select-filter"><span className="sr-only">Filter mission priority</span><select value={priority} onChange={(event) => setPriority(event.target.value as typeof priority)}>
        <option value="all">All priorities</option><option value="critical">Critical</option><option value="high">High</option><option value="moderate">Moderate</option>
      </select></label>
    </div>
    <MissionTable state={state} open={open} missions={missions} />
  </>
}
