import { useEffect, useRef } from 'react'
import clsx from 'clsx'
import { SyncBadge } from './SyncBadge'
import { fmtCost, fmtDuration, fmtTokens } from '../lib/format'
import type { ThreadRow } from '../lib/traceExplorer'

/** Threads table (`research/01` §2.5). A thread row is a *group* (no single
 *  run id) — click focuses/filters the Traces tab by that `threadKey`; it
 *  never navigates (DEC-019). Numeric cells right-aligned + tabular-nums.
 *
 *  `focusGroup` is additive beyond the plan's literal Task-6 prop table —
 *  preserves the `?group=` thread deep-link (Task 5, gap 16: the
 *  `TrajectoryViewer` "Thread ↗" link scrolls/highlights the matching row)
 *  now that this table replaces Task 5's placeholder rendering. */
export function ThreadsTable({
  rows,
  onFocusThread,
  focusGroup = null,
}: {
  rows: ThreadRow[]
  onFocusThread: (threadKey: string) => void
  focusGroup?: string | null
}) {
  const focusRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focusGroup) focusRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [focusGroup, rows])

  return (
    <div className="card overflow-hidden">
      <div className="divide-y divide-ink-800">
        {rows.map((r) => {
          const isFocus = r.threadKey === focusGroup
          return (
          <div
            key={r.threadKey}
            ref={isFocus ? focusRef : undefined}
            onClick={() => onFocusThread(r.threadKey)}
            className={clsx(
              'flex cursor-pointer items-center gap-3 border-l-2 border-transparent px-4 py-2.5 hover:border-accent hover:bg-ink-800/40',
              isFocus && 'bg-accent/10',
            )}
          >
            <span className="min-w-0 flex-1 truncate font-mono text-sm text-zinc-200">
              {r.codebase}@{r.branch}
            </span>
            <SyncBadge syncStatus={r.syncBadge} annotationsSynced={r.annotationsSynced} />
            <span className="w-14 shrink-0 text-right text-xs tabular-nums text-zinc-400">{r.sessionCount}</span>
            <span className="w-14 shrink-0 text-right text-xs tabular-nums text-zinc-400">{r.lastActive}</span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">{r.stepCount} steps</span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
              {fmtDuration(r.durationSec)}
            </span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
              {fmtTokens(r.tokensTotal)}
            </span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">{fmtCost(r.costUsd)}</span>
          </div>
          )
        })}
      </div>
    </div>
  )
}

export default ThreadsTable
