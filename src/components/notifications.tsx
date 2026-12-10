import { Bell, CheckCheck, ChevronRight, CircleCheck, Info, ShieldAlert, TriangleAlert } from 'lucide-react'
import type { OperationalSignal } from '../lib/operational-signals'
import { shortDate, since } from '../lib/utils'
import { Button } from './ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './ui/dialog'
import './notifications.css'

const signalDisplay = {
  critical: { label: 'Critical', icon: ShieldAlert, tone: 'rose' },
  warning: { label: 'Warning', icon: TriangleAlert, tone: 'amber' },
  info: { label: 'Update', icon: Info, tone: 'neutral' },
  success: { label: 'Success', icon: CircleCheck, tone: 'green' },
}

type NavigateSignal = (destination: OperationalSignal['destination'], id: string) => void

function SignalRow({ signal, unread, onClick }: { signal: OperationalSignal; unread?: boolean; onClick: () => void }) {
  const { label, icon: Icon, tone } = signalDisplay[signal.severity]
  const parsed = Date.parse(signal.at)
  const valid = Number.isFinite(parsed)
  return <li className={`signal-row tone-${tone}`} data-severity={signal.severity} data-unread={unread || undefined}>
    <button type="button" className="signal-row-button" onClick={onClick}>
      <span className="signal-icon tone-icon"><Icon size={16} aria-hidden="true" /></span>
      <span className="signal-main">
        <span className="signal-meta"><span>{label}</span>{valid && <time dateTime={signal.at} title={`${shortDate.format(parsed)} IST`}>{since(signal.at)}</time>}</span>
        <strong>{signal.title}</strong>
        <span className="signal-detail">{signal.detail}</span>
      </span>
      {unread && <><i className="signal-unread" aria-hidden="true" /><span className="sr-only">Unread</span></>}
      <ChevronRight className="signal-chevron" size={15} aria-hidden="true" />
    </button>
  </li>
}

export function NotificationsDialog({ notifications, isRead, onMarkAll, onNavigate, onClose, onCloseAutoFocus }: {
  notifications: OperationalSignal[]
  isRead: (id: string) => boolean
  onMarkAll: (ids: string[]) => void
  onNavigate: NavigateSignal
  onClose: () => void
  onCloseAutoFocus: (event: Event) => void
}) {
  const unread = notifications.filter((notification) => !isRead(notification.id))
  return <Dialog open onOpenChange={(open) => { if (!open) onClose() }}>
    <DialogContent className="notifications-dialog" onCloseAutoFocus={onCloseAutoFocus}>
      <header className="notifications-header">
        <span className="panel-heading-icon"><Bell size={17} aria-hidden="true" /></span>
        <div><DialogTitle>Notifications</DialogTitle><DialogDescription aria-live="polite">{unread.length} unread</DialogDescription></div>
      </header>
      {notifications.length > 0 ? <>
        <div className="notifications-toolbar"><Button type="button" variant="ghost" size="sm" disabled={!unread.length} onClick={() => onMarkAll(unread.map((item) => item.id))}><CheckCheck size={16} aria-hidden="true" />Mark all as read</Button></div>
        <ol className="signal-list notifications-list" aria-label="Operation notifications">
          {notifications.map((signal) => <SignalRow key={signal.id} signal={signal} unread={!isRead(signal.id)} onClick={() => {
            onClose()
            onNavigate(signal.destination, signal.id)
          }} />)}
        </ol>
      </> : <p className="notifications-empty"><Bell size={18} aria-hidden="true" />No exercise notifications yet.</p>}
    </DialogContent>
  </Dialog>
}

export function AlertsPanel({ alerts, criticalCount, onCritical, onNavigate, onViewAll }: {
  alerts: OperationalSignal[]
  criticalCount: number
  onCritical: () => void
  onNavigate: NavigateSignal
  onViewAll: () => void
}) {
  return <section className="panel alerts-panel" aria-label="Operational alerts">
    <header className="panel-header">
      <div className="panel-heading">
        <h2>Operational alerts</h2>
      </div>
      <Button type="button" variant="ghost" size="sm" onClick={onViewAll}>View all <ChevronRight size={14} aria-hidden="true" /></Button>
    </header>
    <div className="alerts-totals">
      <button type="button" className="critical-total" data-critical={criticalCount > 0 || undefined}
        aria-label={`Critical alerts ${criticalCount}`} onClick={onCritical}>
        <strong className="metric-value">{criticalCount}</strong><span>critical</span>
      </button>
      <span>{alerts.length} active</span>
    </div>
    {alerts.length > 0 ? <ol className="signal-list alerts-list" aria-label="Active alerts">
      {alerts.map((signal) => <SignalRow key={signal.id} signal={signal} onClick={() => onNavigate(signal.destination, signal.id)} />)}
    </ol> : <p className="notifications-empty"><CircleCheck size={17} aria-hidden="true" />No active alerts.</p>}
  </section>
}
