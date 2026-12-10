import { createClient } from '@supabase/supabase-js'
import type { OperationRequest, OperationResponse, ScenarioId } from '../../supabase/functions/_shared/relief/model.ts'

const url = import.meta.env.VITE_SUPABASE_URL?.trim()
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() || import.meta.env.VITE_SUPABASE_ANON_KEY?.trim()

export const supabase = url && key ? createClient(url, key) : null

export async function invokeOperations(request: OperationRequest): Promise<OperationResponse> {
  if (!supabase) throw new Error('Supabase has not been configured.')

  let result = await supabase.functions.invoke<OperationResponse>('operations', { body: request })
  if (request.action === 'command' && result.error?.name === 'FunctionsFetchError') {
    result = await supabase.functions.invoke<OperationResponse>('operations', { body: request })
  }
  const { data, error } = result
  if (error || !data) {
    const response = error && 'context' in error ? error.context : undefined
    if (response instanceof Response) {
      const body: { error?: unknown } = await response.json().catch(() => ({}))
      if (typeof body.error === 'string') throw new Error(body.error)
    }
    throw new Error(error?.message ?? 'The operations service returned an empty response.')
  }
  return data
}

export function subscribeToWorkspace(scenarioId: ScenarioId, refresh: () => void): () => void {
  if (!supabase) return () => {}
  const client = supabase
  const channel = client.channel(`relief-workspace:${scenarioId}`)
    .on('postgres_changes', {
      event: '*', schema: 'public', table: 'relief_workspaces', filter: `scenario_id=eq.${scenarioId}`,
    }, refresh)
    .subscribe((status) => { if (status === 'SUBSCRIBED') refresh() })
  return () => { void client.removeChannel(channel) }
}
