import {
  Activity, ArrowRight, ArrowUpRight, Boxes, ChevronRight, CircleCheck, ClipboardCheck, Clock3, Maximize2,
  Minimize2, Network, Radar, ShieldAlert, TrafficCone, Truck,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { AgentExecution, AgentId, EventKind, Mission, OperationState, Scenario } from '../../supabase/functions/_shared/relief/model.ts'
import { agentIds, resources } from '../../supabase/functions/_shared/relief/model.ts'
import { assessRoute } from '../../supabase/functions/_shared/relief/planning.ts'
import { agentDisplay } from '../lib/presentation'
import { useRouteEvidenceTime } from '../lib/route-evidence-time'
import { cargoLabel, clockTime, missionStatuses, number, since, total } from '../lib/utils'
import { Button } from './ui/button'
import { RiskBadge, SeverityBadge } from './ui/operation-detail'
import { OperationalMapLegend, OperationsMap } from './OperationsMap'
import './missions.css'

export type Detail =
  | { kind: 'mission' | 'zone' | 'route' | 'supplier' | 'vehicle'; id: string }
  | { kind: 'report'; corridor?: string }
  | { kind: 'agents'; agent?: AgentId; runId?: string }
  | { kind: 'activity' | 'profile' }

export function MissionStatus({ mission }: { mission: Mission }) {
  const needsReview = Boolean(mission.reviewNote) && (mission.status === 'en_route' || mission.status === 'dispatched')
  return <span className={`status status-${needsReview ? 'replan_required' : mission.status}`}><i />{missionStatuses[mission.status]}{needsReview && ' · Review'}</span>
}

export function OverviewMetrics({ state, goZones, goSupply, goMissions }: {
  state: OperationState; goZones: () => void; goSupply: () => void; goMissions: () => void;
}) {
  const population = state.zones.reduce((sum, zone) => sum + zone.population, 0)
  const critical = state.zones.filter((zone) => zone.severity === 'critical').length
  const demand = state.zones.reduce((sum, zone) => sum + total(zone.demand), 0)
  const cover = resources.reduce((sum, resource) => sum + Math.min(
    state.zones.reduce((quantity, zone) => quantity + zone.demand[resource], 0),
    state.suppliers.reduce((quantity, depot) => quantity + depot.inventory[resource], 0),
  ), 0)
  const coverage = demand === 0 ? 100 : Math.round((cover / demand) * 100)
  const moving = state.missions.filter((mission) => mission.status === 'en_route' || mission.status === 'dispatched').length
  const active = moving + state.missions.filter((mission) => mission.status === 'approved').length
  return <section className="incident-metrics" aria-label="Incident metrics">
    <button type="button" onClick={goZones}>
      <span>Estimated population</span><strong>{number.format(population)}</strong>
    </button>
    <button type="button" onClick={goZones}>
      <span>Affected zones</span><strong>{number.format(state.zones.length)}</strong>
      <small>{number.format(critical)} critical</small>
    </button>
    <button type="button" onClick={goSupply} title="Stock vs. reported demand">
      <span>Supply coverage</span><strong>{coverage}%</strong>
      <span className="supply-meter" aria-hidden="true"><i style={{ inlineSize: `${coverage}%` }} /></span>
    </button>
    <button type="button" onClick={goMissions}>
      <span>Active missions</span><strong>{number.format(active)}</strong>
      <small>{number.format(moving)} dispatched or in transit</small>
    </button>
  </section>
}

export function IncidentTriage({ critical, approvals, onAlerts, onApprovals }: {
  critical: number; approvals: number; onAlerts: () => void; onApprovals: () => void;
}) {
  return <section className="incident-triage" aria-label="Incident triage">
    <button type="button" onClick={onAlerts} className={critical ? 'triage-critical' : undefined} aria-label={`Jump to alerts (${critical} critical)`}>
      <ShieldAlert size={15} aria-hidden="true" />{number.format(critical)} critical
    </button>
    <button type="button" onClick={onApprovals} className={approvals ? 'triage-awaiting' : undefined} aria-label={`Open approval queue (${approvals} pending)`}>
      <ClipboardCheck size={15} aria-hidden="true" />{number.format(approvals)} awaiting approval<ChevronRight size={14} aria-hidden="true" />
    </button>
  </section>
}

export function ApprovalQueue({ count, onReview }: { count: number; onReview: () => void }) {
  return <section className="approval-queue" aria-label="Approval queue" data-pending={count > 0 || undefined}>
    <button type="button" onClick={onReview}>
      <ClipboardCheck size={18} aria-hidden="true" />
      <span><strong>Pending approvals</strong><small>Review mission proposals</small></span>
      <b className="mono">{number.format(count)}</b><ChevronRight size={15} aria-hidden="true" />
    </button>
  </section>
}

export function MapPanel({ state, scenario, expanded, onToggle, open, canEdit }: {
  state: OperationState; scenario: Scenario; expanded: boolean; onToggle: () => void; open: (detail: Detail) => void; canEdit: boolean
}) {
  return <section className={`panel map-panel ${expanded ? 'is-expanded' : ''}`} aria-label="Operational map panel">
    <header className="panel-header">
      <div className="panel-heading"><h2>Operational map</h2><span className="map-region">{scenario.region}</span></div>
      <div className="panel-actions">
        {canEdit && <Button size="sm" onClick={() => open({ kind: 'report' })}><TrafficCone size={14} /><span>Report update</span></Button>}
        <Button size="icon" variant="ghost" onClick={onToggle} aria-expanded={expanded} aria-label={expanded ? 'Close enlarged map' : 'Enlarge map'}>{expanded ? <Minimize2 size={17} /> : <Maximize2 size={17} />}</Button>
      </div>
    </header>
    <div className="map-frame" data-testid="operation-map">
      <OperationsMap scenario={scenario} state={state} expanded={expanded}
        onZoneSelect={(id) => open({ kind: 'zone', id })} onRouteSelect={(id) => open({ kind: 'route', id })}
        onSupplierSelect={(id) => open({ kind: 'supplier', id })} onVehicleSelect={(id) => open({ kind: 'vehicle', id })}
        onDestinationSelect={(zoneId, missionId) => open(missionId ? { kind: 'mission', id: missionId } : { kind: 'zone', id: zoneId })} />
    </div>
    <footer><OperationalMapLegend /></footer>
  </section>
}

export function AgentPanel({ state, executions, busy, open }: { state: OperationState; executions: AgentExecution[]; busy: boolean; open: (detail: Detail) => void }) {
  const latestRun = executions[0]?.runId ?? state.executions[0]?.runId
  const latest = [...executions, ...state.executions].filter((item) => item.runId === latestRun)
  const completed = latest.filter((item) => item.status === 'completed').length
  return <section className="panel agent-panel">
    <header className="panel-header">
      <div className="panel-heading"><span className="panel-heading-icon"><Network size={17} /></span><div><h2>Agent mission control</h2><p>Orchestrated planning</p></div></div>
      <span className={`link-state ${busy ? 'is-busy' : ''}`}><i />{busy ? 'Running' : 'Ready'}</span>
    </header>
    <div className="agent-list">
      {agentIds.map((agent, index) => {
        const { icon: Icon, name, color, purpose } = agentDisplay[agent]
        const result = latest.find((item) => item.agent === agent && item.status === 'completed') ?? latest.find((item) => item.agent === agent)
        const pending = busy && (executions.length === 0 || !result)
        const active = pending && index === (executions.length === 0 ? 0 : completed)
        return <button className={`agent-row tone-${color} ${active ? 'agent-row-running' : ''}`} key={agent} onClick={() => open({ kind: 'agents', agent })}>
          <span className="agent-icon tone-icon"><Icon size={19} strokeWidth={1.8} /></span>
          <span className="agent-copy"><strong>{name}</strong><small>{active ? 'Processing inputs…' : pending ? purpose : result?.summary ?? purpose}</small></span>
          {active ? <span className="agent-spinner" aria-label="Running" /> : !pending && result?.status === 'completed' ? <CircleCheck className="agent-check" size={14} aria-label="Complete" /> : <span className="agent-idle" />}
        </button>
      })}
    </div>
    <div className="agent-checkpoint">
      <div className="execution-track" aria-hidden="true">{agentIds.map((agent, index) => <i className={index < (busy && !executions.length ? 0 : completed) ? 'is-complete' : ''} key={agent} />)}</div>
      <div className="agent-footnote"><span><Clock3 size={13} />{busy ? 'Execution in progress' : state.lastRunAt ? `Last run ${since(state.lastRunAt).toLowerCase()}` : 'Waiting for first run'}</span><span>{busy && !executions.length ? 0 : completed}/{agentIds.length} complete</span></div>
      <Button className="agent-log-link" onClick={() => open({ kind: 'agents' })}>View execution log <ArrowUpRight size={15} /></Button>
    </div>
  </section>
}

const eventIcon: Record<EventKind, { icon: LucideIcon; color: string }> = {
  incident: { icon: Radar, color: 'rose' }, inventory: { icon: Boxes, color: 'violet' }, road: { icon: TrafficCone, color: 'amber' },
  fleet: { icon: Truck, color: 'cyan' }, planning: { icon: Network, color: 'violet' }, approval: { icon: CircleCheck, color: 'green' },
  dispatch: { icon: Truck, color: 'cyan' }, delivery: { icon: CircleCheck, color: 'green' }, review: { icon: ShieldAlert, color: 'amber' },
}

export function EventList({ state, limit }: { state: OperationState; limit?: number }) {
  return <ol className="event-list">{state.events.slice(0, limit ?? state.events.length).map((event) => {
    const { icon: Icon, color } = eventIcon[event.kind]
    return <li className={`event-row tone-${color}`} key={event.id}>
      <span className="event-icon tone-icon"><Icon size={14} strokeWidth={1.9} /></span>
      <div><strong>{event.title}</strong><p>{event.detail}</p>{limit === undefined && <small className="event-actor">{event.actorId}</small>}</div>
      <time dateTime={event.at} title={new Date(event.at).toISOString()}>{clockTime.format(new Date(event.at))}</time>
    </li>
  })}</ol>
}

export function ActivityPanel({ state, open }: { state: OperationState; open: (detail: Detail) => void }) {
  return <section className="panel activity-panel">
    <header className="panel-header"><div className="panel-heading"><span className="panel-heading-icon"><Activity size={17} /></span><div><h2>Activity feed</h2></div></div>
      <Button size="icon" variant="ghost" aria-label="View audit activity" onClick={() => open({ kind: 'activity' })}><ArrowUpRight size={17} /></Button>
    </header>
    <EventList state={state} limit={4} />
  </section>
}

export function MissionTable({ state, open, compact, goMissions, missions }: {
  state: OperationState; open: (detail: Detail) => void; compact?: boolean; goMissions?: () => void; missions?: Mission[]
}) {
  const items = missions ?? state.missions.filter((mission) => mission.status !== 'superseded').slice(0, 4)
  const evidenceTime = useRouteEvidenceTime(state.updatedAt)
  const routeRisk = new Map(compact ? [] : state.routes.map((route) => [
    route.id, assessRoute(route, state.roadReports, evidenceTime).risk,
  ] as const))
  const heading = compact ? 'Delivery missions' : 'Mission register'
  return <section className="panel mission-panel" data-compact={compact || undefined} aria-label={heading}>
    <header className="panel-header"><div className="panel-heading"><span className="panel-heading-icon"><Truck size={17} /></span><div><h2>{heading}</h2>{!compact && <p>{number.format(items.length)} {items.length === 1 ? 'matching mission' : 'matching missions'}</p>}</div></div>
      {compact && <Button size="sm" variant="ghost" onClick={goMissions}>View all <ArrowRight size={15} /></Button>}
    </header>
    <div className="table-scroll"><table className="mission-table" role="table">
      <thead role="rowgroup"><tr role="row">
        <th scope="col" role="columnheader">Mission</th><th scope="col" role="columnheader">Status</th>
        {!compact && <th scope="col" role="columnheader">Route risk</th>}
        <th scope="col" role="columnheader">Destination</th><th scope="col" role="columnheader">Cargo</th>
        <th scope="col" role="columnheader"><span className="sr-only">Review</span></th>
      </tr></thead>
      <tbody role="rowgroup">{items.map((mission) => {
        const destination = state.zones.find((zone) => zone.id === mission.zoneId)
        const inspect = () => open({ kind: 'mission', id: mission.id })
        return <tr key={mission.id} role="row">
          <td className="mission-cell-id" role="cell"><button type="button" className="text-action mono" onClick={inspect}>{mission.id}</button><small>{mission.vehicleId}</small></td>
          <td className="mission-cell-status" role="cell"><MissionStatus mission={mission} /></td>
          {!compact && <td className="mission-cell-risk" role="cell"><RiskBadge risk={routeRisk.get(mission.routeId) ?? 'unknown'} /></td>}
          <td className="mission-cell-destination" role="cell"><div className="mission-destination"><strong>{destination?.name ?? mission.zoneId}</strong><SeverityBadge severity={mission.priority} /></div><small>{destination?.district}</small></td>
          <td className="mission-cell-cargo" role="cell"><strong>{number.format(total(mission.cargo))} units</strong><small>{cargoLabel(mission.cargo)}</small></td>
          <td className="mission-cell-review" role="cell"><Button size="icon" variant="ghost" aria-label={`Review ${mission.id}`} onClick={inspect}><ChevronRight size={16} aria-hidden="true" /></Button></td>
        </tr>
      })}</tbody>
    </table>{items.length === 0 && <p className="empty-state">No missions match this filter.</p>}</div>
  </section>
}

