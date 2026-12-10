import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity, Bell, Boxes, ChevronDown, CircleCheck, ClipboardList, Clock3, Crosshair, FlaskConical, LayoutDashboard, LoaderCircle,
  LockKeyhole, MapPin, Network, Play, Radio, Truck, X,
} from 'lucide-react'
import type { FormEvent } from 'react'
import type { Command, MissionStatus, ScenarioId } from '../supabase/functions/_shared/relief/model.ts'
import { isPlanningCommand } from '../supabase/functions/_shared/relief/model.ts'
import { assessRoute } from '../supabase/functions/_shared/relief/planning.ts'
import { getScenario, scenarios } from '../supabase/functions/_shared/relief/scenarios.ts'
import { AgentIntelligence } from './components/agent-intelligence'
import { ActivityPanel, AgentPanel, ApprovalQueue, IncidentTriage, MapPanel, MissionTable, OverviewMetrics, type Detail } from './components/dashboard'
import { DetailDialog } from './components/detail'
import { AlertsPanel, NotificationsDialog } from './components/notifications'
import { Registers } from './components/registers'
import { Button } from './components/ui/button'
import { SeverityBadge } from './components/ui/operation-detail'
import { getOperationalSignals, useReadNotifications, type OperationalSignal } from './lib/operational-signals'
import { viewDescriptions, viewNames, type View } from './lib/presentation'
import { supabase } from './lib/supabase'
import { shortDate, since } from './lib/utils'
import { useWorkspace } from './lib/workspace'

const navigation = [
  { id: 'overview', label: 'Overview', compact: 'Overview', icon: LayoutDashboard },
  { id: 'zones', label: 'Affected zones', compact: 'Zones', icon: MapPin },
  { id: 'missions', label: 'Missions', compact: 'Missions', icon: ClipboardList },
  { id: 'supply', label: 'Supply Network', compact: 'Supply', icon: Boxes },
  { id: 'fleet', label: 'Fleet', compact: 'Fleet', icon: Truck },
  { id: 'agents', label: 'Agent Intelligence', compact: 'Agents', icon: Network },
] as const

function Wordmark({ goHome }: { goHome?: () => void }) {
  const content = <><span className="brand-symbol"><Crosshair size={25} strokeWidth={1.9} /></span><span className="brand-type"><strong>RELIEF<span>-X</span></strong><small>RESPONSE OPERATIONS</small></span></>
  return goHome ? <button className="brand" onClick={goHome} aria-label="RELIEF-X home">{content}</button> : <div className="brand">{content}</div>
}

function SignIn() {
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!supabase) return
    const data = new FormData(event.currentTarget)
    setSubmitting(true)
    setError('')
    try {
      const { error: authError } = await supabase.auth.signInWithPassword({
        email: String(data.get('email') ?? '').trim(), password: String(data.get('password') ?? ''),
      })
      if (authError) setError(authError.message)
    } catch {
      setError('The authentication service is unavailable. Try again.')
    } finally {
      setSubmitting(false)
    }
  }
  return <main className="sign-in-screen">
    <div className="panel auth-panel"><Wordmark /><span className="auth-icon"><LockKeyhole size={24} /></span><h1>Operator sign-in</h1><p>Use your assigned account to access the shared exercise.</p>
      <form className="detail-form" onSubmit={submit}>
        <label>Email address<input name="email" type="email" autoComplete="email" required /></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
        {error && <p className="form-error" role="alert">{error}</p>}
        <Button type="submit" variant="primary" disabled={submitting}>{submitting ? 'Signing in…' : 'Sign in'}</Button>
      </form>
    </div>
  </main>
}

