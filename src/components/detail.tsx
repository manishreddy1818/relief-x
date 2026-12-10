import { useState, type FormEvent, type ReactNode } from 'react'
import { ArrowUpRight, CloudSun, Radio, Route as RouteIcon } from 'lucide-react'
import { resources, type Actor, type Command, type OperationState, type Resource, type RoadStatus, type Route, type Severity, type Stock } from '../../supabase/functions/_shared/relief/model.ts'
import { getVehiclePlacement } from '../lib/operations-directory'
import { agentDisplay } from '../lib/presentation'
import { supabase } from '../lib/supabase'
import { number, resourceNames, riskScores, shortDate } from '../lib/utils'
import { AgentRecordList } from './agent-intelligence'
import { EventList, type Detail } from './dashboard'
import { MissionDetails } from './mission-details'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { DetailHeader, Message, RiskBadge, SeverityBadge, StockList } from './ui/operation-detail'

type DetailProps = {
  detail: Detail; state: OperationState; actor: Actor; working: Command['type'] | null;
  onClose: () => void; open: (detail: Detail) => void;
  onCloseAutoFocus: (event: Event) => void;
  run: (command: Command, success?: string) => Promise<boolean>;
  resetExercise?: () => Promise<void>;
  notice?: { message: string; type: 'success' | 'error' } | null;
}

function RouteDetail({ route, state, actor, working, open, run }: Pick<DetailProps, 'state' | 'actor' | 'working' | 'open' | 'run'> & { route: Route }) {
  const assessment = state.assessments.find((item) => item.routeId === route.id)
  const alternatives = state.routes.filter((item) => item.zoneId === route.zoneId && item.id !== route.id)
  const reports = route.corridors.flatMap((id) => state.roadReports.find((report) => report.corridorId === id) ?? [])
  const score = riskScores[assessment?.risk ?? 'unknown']
  const external = state.external?.routing?.routeId === route.id ? state.external.routing : undefined

  function confirmAccess(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const note = stringField(new FormData(event.currentTarget), 'note').trim()
    void run({ type: 'confirm_route', routeId: route.id, note }, 'Exercise evidence recorded. Affected missions were reassessed.')
  }

  return <>
    <DetailHeader title={route.name} description={route.corridors.join(' · ')} badge={<RiskBadge risk={assessment?.risk ?? 'unknown'} />} />
    <div className="detail-grid">
      <div><small>Exercise distance</small><strong>{route.distanceKm} km</strong></div>
      <div><small>Exercise travel estimate</small><strong>{route.durationMin} min</strong></div>
      <div><small>Risk score</small><strong>{score === null ? 'Unscored' : `${score} / 4`}</strong></div>
      <div><small>Access evidence</small><strong>{assessment?.risk === 'unknown' || !assessment ? 'Unverified or stale' : route.evidence.status === 'confirmed_open' ? 'Exercise field record' : 'Unverified'}</strong></div>
    </div>
    <Message alert={!assessment?.dispatchable}>{assessment?.summary ?? 'Critical route information has not been verified.'}</Message>
    <p className="evidence-copy"><strong>{route.evidence.source}</strong><br />{route.evidence.status === 'confirmed_open' ? 'Access recorded as open' : 'Access unverified'} · {shortDate.format(new Date(route.evidence.observedAt))} IST</p>
    <p className="detail-copy">The score ranks assessed severity from low (1) to blocked (4). An unscored route has unresolved evidence.</p>
    {reports.length > 0 && <section className="route-reports" aria-label="Corridor reports">
      <h3>Corridor reports</h3>
      {reports.map((report) => <Message key={report.corridorId} alert={report.status !== 'open'}>
        <strong>{report.corridorId} · {report.status === 'open' ? 'Reported open' : report.status === 'closed' ? 'Closed' : 'Unverified'}</strong><br />
        {report.note}<br />{report.provenance === 'operator' ? 'Operator report' : report.provenance === 'external' ? 'External report' : 'Exercise report'} · {shortDate.format(new Date(report.reportedAt))} IST
      </Message>)}
    </section>}
    {external && <Message>External routing estimate from {external.provider} at {shortDate.format(new Date(external.observedAt))} IST. {external.distanceKm} km and {external.durationMin} min. Closure verification remains separate.</Message>}
    {alternatives.map((item) => <button className="route-detail-link" key={item.id} onClick={() => open({ kind: 'route', id: item.id })}><RouteIcon size={18} /><span><strong>{item.name}</strong><small>Alternative · {item.distanceKm} km</small></span><ArrowUpRight size={15} /></button>)}
    {actor.role !== 'viewer' && <Button className="detail-primary" onClick={() => open({ kind: 'report', corridor: route.corridors[0] })}>Report road update</Button>}
    {actor.role === 'controller' && <details className="reset-exercise">
      <summary>Record exercise access check</summary>
      <p className="detail-copy">Confirm that every listed corridor was inspected in the exercise. Existing closure and hazard reports still apply.</p>
      <form className="detail-form" onSubmit={confirmAccess}>
        <label>Inspection report<textarea name="note" rows={3} required minLength={3} maxLength={240} /></label>
        <Button type="submit" variant="primary" disabled={working !== null}>Record exercise verification</Button>
      </form>
    </details>}
  </>
}

