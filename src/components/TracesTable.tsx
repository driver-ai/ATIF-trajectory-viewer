import clsx from 'clsx'
import { Tri, type TriState } from './ui'
import { SyncBadge } from './SyncBadge'
import { fmtCost, fmtDuration } from '../lib/format'
import type { TraceRow } from '../lib/traceExplorer'

/** Traces table (`research/01` §2.5) — tri-state select-all header (`Tri`,
 *  re-homed in `ui.tsx`), whole-row click routing (DEC-019, wired by the
 *  parent via `onRowClick`). Reuses `Tri` rather than a divergent local
 *  copy. Numeric cells right-aligned + tabular-nums.
 *
 *  Egress note: this component never calls the sync-upload API directly —
 *  selection state only bubbles up via `onToggle`/`onToggleAll`; the parent
 *  (`TraceExplorer`) is the sole place that opens `<GateModal>` (governance:
 *  see `egress-governance.test.ts`'s referencing-set pin). */
export function TracesTable({
  rows,
  sel,
  allState,
  onToggle,
  onToggleAll,
  onRowClick,
}: {
  rows: TraceRow[]
  sel: Set<string>
  allState: TriState
  onToggle: (id: string) => void
  onToggleAll: () => void
  onRowClick: (row: TraceRow) => void
}) {
  const anyUploadable = rows.some((r) => r.uploadable)
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line bg-ink-800/50 px-4 py-2.5">
        <Tri
          state={allState}
          onChange={onToggleAll}
          disabled={!anyUploadable}
          title={anyUploadable ? 'Select all uploadable' : 'No uploadable sessions on this page'}
        />
        <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500">
          Select all uploadable
        </span>
      </div>
      <div className="divide-y divide-ink-800">
        {rows.map((r) => (
          <div
            key={r.id}
            onClick={() => onRowClick(r)}
            className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-ink-800/40"
          >
            <Tri
              state={sel.has(r.id) ? 'all' : 'none'}
              onChange={() => onToggle(r.id)}
              disabled={!r.uploadable}
              title={r.uploadable ? 'Select for upload' : 'Not uploadable'}
            />
            <SyncBadge syncStatus={r.syncBadge} annotationsSynced={r.annotationsSynced} />
            <span className="min-w-0 flex-1 truncate border-l-2 border-accent/40 pl-2 text-sm text-zinc-200">
              {r.firstMessage}
            </span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-500">{r.stepCount} steps</span>
            <span
              className={clsx(
                'w-12 shrink-0 text-right text-xs tabular-nums',
                (r.errorCount ?? 0) > 0 ? 'text-rose-400' : 'text-zinc-500',
              )}
            >
              {r.errorCount ?? '—'}
            </span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
              {fmtDuration(r.durationSec)}
            </span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">{fmtCost(r.costUsd)}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export default TracesTable