export default function App() {
  const { scenarioId, selectScenario, snapshot: savedSnapshot, userId, working, progress, loadError, refresh, send, resetExercise } = useWorkspace()
  const [time, setTime] = useState(() => Date.now())
  const [view, setView] = useState<View>('overview')
  const [detail, setDetail] = useState<Detail | null>(null)
  const [mapExpanded, setMapExpanded] = useState(false)
  const [missionStatus, setMissionStatus] = useState<MissionStatus | 'all'>('all')
  const [notificationsOpen, setNotificationsOpen] = useState(false)
  const [notice, setNotice] = useState<{ message: string; type: 'success' | 'error' } | null>(null)
  const dialogFocus = useRef<{ origin: HTMLElement | SVGElement | null; open: boolean }>({ origin: null, open: false })
  const scenario = getScenario(scenarioId)
  const snapshot = useMemo(() => {
    if (!savedSnapshot) return null
    const { state } = savedSnapshot
    const recordedAt = Date.parse(state.updatedAt)
    const assessmentTime = new Date(recordedAt > time ? recordedAt : time)
    const assessments = state.routes.map((route) => assessRoute(route, state.roadReports, assessmentTime))
    return { ...savedSnapshot, state: { ...state, assessments } }
  }, [savedSnapshot, time])
  const canEdit = snapshot?.actor.role !== 'viewer'
  const zones = snapshot?.state.zones ?? []
  const severity = zones.some((zone) => zone.severity === 'critical') ? 'critical' : zones.some((zone) => zone.severity === 'high') ? 'high' : 'moderate'
  const lastUpdate = snapshot?.state.updatedAt
  const signals = useMemo(() => snapshot ? getOperationalSignals(snapshot.state) : { alerts: [], notifications: [] }, [snapshot])
  const criticalAlerts = signals.alerts.filter((item) => item.severity === 'critical').length
  const pendingApprovals = snapshot?.state.missions.filter((mission) => mission.status === 'pending_approval').length ?? 0
  const { isRead, markRead, markAll } = useReadNotifications(`${supabase ? 'shared' : 'exercise'}/${userId ?? 'guest'}/${scenarioId}`)
  const unread = signals.notifications.filter((item) => !isRead(item.id)).length

  useEffect(() => {
    const timer = window.setInterval(() => setTime(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(null), 6500)
    return () => window.clearTimeout(timer)
  }, [notice])

  useEffect(() => {
    if (!mapExpanded) return
    function closeMap(event: KeyboardEvent) {
      if (event.key === 'Escape' && !detail) setMapExpanded(false)
    }
    window.addEventListener('keydown', closeMap)
    return () => window.removeEventListener('keydown', closeMap)
  }, [mapExpanded, detail])

  function navigate(destination: View, status: MissionStatus | 'all' = 'all') {
    if (document.activeElement?.closest('[role="dialog"]')) dialogFocus.current.origin = null
    dialogFocus.current.open = false
    setView(destination)
    setMissionStatus(status)
    setMapExpanded(false)
    setDetail(null)
    setNotificationsOpen(false)
    window.scrollTo({ top: 0 })
  }

  function rememberDialogOpener() {
    const origin = document.activeElement
    if ((origin instanceof HTMLElement || origin instanceof SVGElement) && origin !== document.body && !origin.closest('[role="dialog"]')) {
      dialogFocus.current.origin = origin
    }
    dialogFocus.current.open = true
  }

  function restoreDialogFocus(event: Event) {
    event.preventDefault()
    if (dialogFocus.current.open) return
    const origin = dialogFocus.current.origin
    dialogFocus.current.origin = null
    origin?.focus({ preventScroll: true })
    if (document.activeElement !== origin) document.getElementById('main')?.focus({ preventScroll: true })
  }

  function openDetail(next: Detail) {
    rememberDialogOpener()
    setNotice(null)
    setDetail(next)
    setNotificationsOpen(false)
  }

  function closeDetail() {
    dialogFocus.current.open = false
    setDetail(null)
  }

  function openNotifications() {
    rememberDialogOpener()
    setDetail(null)
    setNotificationsOpen(true)
  }

  function closeNotifications() {
    dialogFocus.current.open = false
    setNotificationsOpen(false)
  }

  function followSignal(destination: OperationalSignal['destination'], id: string) {
    markRead(id)
    if ('detail' in destination) openDetail(destination.detail)
    else navigate(destination.view)
  }

  function focusAlerts() {
    const section = document.getElementById('operations-alerts')
    const target = section?.querySelector<HTMLButtonElement>('[data-severity="critical"] button') ?? section
    target?.focus({ preventScroll: true })
    section?.scrollIntoView({ block: 'nearest' })
  }

  function reviewApprovals() {
    navigate('missions', 'pending_approval')
  }

  async function run(command: Command, success?: string) {
    setNotice(null)
    try {
      const result = await send(command)
      const proposals = result.missions.filter((mission) => mission.status === 'pending_approval').length
      const message = success ?? `Planning complete. ${proposals} ${proposals === 1 ? 'mission awaits' : 'missions await'} approval.`
      setNotice({ message, type: 'success' })
      return true
    } catch (error) {
      setNotice({ message: error instanceof Error ? error.message : 'The command could not be completed.', type: 'error' })
      return false
    }
  }

  if (supabase && userId === null) return <SignIn />

  return <div className="app-shell">
    <a className="skip-link" href="#main">Skip to command centre</a>
    <aside className="sidebar">
      <div className="sidebar-brand"><Wordmark goHome={() => navigate('overview')} /></div>
      <nav className="navigation" aria-label="Primary navigation">
        <p className="navigation-label">Operations</p>
        {navigation.map(({ id, icon: Icon, label, compact }) => (
          <button key={id} onClick={() => navigate(id)} className={view === id ? 'nav-active' : ''} aria-label={label} aria-current={view === id ? 'page' : undefined}>
            <Icon size={17} strokeWidth={1.8} /><span className="nav-full" aria-hidden="true">{label}</span><span className="nav-compact" aria-hidden="true">{compact}</span>
          </button>
        ))}
      </nav>
      <div className="sidebar-footer"><Clock3 size={15} /><span>India Standard Time</span><strong>IST</strong></div>
    </aside>
    <header className="topbar">
      <div className="topbar-inner">
        <div className="mobile-brand"><Wordmark goHome={() => navigate('overview')} /></div>
        <div className="topbar-context"><Radio size={15} /><span>Incident workspace</span><span className="context-divider" /><strong className="mono">{scenario.incidentId}</strong></div>
        <div className="topbar-actions">
          <span className="mode-badge"><FlaskConical size={13} />{supabase ? 'Shared exercise' : 'Simulation mode'}</span>
          <span className="topbar-divider" />
          <Button className="notification-trigger" variant="ghost" size="icon" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} onClick={openNotifications} disabled={!snapshot}>
            <Bell size={18} />{unread > 0 && <span className="notification-count" aria-hidden="true">{unread > 99 ? '99+' : unread}</span>}
          </Button>
          <button className="operator-button" aria-label="Operator profile" title="Operator profile" onClick={() => openDetail({ kind: 'profile' })} disabled={!snapshot}>{snapshot?.actor.role === 'viewer' ? 'OB' : snapshot?.actor.role === 'operator' ? 'OP' : 'IC'}</button>
        </div>
      </div>
    </header>

    <main className={`shell-content${view === 'overview' ? ' command-workspace' : ''}`} id="main" tabIndex={-1}>
      <header className={`page-header${view === 'overview' ? ' command-header' : ''}`}>
        <div>
          <div className="page-overline"><span>{view === 'overview' ? 'Incident overview' : scenario.name}</span><span className="mobile-incident-id mono">{scenario.incidentId}</span></div>
          <h1>{viewNames[view]}</h1>
          {view === 'overview' ? <p className="incident-subtitle"><strong>{scenario.name}</strong><span className="incident-region"><MapPin size={14} />{scenario.region}</span></p> : <p>{viewDescriptions[view]}</p>}
        </div>
        <div className="page-controls">
          <label className="scenario-select"><MapPin size={16} /><span className="scenario-select-text"><small>Scenario</small><strong>{scenario.name}</strong></span><ChevronDown size={15} className="scenario-chevron" />
            <select aria-label="Scenario" value={scenarioId} disabled={working !== null} onChange={(event) => { selectScenario(event.target.value as ScenarioId); setDetail(null); setNotice(null) }}>
              {scenarios.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {canEdit && <Button className="run-button" variant="primary" disabled={!snapshot || working !== null} onClick={() => void run({ type: 'run' })}>
            {working === 'run' ? <LoaderCircle className="spin" size={16} /> : <Play size={15} fill="currentColor" />}<span>{working === 'run' ? 'Running agents' : 'Run agents'}</span>
          </Button>}
        </div>
      </header>

      {view === 'overview' && <section className="incident-strip" aria-label="Incident details">
        <div><span>Disaster type</span><strong>{scenario.kind}</strong></div>
        <div><span>Incident severity</span>{zones.length ? <SeverityBadge severity={severity} /> : <strong>Awaiting assessment</strong>}</div>
        <div><span>Field condition</span><strong>{scenario.condition}</strong></div>
        <div><span>Last update</span>{lastUpdate ? <time dateTime={lastUpdate} title={`${shortDate.format(new Date(lastUpdate))} IST`}>{since(lastUpdate)}</time> : <strong>Awaiting snapshot</strong>}</div>
      </section>}

      {!snapshot ? <section className="panel workspace-placeholder">{loadError ? <><h2>Workspace unavailable</h2><p>{loadError}</p><div className="panel-actions"><Button onClick={refresh}>Retry connection</Button>{supabase && <Button variant="ghost" onClick={() => { void supabase?.auth.signOut() }}>Sign out</Button>}</div></> : <><LoaderCircle className="spin" size={25} /><p>Loading exercise workspace…</p></>}</section>
        : view === 'overview' ? <>
          <IncidentTriage critical={criticalAlerts} approvals={pendingApprovals} onAlerts={focusAlerts} onApprovals={reviewApprovals} />
          <div className={`command-grid${mapExpanded ? ' command-grid--expanded' : ''}`}>
            <MapPanel state={snapshot.state} scenario={scenario} canEdit={canEdit} expanded={mapExpanded} onToggle={() => setMapExpanded((value) => !value)} open={openDetail} />
            <aside className="command-rail" aria-label="Operational decisions">
              <div id="operations-alerts" tabIndex={-1}><AlertsPanel alerts={signals.alerts} criticalCount={criticalAlerts} onCritical={focusAlerts} onNavigate={followSignal} onViewAll={openNotifications} /></div>
              <ApprovalQueue count={pendingApprovals} onReview={reviewApprovals} />
              <AgentPanel state={snapshot.state} executions={progress} busy={working !== null && isPlanningCommand(working)} open={openDetail} />
            </aside>
            <OverviewMetrics state={snapshot.state} goZones={() => navigate('zones')} goSupply={() => navigate('supply')} goMissions={() => navigate('missions')} />
            <MissionTable state={snapshot.state} open={openDetail} compact goMissions={() => navigate('missions')} />
            <ActivityPanel state={snapshot.state} open={openDetail} />
          </div>
        </> : view === 'agents' ? <AgentIntelligence key={scenarioId} state={snapshot.state} open={openDetail} />
          : <Registers key={`${view}/${scenarioId}/${missionStatus}`} state={snapshot.state} view={view} open={openDetail} initialMissionStatus={missionStatus} />}

      <footer className="app-footer"><span><FlaskConical size={13} /> Exercise data · Conditions and deployments are simulated</span><span className="mono">{scenario.incidentId} <i /> IST</span></footer>
    </main>

    {snapshot && detail && <DetailDialog key={JSON.stringify(detail)} detail={detail} state={snapshot.state} actor={snapshot.actor} working={working} onClose={closeDetail} onCloseAutoFocus={restoreDialogFocus} open={openDetail} run={run} resetExercise={resetExercise} notice={notice} />}

    {snapshot && notificationsOpen && <NotificationsDialog notifications={signals.notifications} isRead={isRead} onMarkAll={markAll}
      onNavigate={followSignal} onClose={closeNotifications} onCloseAutoFocus={restoreDialogFocus} />}

    {notice && !detail && <div role={notice.type === 'error' ? 'alert' : 'status'} className={`toast toast-${notice.type}`}>
      {notice.type === 'success' ? <CircleCheck size={20} /> : <Activity size={20} />}<span>{notice.message}</span><Button variant="ghost" size="icon" aria-label="Dismiss notification" onClick={() => setNotice(null)}><X size={17} /></Button>
    </div>}
  </div>
}
