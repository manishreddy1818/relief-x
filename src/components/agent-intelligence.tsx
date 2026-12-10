import { useState } from 'react'
import { ArrowUpRight, Braces, ChevronDown, Clock3, Network } from 'lucide-react'
import { agentIds, type AgentExecution, type AgentId, type OperationState } from '../../supabase/functions/_shared/relief/model.ts'
import { getExecutionRuns } from '../lib/execution-history'
import { agentDisplay } from '../lib/presentation'
import { shortDate } from '../lib/utils'
import type { Detail } from './dashboard'
import { Button } from './ui/button'
import './agent-intelligence.css'

const statusLabels = { completed: 'Completed', retrying: 'Retried', failed: 'Failed', skipped: 'Skipped', unrecorded: 'Unrecorded' }
type AgentStatusKind = keyof typeof statusLabels

function recordedStatus(record?: AgentExecution): AgentStatusKind {
  const status: string | undefined = record?.status
  // Older and newer snapshots can be read without updating the operational model.
  return status && Object.hasOwn(statusLabels, status) ? status as AgentStatusKind : 'unrecorded'
}

function AgentStatus({ status }: { status: AgentStatusKind }) {
  return <span className={`agent-status agent-status--${status}`}><i aria-hidden="true" />{statusLabels[status]}</span>
}

function duration(milliseconds: number) {
  if (milliseconds < 1) return '< 1 ms'
  return milliseconds < 1000 ? `${Math.round(milliseconds)} ms` : `${(milliseconds / 1000).toFixed(1)} s`
}

function hasDuration(milliseconds?: number): milliseconds is number {
  return typeof milliseconds === 'number' && Number.isFinite(milliseconds) && milliseconds >= 0
}

function recordSource(record: AgentExecution) {
  if (record.runId === 'initial-exercise') return 'Seeded exercise log'
  if (recordedStatus(record) === 'skipped') return 'Recorded skip'
  return record.reasoningSource === 'model' ? 'Model-assisted summary' : 'Deterministic execution'
}

function RecordTime({ at }: { at: string }) {
  const date = Date.parse(at)
  return Number.isFinite(date) ? <time dateTime={at} title={at}>{shortDate.format(date)} IST</time> : <span>Time unavailable</span>
}

function StructuredOutput({ output }: { output: AgentExecution['output'] }) {
  return <pre tabIndex={0} aria-label="Structured agent output">{JSON.stringify(output, null, 2)}</pre>
}

function ExecutionEvidence({ record, inline }: { record: AgentExecution; inline?: boolean }) {
  const status = recordedStatus(record)
  const warnings = record.warnings?.length ? record.warnings : status === 'failed' || status === 'retrying' ? [record.summary] : []
  const Heading = inline ? 'h4' : 'h3'
  return <>
    <section className="agent-record-section"><Heading>Input summary</Heading><p>{record.inputSummary ?? 'Input summary unavailable for this record.'}</p></section>
    {!!record.recommendations?.length && <section className="agent-record-section">
      <Heading>Recommendations</Heading><ul>{record.recommendations.map((item, index) => <li key={`${item}/${index}`}>{item}</li>)}</ul>
    </section>}
    {warnings.length > 0 && <section className="agent-record-section agent-record-warning">
      <Heading>Errors and warnings</Heading><ul>{warnings.map((item, index) => <li key={`${item}/${index}`}>{item}</li>)}</ul>
    </section>}
  </>
}

export function AgentRecordList({ records }: { records: AgentExecution[] }) {
  if (records.length === 0) return <p className="empty-state">No agent executions are recorded here.</p>
  return <ol className="execution-list">{records.map((record) => {
    const { icon: Icon, name } = agentDisplay[record.agent]
    return <li key={record.id}>
      <details>
        <summary>
          <span className="agent-record-icon"><Icon size={17} aria-hidden="true" /></span>
          <span><strong>{name}</strong><small>{record.summary}</small></span>
          <AgentStatus status={recordedStatus(record)} /><ChevronDown size={14} className="execution-chevron" aria-hidden="true" />
        </summary>
        <dl className="agent-record-meta">
          <div><dt>Execution started</dt><dd><RecordTime at={record.startedAt} /></dd></div>
          <div><dt>Duration</dt><dd>{hasDuration(record.durationMs) ? duration(record.durationMs) : 'Unavailable'}</dd></div>
          <div><dt>Attempt</dt><dd>{record.attempt}</dd></div>
          <div><dt>Record source</dt><dd>{recordSource(record)}</dd></div>
        </dl>
        <section className="agent-record-section"><h3>{recordedStatus(record) === 'skipped' ? 'Recorded outcome' : 'Task performed'}</h3><p>{record.summary}</p></section>
        <ExecutionEvidence record={record} />
        <h3 className="agent-structured-title"><Braces size={14} aria-hidden="true" />Structured output</h3>
        <StructuredOutput output={record.output} />
      </details>
    </li>
  })}</ol>
}

