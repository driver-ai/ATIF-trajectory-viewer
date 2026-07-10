import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import clsx from 'clsx'
import GateModal from '../components/GateModal'
import { PageHeader } from '../components/Layout'
import { Loading } from '../components/ui'
import { fmtCost, fmtDuration } from '../lib/format'
import { useDatasetStore } from '../lib/dataset'
import {
  SYNC_STYLES, groupByThread, pruneSelection, relAge, sessionRuns, toggleAll, toggleId,
  uploadBlockReason, type SyncStatus,
} from '../lib/sessions'
import type { Run } from '../lib/types'

type TriState = 'all' | 'some' | 'none'
function Tri({ state, onChange, disabled, title }: {
  state: TriState
  onChange: () => void
  disabled?: boolean
  title?: string
}) {
  const ref = useRef<HTMLInputElement>(null)
  useEffect(() => { if (ref.current) ref.current.indeterminate = state === 'some' }, [state])
  return (
    <input
      ref={ref}
      type="checkbox"
      checked={state === 'all'}
      onChange={onChange}
      onClick={(e) => e.stopPropagation()}
      disabled={disabled}
      title={title}
      className="h-3.5 w-3.5 shrink-0 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-40"
    />
  )
}

export default function Sessions() {
  const { data, error, reload } = useDatasetStore()
  const [sel, setSel] = useState<Set<string>>(new Set())
  // Snapshot of the selected runs taken when the gate opens (null = closed).
  const [gateRuns, setGateRuns] = useState<Run[] | null>(null)

  const runs = useMemo(() => sessionRuns(data), [data])
  const uploadableIds = useMemo(
    () => runs.filter((r) => r.uploadable).map((r) => r.id),
    [runs],
  )
  // Thread grouping is display-only — selection/gate stay over the flat `runs`.
  const groups = useMemo(() => groupByThread(runs), [runs])

  // Thread ↗ deep-links here as /sessions?group=<groupKey>; scroll that thread's
  // header into view (the flat set is untouched — this is navigation, not a filter).
  const [params] = useSearchParams()
  const focusGroup = params.get('group')
  const focusRef = useRef<HTMLDivElement>(null)

  // After every dataset (re)load, prune the selection to the fresh uploadable
  // set so stale ids can never reach the gate.
  useEffect(() => {
    setSel((prev) => {
      const next = pruneSelection(prev, uploadableIds)
      return next.size === prev.size ? prev : next
    })
  }, [uploadableIds])

  useEffect(() => {
    if (focusGroup) focusRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [focusGroup, groups])

  if (error) return <div className="p-8 text-rose-400">Failed to load dataset: {error}</div>
  if (!data) return <Loading />

  const selectedCount = uploadableIds.filter((id) => sel.has(id)).length
  const allState: TriState =
    selectedCount === 0 ? 'none' : selectedCount === uploadableIds.length ? 'all' : 'some'

  return (
    <div className="flex h-full flex-col">
      <PageHeader
        title="Sessions"
        subtitle={`${runs.length} captured ${runs.length === 1 ? 'session' : 'sessions'} · ${uploadableIds.length} uploadable`}
      />
      <div className="min-h-0 flex-1 overflow-y-auto p-8">
        {runs.length === 0 ? (
          <div className="card mx-auto max-w-xl p-7 text-center text-sm leading-relaxed text-zinc-300">
            No captures yet — run{' '}
            <code className="rounded bg-ink-800 px-1.5 py-0.5 font-mono text-zinc-200">/drvr:capture-session</code>
          </div>
        ) : (
          <div className="card overflow-hidden">
            <div className="flex items-center gap-3 border-b border-line bg-ink-800/50 px-4 py-2.5">
              <Tri
                state={allState}
                onChange={() => setSel((prev) => toggleAll(prev, uploadableIds))}
                disabled={uploadableIds.length === 0}
                title={uploadableIds.length === 0 ? 'No uploadable sessions' : 'Select all uploadable sessions'}
              />
              <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
                Select all uploadable
              </span>
              <span className="ml-auto text-xs text-zinc-600">newest first</span>
            </div>
            {/* Thread group headers over the flat run set. Grouping is display-
                only — selection, tri-state, prune, and the gate all still key on
                the flat `runs`/`uploadableIds`. */}
            {groups.map((g) => {
              const isFocus = g.groupKey === focusGroup
              return (
                <div key={g.groupKey ?? '__ungrouped'}>
                  <div
                    ref={isFocus ? focusRef : undefined}
                    className={clsx(
                      'flex items-center gap-2 border-b border-line px-4 py-1.5',
                      isFocus ? 'bg-accent/10' : 'bg-ink-900/40',
                    )}
                  >
                    <span className="truncate font-mono text-[11px] font-medium text-zinc-300">{g.label}</span>
                    <span className="text-[11px] text-zinc-600">
                      {g.runs.length} {g.runs.length === 1 ? 'session' : 'sessions'}
                    </span>
                  </div>
                  <div className="divide-y divide-ink-800">
                    {g.runs.map((r) => {
                      const reason = uploadBlockReason(r)
                      const status: SyncStatus = r.syncStatus ?? 'missing'
                      return (
                        <div key={r.id} className="flex items-center gap-3 px-4 py-2.5 hover:bg-ink-800/40">
                          <Tri
                            state={sel.has(r.id) ? 'all' : 'none'}
                            onChange={() => setSel((prev) => toggleId(prev, r.id))}
                            disabled={reason != null}
                            title={reason ?? 'Select for upload'}
                          />
                          <span className={clsx('chip w-[4.5rem] shrink-0 justify-center capitalize', SYNC_STYLES[status])}>
                            {status}
                          </span>
                          <Link to={`/sessions/${r.id}`} className="flex min-w-0 flex-1 items-center gap-3">
                            <span className="min-w-0 flex-1">
                              <span className="block truncate text-sm font-medium text-zinc-200">
                                {r.codebase ?? '—'}
                              </span>
                              <span className="block truncate font-mono text-[11px] text-zinc-500">
                                {r.branch ?? '—'}
                              </span>
                            </span>
                            {reason && (
                              <span className="shrink-0 text-[11px] text-zinc-600" title={reason}>{reason}</span>
                            )}
                            <span
                              className="w-12 shrink-0 text-right text-xs tabular-nums text-zinc-400"
                              title={r.lastSeen ?? undefined}
                            >
                              {relAge(r.lastSeen ?? null)}
                            </span>
                            <span
                              className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400"
                              title="duration"
                            >
                              {fmtDuration(r.durationSec)}
                            </span>
                            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
                              {fmtCost(r.costUsd)}
                            </span>
                            <span className="w-20 shrink-0 text-right text-xs tabular-nums text-zinc-500">
                              {r.stepCount} steps
                            </span>
                          </Link>
                        </div>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </div>
      {runs.length > 0 && (
        <div className="border-t border-line bg-ink-900/60 px-8 py-3">
          <div className="flex items-center justify-between gap-4">
            <span className="text-sm text-zinc-400">
              {uploadableIds.length === 0
                ? 'No sessions are currently uploadable.'
                : `${selectedCount} of ${uploadableIds.length} uploadable ${uploadableIds.length === 1 ? 'session' : 'sessions'} selected`}
            </span>
            <button
              type="button"
              className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
              disabled={selectedCount === 0}
              onClick={() => setGateRuns(runs.filter((r) => r.uploadable && sel.has(r.id)))}
            >
              Upload {selectedCount} {selectedCount === 1 ? 'session' : 'sessions'}
            </button>
          </div>
        </div>
      )}
      {gateRuns && gateRuns.length > 0 && (
        <GateModal
          runs={gateRuns}
          onClose={() => {
            // Refresh on every outcome — success, failure, or cancel — so the
            // sync chips never go stale; the prune effect then drops any ids
            // that are no longer uploadable.
            setGateRuns(null)
            reload()
          }}
        />
      )}
    </div>
  )
}
