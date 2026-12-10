import { useEffect, useRef, useState } from 'react'
import type { Actor, AgentExecution, Command, OperationResponse, OperationState, ScenarioId } from '../../supabase/functions/_shared/relief/model.ts'
import { applyCommand } from '../../supabase/functions/_shared/relief/engine.ts'
import { createScenarioState } from '../../supabase/functions/_shared/relief/scenarios.ts'
import { invokeOperations, subscribeToWorkspace, supabase } from './supabase'

const localActor: Actor = { id: 'exercise-controller', role: 'controller' }
const defaultScenario: ScenarioId = 'chennai-flood'
const storageKey = (id: ScenarioId) => `relief-x:exercise:v1:${id}`
const storedCollections = ['zones', 'suppliers', 'vehicles', 'routes', 'roadReports', 'assessments', 'missions', 'executions', 'events'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isStoredRoute(value: unknown): boolean {
  return isRecord(value) && typeof value.id === 'string' && typeof value.name === 'string'
    && Array.isArray(value.points) && Array.isArray(value.corridors) && value.corridors.every((item: unknown) => typeof item === 'string')
    && isRecord(value.evidence) && typeof value.evidence.source === 'string' && typeof value.evidence.observedAt === 'string'
    && Number.isFinite(Date.parse(value.evidence.observedAt))
}

function readStoredExercise(id: ScenarioId): OperationState | null {
  try {
    const stored = localStorage.getItem(storageKey(id))
    if (!stored) return null
    const state: unknown = JSON.parse(stored)
    if (!isRecord(state)) return null
    const snapshot = state as Partial<OperationState>
    if (snapshot.scenarioId !== id || typeof snapshot.revision !== 'number' || snapshot.revision < 0
      || !Number.isSafeInteger(snapshot.revision) || typeof snapshot.updatedAt !== 'string'
      || !Number.isFinite(Date.parse(snapshot.updatedAt))) return null
    const hasCollections = storedCollections.every((key) => {
      const records = snapshot[key]
      return Array.isArray(records) && records.every(isRecord)
    })
    return hasCollections && snapshot.routes?.every(isStoredRoute) ? snapshot as OperationState : null
  } catch {
    // Unavailable storage or interrupted writes should not stop the exercise from opening.
    return null
  }
}

function exerciseResponse(id: ScenarioId): OperationResponse {
  return { state: readStoredExercise(id) ?? createScenarioState(id), actor: localActor }
}

export function useWorkspace() {
  const [scenarioId, setScenarioId] = useState<ScenarioId>(defaultScenario)
  const [snapshot, setSnapshot] = useState<OperationResponse | null>(() => supabase ? null : exerciseResponse(defaultScenario))
  const [userId, setUserId] = useState<string | null | undefined>(supabase ? undefined : localActor.id)
  const [working, setWorking] = useState<Command['type'] | null>(null)
  const [progress, setProgress] = useState<AgentExecution[]>([])
  const [loadError, setLoadError] = useState('')
  const [refreshCounter, setRefreshCounter] = useState(0)
  const commandInFlight = useRef(false)

  useEffect(() => {
    if (!supabase) return
    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setUserId(session?.user.id ?? null)
      if (!session) setSnapshot(null)
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!supabase || !userId) return
    let active = true
    async function refresh() {
      try {
        const next = await invokeOperations({ action: 'snapshot', scenarioId })
        if (active) {
          setSnapshot((current) => current?.state.scenarioId === scenarioId && current.state.revision > next.state.revision ? current : next)
          setLoadError('')
        }
      } catch (error) {
        if (active) setLoadError(error instanceof Error ? error.message : 'Workspace could not be loaded.')
      }
    }
    void refresh()
    const disconnect = subscribeToWorkspace(scenarioId, () => { void refresh() })
    return () => { active = false; disconnect() }
  }, [scenarioId, userId, refreshCounter])

  useEffect(() => {
    if (supabase) return
    function onStorage(event: StorageEvent) {
      if (event.key === storageKey(scenarioId)) setSnapshot(exerciseResponse(scenarioId))
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [scenarioId])

  function selectScenario(id: ScenarioId) {
    if (commandInFlight.current || id === scenarioId) return
    setLoadError('')
    setProgress([])
    setScenarioId(id)
    if (!supabase) setSnapshot(exerciseResponse(id))
  }

  async function resetExercise() {
    if (supabase || commandInFlight.current) return
    const key = storageKey(scenarioId)
    function reset() {
      const state = createScenarioState(scenarioId)
      state.revision = Math.max(readStoredExercise(scenarioId)?.revision ?? 0, snapshot?.state.revision ?? 0) + 1
      try {
        localStorage.setItem(key, JSON.stringify(state))
      } catch {
        // The current tab can still reset if browser storage is unavailable.
      }
      setSnapshot({ state, actor: localActor })
      setProgress([])
    }
    if (navigator.locks) await navigator.locks.request(key, reset)
    else reset()
  }

  async function send(command: Command): Promise<OperationState> {
    if (!snapshot || snapshot.state.scenarioId !== scenarioId || commandInFlight.current) throw new Error('Wait for the workspace to finish loading.')
    commandInFlight.current = true
    setProgress([])
    setWorking(command.type)
    const requestId = crypto.randomUUID()
    try {
      if (!supabase) {
        const inTab = snapshot.state
        const execute = async () => {
          const stored = readStoredExercise(scenarioId)
          if (stored && stored.revision !== inTab.revision) {
            setSnapshot({ state: stored, actor: localActor })
            throw new Error('The exercise changed in another tab. Review the updated state and retry.')
          }
          const next = await applyCommand(stored ?? inTab, command, localActor, {
            now: new Date(), requestId, provenance: 'exercise',
            onExecution: (execution) => setProgress((current) => [...current, execution]),
          })
          try {
            localStorage.setItem(storageKey(scenarioId), JSON.stringify(next.state))
          } catch {
            // The exercise remains available in memory when browser storage fails.
          }
          setSnapshot({ state: next.state, actor: localActor })
          return next.state
        }
        return await (navigator.locks ? navigator.locks.request(storageKey(scenarioId), execute) : execute())
      }
      const result = await invokeOperations({ action: 'command', scenarioId, requestId, expectedRevision: snapshot.state.revision, command })
      setSnapshot((current) => !current || current.state.revision <= result.state.revision ? result : current)
      return result.state
    } catch (error) {
      if (supabase) setRefreshCounter((value) => value + 1)
      throw error
    } finally {
      commandInFlight.current = false
      setWorking(null)
      setProgress([])
    }
  }

  return { scenarioId, selectScenario, snapshot: snapshot?.state.scenarioId === scenarioId && snapshot.actor.id === userId ? snapshot : null,
    userId, working, progress, loadError, refresh: () => setRefreshCounter((value) => value + 1), send, resetExercise,
  }
}
