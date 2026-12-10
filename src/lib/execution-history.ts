import type { AgentExecution } from '../../supabase/functions/_shared/relief/model.ts'

export interface ExecutionRun {
  id: string
  executions: AgentExecution[]
  startedAt: string
  completedAt: string
}

export function getExecutionRuns(executions: AgentExecution[]): ExecutionRun[] {
  const byRun = new Map<string, ExecutionRun>()
  for (const execution of executions) {
    let run = byRun.get(execution.runId)
    if (!run) {
      run = { id: execution.runId, startedAt: execution.startedAt, completedAt: execution.completedAt, executions: [] }
      byRun.set(run.id, run)
    }
    run.executions.push(execution)
    if (execution.startedAt < run.startedAt) run.startedAt = execution.startedAt
    if (execution.completedAt > run.completedAt) run.completedAt = execution.completedAt
  }
  return [...byRun.values()].sort((first, second) => second.completedAt.localeCompare(first.completedAt))
}

export function getMissionRuns(executions: AgentExecution[], missionId: string): ExecutionRun[] {
  return getExecutionRuns(executions).filter((run) => run.executions.some((execution) => {
    const proposals = execution.output.proposals
    return execution.agent === 'mission' && Array.isArray(proposals) && proposals.some((proposal) => (
      proposal && typeof proposal === 'object' && !Array.isArray(proposal) && proposal.id === missionId
    ))
  }))
}
