import { Link, useParams } from 'react-router-dom'
import clsx from 'clsx'
import { PageHeader } from '../components/Layout'
import { Loading, Pill } from '../components/ui'
import ScanPanel from '../components/ScanPanel'
import SessionTranscript from '../components/SessionTranscript'
import { useDatasetStore, useRunSteps } from '../lib/dataset'
import { SYNC_STYLES, type SyncStatus } from '../lib/sessions'

function fmtCost(usd: number | null | undefined): string {
  return usd == null ? '—' : `$${usd.toFixed(2)}`
}

export default function SessionDetail() {
  const { id } = useParams()
  const { data, error } = useDatasetStore()
  // Session runs have run.id === run.sessionId (== the runs/<id>.json filename).
  const run = data?.runs.find((r) => r.id === id && r.sessionId != null)
  const { steps, truncated, loading, error: stepsError } = useRunSteps(run)

  if (error) return <div className="p-8 text-rose-400">Failed to load dataset: {error}</div>
  if (!data) return <Loading />
  if (!run) {
    return (
      <div className="flex h-full flex-col">
        <PageHeader title="Session not found" subtitle={id} />
        <div className="p-8">
          <div className="card mx-auto max-w-xl p-7 text-center text-sm leading-relaxed text-zinc-300">
            <p>No captured session matches this id — it may have been removed from the local store.</p>
            <Link to="/sessions" className="btn-ghost mt-4 inline-flex">← All sessions</Link>
          </div>
        </div>
      </div>
    )
  }

  const status: SyncStatus = run.syncStatus ?? 'missing'
  // Covers the fetch itself plus the first pre-effect render of a lazy run
  // (same guard TrajectoryViewer uses before its trajectory arrives).
  const pending = !stepsError && (loading || (run.stepCount > 0 && steps.length === 0))

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title={run.codebase ?? run.id}
        subtitle={`${run.branch ?? 'not branch-grouped'} · ${run.stepCount} steps`}
        actions={
          <>
            <span className={clsx('chip capitalize', SYNC_STYLES[status])}>{status}</span>
            <Pill>{fmtCost(run.costUsd)}</Pill>
            <Link to={`/tasks/${run.taskId}/runs/${run.id}`} className="btn-ghost">Open in full viewer</Link>
          </>
        }
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-8">
        <div className="mx-auto flex max-w-5xl flex-col gap-8 lg:flex-row">
          <div className="min-w-0 flex-1">
            {stepsError ? (
              <div className="text-rose-400">Failed to load transcript: {stepsError}</div>
            ) : pending ? (
              <div className="py-16">
                <Loading label="Loading transcript…" />
              </div>
            ) : (
              <SessionTranscript steps={steps} truncated={truncated} />
            )}
          </div>
          {/* Right rail on wide screens; stacks below the transcript on narrow. */}
          <aside className="w-full shrink-0 lg:w-72 lg:self-start">
            <ScanPanel sessionId={run.id} />
          </aside>
        </div>
      </div>
    </div>
  )
}