function StageEvidence({ latest, attempts }: { latest: AgentExecution; attempts: AgentExecution[] }) {
  return <details className="stage-evidence">
    <summary><ChevronDown size={14} className="execution-chevron" aria-hidden="true" />Execution evidence
      <small>{attempts.length} recorded {attempts.length === 1 ? 'attempt' : 'attempts'}</small>
    </summary>
    <div className="stage-evidence-content">
      <ExecutionEvidence record={latest} inline />
      <details className="stage-structured-output">
        <summary><ChevronDown size={14} className="execution-chevron" aria-hidden="true" /><Braces size={14} aria-hidden="true" />Structured output</summary>
        <StructuredOutput output={latest.output} />
      </details>
      <div className="stage-attempts">
        <h4>Attempt history</h4>
        <ol aria-label="Recorded attempts">{attempts.map((attempt) => <li key={attempt.id}>
          <div className="stage-attempt-meta">
            <span>Attempt {attempt.attempt}</span><AgentStatus status={recordedStatus(attempt)} />
            <RecordTime at={attempt.startedAt} />
            {hasDuration(attempt.durationMs) && <span>{duration(attempt.durationMs)}</span>}
          </div>
          <p>{attempt.summary}</p>
          <small>{recordSource(attempt)}</small>
        </li>)}</ol>
      </div>
    </div>
  </details>
}

function timelineStages(executions: AgentExecution[]) {
  return agentIds.map((agent) => {
    const attempts = executions.filter((item) => item.agent === agent)
      .toSorted((a, b) => a.attempt - b.attempt || a.completedAt.localeCompare(b.completedAt))
    const latest = attempts.at(-1)
    return { agent, attempts, latest, status: recordedStatus(latest) }
  })
}

function TimelineStage({ stage, openRecord }: { stage: ReturnType<typeof timelineStages>[number]; openRecord: (agent: AgentId) => void }) {
  const { agent, attempts, latest, status } = stage
  const { icon: Icon, name } = agentDisplay[agent]
  const retried = status !== 'retrying' && attempts.some((attempt) => recordedStatus(attempt) === 'retrying' || attempt.attempt > 1)

  return <li>
    <span className="timeline-node" aria-hidden="true"><Icon size={16} /></span>
    <div className="intelligence-stage">
      <div className="stage-head">
        <div className="stage-labels"><h3>{name}</h3><AgentStatus status={status} />{retried && <AgentStatus status="retrying" />}</div>
        {latest && <Button variant="ghost" size="sm" className="stage-details" onClick={() => openRecord(agent)}>
          View stage record <ArrowUpRight size={13} aria-hidden="true" />
        </Button>}
      </div>
      <p className="stage-outcome">{latest?.summary ?? 'No execution recorded for this stage.'}</p>
      {latest && <>
        <div className="stage-metadata">
          <span>Recorded <RecordTime at={latest.completedAt} /></span>
          <span>{recordSource(latest)}</span>
          {hasDuration(latest.durationMs) && <span>{duration(latest.durationMs)}</span>}
        </div>
        <StageEvidence latest={latest} attempts={attempts} />
      </>}
    </div>
  </li>
}

export function AgentIntelligence({ state, open }: { state: OperationState; open: (detail: Detail) => void }) {
  const [selectedRunId, setSelectedRunId] = useState('')
  const runs = getExecutionRuns(state.executions)
  const run = runs.find((item) => item.id === selectedRunId) ?? runs[0]
  const stages = run ? timelineStages(run.executions) : []
  const completedAgents = stages.filter(({ status }) => status === 'completed').length
  const measured = run?.executions.every((item) => hasDuration(item.durationMs))
  const elapsed = run && measured ? Date.parse(run.completedAt) - Date.parse(run.startedAt) : undefined

  return <section className="panel intelligence-panel" aria-labelledby="orchestration-timeline">
    <header className="panel-header">
      <div className="panel-heading"><span className="panel-heading-icon"><Network size={17} aria-hidden="true" /></span>
        <div><h2 id="orchestration-timeline">Orchestration timeline</h2><p>Recorded inputs and outcomes from the selected run</p></div>
      </div>
      {run && <label className="select-filter intelligence-filter"><span className="sr-only">Execution run</span>
        <select value={run.id === runs[0]?.id ? '' : run.id} onChange={(event) => setSelectedRunId(event.target.value)}>
          <option value="">Latest run</option>
          {runs.slice(1).map((item) => <option key={item.id} value={item.id}>{item.id === 'initial-exercise' ? 'Seeded exercise log' : shortDate.format(new Date(item.startedAt))}</option>)}
        </select>
      </label>}
    </header>
    {run ? <>
      <div className="intelligence-run-meta">
        <span><Clock3 size={14} aria-hidden="true" /><RecordTime at={run.startedAt} /></span>
        <span>{completedAgents}/{agentIds.length} stages completed</span>
        {hasDuration(elapsed) && <span>{duration(elapsed)} recorded elapsed time</span>}
        {run.id === 'initial-exercise' && <span>Seeded exercise log</span>}
      </div>
      <ol className="intelligence-timeline" aria-label="Agent stages">{stages.map((stage) =>
        <TimelineStage key={stage.agent} stage={stage} openRecord={(agent) => open({ kind: 'agents', agent, runId: run.id })} />
      )}</ol>
    </> : <p className="empty-state">Run the agents to populate the execution timeline.</p>}
  </section>
}