const stringField = (data: FormData, name: string) => String(data.get(name) ?? '')

function ReportDetail({ state, corridor, working, run, onClose }: Pick<DetailProps, 'state' | 'working' | 'run' | 'onClose'> & { corridor?: string }) {
  const [type, setType] = useState<'road' | 'inventory'>('road')
  const [supplier, setSupplier] = useState(state.suppliers[0]?.id ?? '')
  const [resource, setResource] = useState<Resource>('water')
  const corridors = [...new Set(state.routes.flatMap((route) => route.corridors))]
  const pending = state.missions.find((mission) => mission.status === 'pending_approval')
  const defaultRoad = corridor ?? state.routes.find((route) => route.id === pending?.routeId)?.corridors[0] ?? corridors[0]
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    const command: Command = type === 'road'
      ? { type: 'road_update', corridorId: stringField(data, 'corridor'), status: stringField(data, 'roadStatus') as RoadStatus, note: stringField(data, 'note').trim() }
      : { type: 'inventory_update', supplierId: supplier, resource, quantity: Number(data.get('quantity')) }
    if (await run(command, 'Update applied. New proposals require controller approval.')) onClose()
  }
  return <>
    <DetailHeader title="Report an operational update" description="The orchestrator will reassess affected missions and propose replacements where possible." />
    <div className="segmented" aria-label="Update type"><button type="button" aria-pressed={type === 'road'} onClick={() => setType('road')}>Road report</button><button type="button" aria-pressed={type === 'inventory'} onClick={() => setType('inventory')}>Inventory report</button></div>
    <form className="detail-form" onSubmit={submit}>
      {type === 'road' ? <>
        <label>Corridor<select name="corridor" defaultValue={defaultRoad}>{corridors.map((id) => <option key={id}>{id}</option>)}</select></label>
        <label>Reported status<select name="roadStatus" defaultValue="closed"><option value="closed">Closed</option><option value="unverified">Unverified</option><option value="open">Access reported open</option></select></label>
        <label>Field report<textarea name="note" autoComplete="off" placeholder="Describe the condition or access change" required minLength={3} maxLength={240} rows={3} /></label>
      </> : <>
        <label>Supply hub<select value={supplier} onChange={(event) => setSupplier(event.target.value)}>{state.suppliers.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
        <label>Resource<select value={resource} onChange={(event) => setResource(event.target.value as Resource)}>{resources.map((item) => <option key={item} value={item}>{resourceNames[item]}</option>)}</select></label>
        <label>Units on hand<input key={`${supplier}/${resource}`} name="quantity" type="number" min="0" max="1000000" step="1" defaultValue={state.suppliers.find((item) => item.id === supplier)?.inventory[resource] ?? 0} required /></label>
      </>}
      <Button type="submit" variant="primary" disabled={working !== null}>{working ? 'Replanning…' : 'Report & replan'}</Button>
    </form>
  </>
}

