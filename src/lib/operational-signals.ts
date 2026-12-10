import { useEffect, useState } from 'react'
import { resources } from '../../supabase/functions/_shared/relief/model.ts'
import type { AgentExecution, Mission, OperationEvent, OperationState, RoadReport } from '../../supabase/functions/_shared/relief/model.ts'
import type { Detail } from '../components/dashboard.tsx'
import { agentDisplay, type View } from './presentation.ts'
import { getNetworkInventory } from './operations-directory.ts'
import { number, resourceNames } from './utils.ts'

export interface OperationalSignal {
  id: string
  title: string
  detail: string
  at: string
  severity: 'critical' | 'warning' | 'info' | 'success'
  destination: { detail: Detail } | { view: View }
}

const severityOrder = { critical: 0, warning: 1, info: 2, success: 3 }
const newestFirst = (a: OperationalSignal, b: OperationalSignal) => Date.parse(b.at) - Date.parse(a.at)

function roadDestination(state: OperationState, corridorOrRoute?: string): OperationalSignal['destination'] {
  const route = state.routes.find((item) => item.id === corridorOrRoute || item.corridors.includes(corridorOrRoute ?? ''))
  return route ? { detail: { kind: 'route', id: route.id } } : { view: 'overview' }
}

function currentRoadReport(state: OperationState, event: OperationEvent): RoadReport | undefined {
  return state.roadReports.find((report) => report.reportedAt === event.at && report.actorId === event.actorId
    && (event.entityId === undefined || report.corridorId === event.entityId))
}

function eventSignal(state: OperationState, event: OperationEvent): OperationalSignal {
  const { id, title, detail, at, entityId } = event
  const signal = { id, title, detail, at }
  if (event.kind === 'road') {
    const report = currentRoadReport(state, event)
    const status = report?.status ?? (title === 'Road closure reported' ? 'closed' : title === 'Road access awaiting verification' ? 'unverified' : 'open')
    return { ...signal, severity: status === 'closed' ? 'critical' : status === 'unverified' ? 'warning' : 'info',
      destination: roadDestination(state, entityId ?? report?.corridorId) }
  }
  if (event.kind === 'inventory') {
    const depot = state.suppliers.find((supplier) => supplier.id === entityId)
    return { ...signal, severity: 'info', destination: depot ? { detail: { kind: 'supplier', id: depot.id } } : { view: 'supply' } }
  }
  if (event.kind === 'fleet') {
    const vehicle = state.vehicles.find((item) => item.id === entityId)
    return { ...signal, severity: 'info', destination: vehicle ? { detail: { kind: 'vehicle', id: vehicle.id } } : { view: 'fleet' } }
  }
  if (event.kind === 'incident') {
    const zone = state.zones.find((item) => item.id === entityId)
    return { ...signal, severity: zone?.severity === 'critical' ? 'critical' : zone?.severity === 'high' ? 'warning' : 'info',
      destination: zone ? { detail: { kind: 'zone', id: zone.id } } : { view: 'overview' } }
  }
  const mission = state.missions.find((item) => item.id === entityId)
  const severity = event.kind === 'delivery' || event.kind === 'approval' ? 'success' : event.kind === 'review' ? 'warning' : 'info'
  return { ...signal, severity, destination: mission ? { detail: { kind: 'mission', id: mission.id } }
    : event.kind === 'planning' ? { detail: { kind: 'agents' } } : { view: 'missions' } }
}

function activeRoadSignals(state: OperationState): OperationalSignal[] {
  const latest = new Map<string, RoadReport>()
  for (const report of state.roadReports) {
    const previous = latest.get(report.corridorId)
    if (!previous || Date.parse(report.reportedAt) > Date.parse(previous.reportedAt)) latest.set(report.corridorId, report)
  }
  return [...latest.values()].flatMap((report) => {
    if (report.status === 'open') return []
    const event = state.events.find((item) => item.kind === 'road' && currentRoadReport(state, item) === report)
    return [{ id: event?.id ?? `road/${report.corridorId}/${report.reportedAt}`, at: report.reportedAt,
      title: report.status === 'closed' ? 'Road closure reported' : 'Road access unverified',
      detail: [report.corridorId, report.note].filter(Boolean).join(' · '),
      severity: report.status === 'closed' ? 'critical' : 'warning', destination: roadDestination(state, report.corridorId) }]
  })
}

