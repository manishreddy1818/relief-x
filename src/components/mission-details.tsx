import { useState, type FormEvent } from 'react'
import { ArrowUpRight, CircleCheck, ClipboardCheck, Network, Route as RouteIcon, Truck } from 'lucide-react'
import { assessRoute } from '../../supabase/functions/_shared/relief/planning.ts'
import { getScenario } from '../../supabase/functions/_shared/relief/scenarios.ts'
import type { Actor, Command, Mission, OperationState, Provenance, RoadStatus } from '../../supabase/functions/_shared/relief/model.ts'
import { getMissionRuns } from '../lib/execution-history'
import { useRouteEvidenceTime } from '../lib/route-evidence-time'
import { number, riskScores, shortDate, total } from '../lib/utils'
import { MissionStatus, type Detail } from './dashboard'
import { Button } from './ui/button'
import { DetailHeader, Message, RiskBadge, SeverityBadge, StockList } from './ui/operation-detail'

type Props = {
  mission: Mission
  state: OperationState
  actor: Actor
  working: Command['type'] | null
  open: (detail: Detail) => void
  run: (command: Command, success?: string) => Promise<boolean>
}

type NoteAction = 'cancel_mission' | 'fail_mission'
const provenanceNames: Record<Provenance, string> = { exercise: 'Exercise record', operator: 'Operator report', external: 'External source' }
const roadStates: Record<RoadStatus, string> = { open: 'Access reported open', closed: 'Reported closure', unverified: 'Access unverified' }

function MissionNoteForm({ action, missionId, busy, run, close }: Pick<Props, 'run'> & {
  action: NoteAction
  missionId: string
  busy: boolean
  close: () => void
}) {
  const [note, setNote] = useState('')
  const cancelling = action === 'cancel_mission'
  const reason = note.trim()
  const valid = reason.length >= 3 && reason.length <= 240

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid || busy) return
    if (await run({ type: action, missionId, note: reason }, `${missionId} marked ${cancelling ? 'cancelled' : 'failed'}.`)) close()
  }

  return <form className="detail-form" onSubmit={(event) => void submit(event)}>
    <label>{cancelling ? 'Reason for cancellation' : 'Failure report'}
      <textarea value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} minLength={3} maxLength={240} required rows={3} />
    </label>
    {!cancelling && <Message alert>The vehicle will enter maintenance until readiness is recorded. Log recovered cargo through an inventory update.</Message>}
    <div className="form-two">
      <Button type="submit" variant="danger" disabled={!valid || busy}>{cancelling ? 'Confirm cancellation' : 'Record mission failure'}</Button>
      <Button variant="ghost" disabled={busy} onClick={close}>Back</Button>
    </div>
  </form>
}