function SupplierDetail({ id, state, actor, working, run }: Pick<DetailProps, 'state' | 'actor' | 'working' | 'run'> & { id: string }) {
  const depot = state.suppliers.find((item) => item.id === id)
  const [resource, setResource] = useState<Resource>('water')
  if (!depot) return <DetailHeader title="Supply hub unavailable" description="This location is outside the current exercise." />
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    void run({ type: 'inventory_update', supplierId: id, resource, quantity: Number(new FormData(event.currentTarget).get('quantity')) }, 'Inventory updated and plans reassessed.')
  }
  return <><DetailHeader title={depot.name} description={`${depot.district} · Exercise inventory`} /><StockList stock={depot.inventory} />
    {actor.role !== 'viewer' && <form className="detail-form" onSubmit={submit}><label>Resource<select value={resource} onChange={(event) => setResource(event.target.value as Resource)}>{resources.map((item) => <option key={item} value={item}>{resourceNames[item]}</option>)}</select></label>
      <label>Units on hand<input key={`${resource}/${depot.inventory[resource]}`} name="quantity" type="number" min="0" max="1000000" step="1" defaultValue={depot.inventory[resource]} required /></label>
      <Button type="submit" variant="primary" disabled={working !== null}>Update inventory</Button></form>}
  </>
}