function missionSignal(state: OperationState, mission: Mission): OperationalSignal | undefined {
  const { status } = mission
  const pending = status === 'pending_approval'
  const failed = status === 'failed'
  const needsReview = status === 'replan_required' || (Boolean(mission.reviewNote) && (status === 'en_route' || status === 'dispatched'))
  if (!pending && !failed && !needsReview) return undefined
  const event = state.events.find((item) => item.kind === (pending ? 'planning' : 'review') && item.entityId === mission.id && item.at === mission.updatedAt)
  const destination = state.zones.find((zone) => zone.id === mission.zoneId)
  return {
    id: event?.id ?? `mission/${mission.id}/${status}/${mission.updatedAt}`,
    title: `${mission.id} ${pending ? 'awaiting approval' : failed ? 'failed' : 'requires review'}`,
    detail: mission.reviewNote ?? (pending ? `${destination?.name ?? 'Relief delivery'} · Controller review required.` : `${destination?.name ?? 'Relief delivery'} · Review the mission record.`),
    at: mission.updatedAt,
    severity: pending ? 'info' : mission.priority === 'critical' ? 'critical' : 'warning',
    destination: { detail: { kind: 'mission', id: mission.id } },
  }
}

function failureSignal(execution: AgentExecution): OperationalSignal {
  return {
    id: execution.id, title: `${agentDisplay[execution.agent].name} execution failed`, detail: execution.summary,
    at: execution.completedAt, severity: 'warning', destination: { detail: { kind: 'agents', agent: execution.agent, runId: execution.runId } },
  }
}

export function getOperationalSignals(state: OperationState): { alerts: OperationalSignal[]; notifications: OperationalSignal[] } {
  const alerts = activeRoadSignals(state)
  const notifications = new Map(state.events.map((event) => [event.id, eventSignal(state, event)]))

  for (const mission of state.missions) {
    const signal = missionSignal(state, mission)
    if (!signal) continue
    if (signal.severity === 'info') notifications.set(signal.id, signal)
    else alerts.push(signal)
  }

  const { shortage } = getNetworkInventory(state)
  for (const resource of resources) {
    if (shortage[resource] === 0) continue
    alerts.push({ id: `shortage/${resource}/${shortage[resource]}`, title: `${resourceNames[resource]} shortage`,
      detail: `${number.format(shortage[resource])} units below outstanding exercise demand.`, at: state.updatedAt,
      severity: 'warning', destination: { view: 'supply' } })
  }

  const latest = new Map<string, AgentExecution>()
  for (const execution of state.executions) {
    const previous = latest.get(execution.agent)
    const later = previous ? Date.parse(execution.completedAt) - Date.parse(previous.completedAt) : 1
    if (later > 0 || (later === 0 && execution.attempt > (previous?.attempt ?? 0))) latest.set(execution.agent, execution)
    if (execution.status === 'failed') notifications.set(execution.id, failureSignal(execution))
    if (execution.agent === 'route' && execution.status === 'completed' && execution.runId !== 'initial-exercise') {
      notifications.set(`route/${execution.id}`, {
        id: `route/${execution.id}`, title: 'Routes reassessed', detail: execution.summary, at: execution.completedAt,
        severity: 'info', destination: { detail: { kind: 'agents', agent: 'route', runId: execution.runId } },
      })
    }
  }
  for (const execution of latest.values()) {
    if (execution.status === 'failed') alerts.push(failureSignal(execution))
  }

  for (const signal of alerts) notifications.set(signal.id, signal)
  return {
    alerts: alerts.sort((a, b) => severityOrder[a.severity] - severityOrder[b.severity] || newestFirst(a, b)),
    notifications: [...notifications.values()].sort(newestFirst),
  }
}

function readStoredIds(key: string): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (Array.isArray(value)) return value.filter((id) => typeof id === 'string')
  } catch {
    // Browser storage is optional in the current session.
  }
  return []
}

export function useReadNotifications(scope: string) {
  const key = `relief-x:notifications:v2:${scope}`
  const [cache, setCache] = useState<Record<string, Set<string>>>(() => ({ [key]: new Set(readStoredIds(key)) }))
  const read = cache[key] ?? new Set(readStoredIds(key))

  useEffect(() => {
    function onStorage(event: StorageEvent) {
      if (event.key === key) setCache((current) => ({ ...current, [key]: new Set(readStoredIds(key)) }))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [key])

  function markAll(ids: string[]): void {
    const next = new Set([...read, ...readStoredIds(key), ...ids])
    setCache((current) => ({ ...current, [key]: next }))
    try {
      localStorage.setItem(key, JSON.stringify([...next]))
    } catch {
      // The current tab can keep its read state in memory.
    }
  }

  return { isRead: (id: string) => read.has(id), markRead: (id: string) => markAll([id]), markAll }
}