export function MissionDetails({ mission, state, actor, working, open, run }: Props) {
  const [noteRequest, setNoteRequest] = useState<{ missionId: string; action: NoteAction } | null>(null)
  const evidenceTime = useRouteEvidenceTime(state.updatedAt)
  const scenario = getScenario(state.scenarioId)
  const zone = state.zones.find(({ id }) => id === mission.zoneId)
  const supplier = state.suppliers.find(({ id }) => id === mission.supplierId)
  const vehicle = state.vehicles.find(({ id }) => id === mission.vehicleId)
  const route = state.routes.find(({ id }) => id === mission.routeId)
  const assessment = route && assessRoute(route, state.roadReports, evidenceTime)
  const reports = route ? state.roadReports.filter(({ corridorId }) => route.corridors.includes(corridorId)) : []
  const observedAt = route?.evidence.observedAt
  const risk = assessment?.risk ?? 'unknown'
  const riskScore = riskScores[risk]
  const relatedRuns = getMissionRuns(state.executions, mission.id)

  const planned = mission.status === 'planned'
  const pending = mission.status === 'pending_approval'
  const approved = mission.status === 'approved'
  const dispatched = mission.status === 'dispatched'
  const underway = dispatched || mission.status === 'en_route'
  const controller = actor.role === 'controller'
  const operator = actor.role !== 'viewer'
  const busy = working !== null
  const canCancel = controller && (planned || pending || approved || mission.status === 'replan_required')
  const canFail = operator && underway
  const eligible = Boolean(assessment?.dispatchable && vehicle?.availability === 'available')
  const currentApproval = Boolean(mission.approval?.actorId
    && mission.approval.evidenceAt === route?.evidence.observedAt
    && Date.parse(mission.approval.at) <= evidenceTime.getTime())
  const noteAction = noteRequest?.missionId === mission.id && (noteRequest.action === 'cancel_mission' ? canCancel : canFail)
    ? noteRequest.action : null
  const actionsPaused = busy || noteAction !== null
  const assignmentRequired = planned || pending || approved
  const assessmentNote = assessment?.summary ?? 'Current route evidence is required.'
  const showActions = pending || approved || canCancel || (operator && (planned || underway)) || (assignmentRequired && !eligible)

  return <div className="mission-inspector">
    <DetailHeader title={`Mission ${mission.id}`} description={`${mission.orderId} · ${scenario.name}`} badge={<MissionStatus mission={mission} />} />
    <div className="mission-inspector-body">
      <section className="mission-inspector-section" aria-label="Mission assignment">
        <h3>Assignment</h3>
        <div className="detail-grid">
          <div><small>Incident reference</small><strong className="mono">{scenario.incidentId}</strong></div>
          <div><small>Priority</small><SeverityBadge severity={mission.priority} /></div>
          <div><small>Affected zone</small>{zone
            ? <button type="button" className="text-action" onClick={() => open({ kind: 'zone', id: zone.id })}>{zone.name}</button>
            : <strong>{mission.zoneId}</strong>}</div>
          <div><small>Supply hub</small>{supplier
            ? <button type="button" className="text-action" onClick={() => open({ kind: 'supplier', id: supplier.id })}>{supplier.name}</button>
            : <strong>{mission.supplierId}</strong>}</div>
          <div><small>Assigned vehicle</small>{vehicle
            ? <button type="button" className="text-action mono" aria-label={`Open vehicle ${vehicle.id}`} onClick={() => open({ kind: 'vehicle', id: vehicle.id })}>{vehicle.id} · {vehicle.name}</button>
            : <strong className="mono">{mission.vehicleId}</strong>}</div>
          <div><small>Cargo total</small><strong>{number.format(total(mission.cargo))} units</strong></div>
        </div>
        {mission.approval && <p className="approval-detail"><CircleCheck size={15} /> Approved by {mission.approval.actorId} · {shortDate.format(new Date(mission.approval.at))} IST</p>}
        {mission.reviewNote && <Message alert>{mission.reviewNote}</Message>}
      </section>

      <section className="mission-inspector-section" aria-label="Route evidence">
        <h3>Route evidence</h3>
        {route && <>
          <button type="button" className="route-detail-link" onClick={() => open({ kind: 'route', id: route.id })}>
            <RouteIcon size={18} aria-hidden="true" />
            <span><strong>{route.name}</strong><small>{route.distanceKm} km · ETA {route.durationMin} min · Exercise estimate{riskScore == null ? '' : ` · Risk ${riskScore}/4`}</small></span>
            <RiskBadge risk={risk} /><ArrowUpRight size={15} aria-hidden="true" />
          </button>
          <dl className="mission-inspector-evidence">
            <div><dt>Evidence source</dt><dd><span>{route.evidence.source}</span><small>{provenanceNames[route.evidence.provenance]}</small></dd></div>
            <div><dt>Observed</dt><dd>{observedAt && Number.isFinite(Date.parse(observedAt))
              ? <time dateTime={observedAt}>{shortDate.format(new Date(observedAt))} IST</time>
              : 'Unverified'}</dd></div>
          </dl>
          {reports.length > 0 && <ul className="mission-inspector-reports" aria-label="Corridor reports">{reports.map((report) => (
            <li key={report.corridorId}><strong>{report.corridorId}</strong> · {roadStates[report.status]} · {provenanceNames[report.provenance]}. {report.note}</li>
          ))}</ul>}
        </>}
        {(!assignmentRequired || assessment?.dispatchable) && <Message alert={!assessment?.dispatchable}>{assessmentNote}</Message>}
      </section>

      <section className="mission-inspector-section" aria-label="Mission cargo"><h3>Cargo breakdown</h3><StockList stock={mission.cargo} /></section>

      {relatedRuns.length > 0 && <section className="mission-inspector-section" aria-label="Related agent runs">
        <h3>Related agent runs</h3>
        {relatedRuns.map(({ id, startedAt }) => <button type="button" className="route-detail-link" key={id} onClick={() => open({ kind: 'agents', runId: id })}>
          <Network size={17} aria-hidden="true" /><span><strong>Open planning run</strong><small>{shortDate.format(new Date(startedAt))} IST</small></span><ArrowUpRight size={15} aria-hidden="true" />
        </button>)}
      </section>}
    </div>

    {showActions && <section className="mission-inspector-actions" aria-label="Mission actions">
      {assignmentRequired && !eligible && <Message alert>{
        assessment?.dispatchable ? 'Check assigned vehicle readiness before continuing.' : assessmentNote
      }</Message>}
      {approved && eligible && !currentApproval && <Message alert>Route approval needs to be renewed. Run the agents to prepare an updated proposal.</Message>}
      {(pending || approved) && !controller && <Message>A controller must approve and record dispatch.</Message>}
      {pending && controller && <Message>Approval reserves stock and the vehicle. Dispatch is a separate controller action.</Message>}

      {planned && operator && <Button variant="primary" className="detail-primary" disabled={actionsPaused || !eligible} onClick={() => void run(
        { type: 'submit_mission', missionId: mission.id }, `${mission.id} submitted for approval.`,
      )}>Submit for approval</Button>}
      {pending && controller && <Button variant="primary" className="detail-primary" disabled={actionsPaused || !eligible} onClick={() => void run(
        { type: 'approve', missionId: mission.id }, `${mission.id} approved. Awaiting dispatch.`,
      )}><ClipboardCheck size={16} />Approve mission</Button>}
      {approved && controller && <Button variant="primary" className="detail-primary" disabled={actionsPaused || !eligible || !currentApproval} onClick={() => void run(
        { type: 'dispatch', missionId: mission.id }, `${mission.id} marked dispatched in this exercise.`,
      )}><Truck size={16} />Record exercise dispatch</Button>}
      {dispatched && operator && <Button variant="primary" className="detail-primary" disabled={actionsPaused} onClick={() => void run(
        { type: 'start_transit', missionId: mission.id }, `${mission.id} marked in transit in this exercise.`,
      )}><Truck size={16} />Mark in transit</Button>}
      {mission.status === 'en_route' && operator && <Button variant="primary" className="detail-primary" disabled={actionsPaused} onClick={() => void run(
        { type: 'deliver', missionId: mission.id }, `${mission.id} marked delivered.`,
      )}><CircleCheck size={16} />Mark delivered</Button>}
      {!noteAction && ((pending && operator) || (dispatched && operator) || canCancel || canFail) && <div className="mission-inspector-secondary">
        {pending && operator && <Button size="sm" disabled={busy} onClick={() => void run(
          { type: 'hold_mission', missionId: mission.id }, `${mission.id} held as planned.`,
        )}>Hold as planned</Button>}
        {dispatched && operator && <Button size="sm" disabled={busy} onClick={() => void run(
          { type: 'deliver', missionId: mission.id }, `${mission.id} marked delivered.`,
        )}>Mark delivered</Button>}
        {canCancel && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setNoteRequest(
          { missionId: mission.id, action: 'cancel_mission' },
        )}>Cancel mission</Button>}
        {canFail && <Button variant="ghost" size="sm" disabled={busy} onClick={() => setNoteRequest(
          { missionId: mission.id, action: 'fail_mission' },
        )}>Report failure</Button>}
      </div>}
      {noteAction && <MissionNoteForm key={`${mission.id}/${noteAction}`} action={noteAction} missionId={mission.id} busy={busy} run={run} close={() => setNoteRequest(null)} />}
    </section>}
  </div>
}