export function DetailDialog(props: DetailProps) {
  const { detail, state, actor, working, onClose, open, run } = props
  let content: ReactNode
  if (detail.kind === 'mission') {
    const mission = state.missions.find((item) => item.id === detail.id)
    if (mission) content = <MissionDetails mission={mission} {...props} />
  } else if (detail.kind === 'route') {
    const route = state.routes.find((item) => item.id === detail.id)
    if (route) content = <RouteDetail route={route} {...props} />
  } else if (detail.kind === 'supplier') {
    content = <SupplierDetail id={detail.id} {...props} />
  } else if (detail.kind === 'report') {
    content = <ReportDetail corridor={detail.corridor} {...props} />
  } else if (detail.kind === 'zone') {
    const zone = state.zones.find((item) => item.id === detail.id)
    if (zone) content = <><DetailHeader title={zone.name} description={zone.district} badge={<SeverityBadge severity={zone.severity} />} /><p className="detail-copy">{zone.notes}</p>
      {actor.role !== 'viewer' ? <form className="detail-form" onSubmit={(event) => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        const demand = Object.fromEntries(resources.map((item) => [item, Number(data.get(item))])) as Stock
        void run({ type: 'zone_update', zoneId: zone.id, population: Number(data.get('population')), severity: stringField(data, 'severity') as Severity, demand }, 'Zone assessment updated and plans reassessed.').then((ok) => { if (ok) onClose() })
      }}><div className="form-two"><label>Severity<select name="severity" defaultValue={zone.severity}><option value="critical">Critical</option><option value="high">High</option><option value="moderate">Moderate</option></select></label><label>Estimated affected<input name="population" type="number" min="0" max="10000000" defaultValue={zone.population} required /></label></div>
      <div className="form-three">{resources.map((item) => <label key={item}>{resourceNames[item]}<input name={item} type="number" min="0" max="1000000" defaultValue={zone.demand[item]} required /></label>)}</div><Button type="submit" variant="primary" disabled={working !== null}>Save zone assessment</Button></form> : <><p className="detail-copy">{number.format(zone.population)} estimated affected</p><StockList stock={zone.demand} /></>}
    </>
  } else if (detail.kind === 'vehicle') {
    const vehicle = state.vehicles.find((item) => item.id === detail.id)
    if (vehicle) {
      const mission = state.missions.find((item) => item.vehicleId === vehicle.id && ['approved', 'dispatched', 'en_route', 'pending_approval'].includes(item.status))
      const placement = getVehiclePlacement(state, vehicle)
      content = <><DetailHeader title={`${vehicle.id} · ${vehicle.name}`} description={vehicle.kind} /><div className="detail-grid"><div><small>Capacity</small><strong>{vehicle.capacity} units</strong></div><div><small>Fleet assignment</small>{mission ? <button className="text-action mono" onClick={() => open({ kind: 'mission', id: mission.id })}>{mission.id}</button> : <strong>Unassigned</strong>}</div></div>
        <Message><strong>{placement.label}</strong><br />{placement.detail}</Message>
        {actor.role !== 'viewer' ? <form className="detail-form" onSubmit={(event) => { event.preventDefault(); void run({ type: 'vehicle_update', vehicleId: vehicle.id, availability: stringField(new FormData(event.currentTarget), 'availability') === 'maintenance' ? 'maintenance' : 'available' }, 'Fleet readiness updated and plans reassessed.').then((ok) => { if (ok) onClose() }) }}>
          <label>Vehicle readiness<select name="availability" defaultValue={vehicle.availability}><option value="available">Available</option><option value="maintenance">Maintenance</option></select></label><Button type="submit" variant="primary" disabled={working !== null}>Save readiness</Button></form> : <p className="detail-copy">{vehicle.availability === 'available' ? 'Available' : 'Maintenance'}</p>}
      </>
    }
  } else if (detail.kind === 'agents') {
    const list = state.executions.filter((item) => (!detail.agent || item.agent === detail.agent) && (!detail.runId || item.runId === detail.runId))
    const weather = detail.runId ? undefined : state.external?.weather
    content = <>
      <DetailHeader title={detail.agent ? agentDisplay[detail.agent].name : 'Agent execution log'} description="Recorded inputs, outputs and recommendations from the planning pipeline." />
      {weather && (!detail.agent || detail.agent === 'situation') && <p className="detail-message"><CloudSun size={18} /><span>
        Current external weather context · {weather.provider} · {shortDate.format(new Date(weather.observedAt))} IST<br />{weather.temperatureC} °C · {weather.precipitationMm} mm precipitation · {weather.windKph} km/h wind
      </span></p>}
      <AgentRecordList records={list} />
    </>
  } else if (detail.kind === 'activity') {
    content = <><DetailHeader title="Operational audit log" description="Exercise reports, plan changes and human decisions in India Standard Time." /><EventList state={state} /></>
  } else if (detail.kind === 'profile') {
    content = <><DetailHeader title={actor.role === 'controller' ? 'Incident controller' : actor.role === 'operator' ? 'Operations staff' : 'Observer'} description={supabase ? 'Authenticated shared exercise session.' : 'Local simulation session on this browser.'} /><Message>{actor.role === 'controller' ? 'This role can approve proposed missions and record dispatch as a separate action.' : actor.role === 'operator' ? 'This role can update reports and plan missions. A controller approves and records dispatch.' : 'This role has read access to the operational workspace.'}</Message>
      {supabase ? <Button onClick={() => { void supabase?.auth.signOut().then(onClose) }}><Radio size={15} />Sign out</Button>
        : <details className="reset-exercise"><summary>Reset this exercise</summary><p className="detail-copy">Restore the original scenario and clear changes from this browser.</p><Button variant="danger" disabled={working !== null} onClick={() => { void props.resetExercise?.().then(onClose) }}>Restore original scenario</Button></details>}</>
  }
  return <Dialog open onOpenChange={(isOpen) => { if (!isOpen) onClose() }}><DialogContent className={`detail-shell detail-shell--${detail.kind}`} onCloseAutoFocus={props.onCloseAutoFocus}>
    {content ?? <DetailHeader title="Record unavailable" description="This record is outside the current exercise." />}
    {props.notice && <div role={props.notice.type === 'error' ? 'alert' : 'status'}>
      <Message alert={props.notice.type === 'error'}>{props.notice.message}</Message>
    </div>}
  </DialogContent></Dialog>
}
