import clsx from 'clsx'
import { Loading } from './ui'
import { filterSpansClientSide, spanRow, spansFooterLabel } from '../lib/spansTab'
import type { FilterState } from '../lib/traceExplorer'
import type { Span, SpansPage } from '../lib/types'

const LIMIT_OPTIONS = [25, 50, 100, 200]

/** Spans table (plan 07, Task 6) — the state machine over `/api/spans`'s
 *  server-window pagination. `page`/`loading`/`error` are fetch-orchestration
 *  state owned by `TraceExplorer.tsx` (offset/limit live there too, alongside
 *  `agg`'s own fetch-once-per-mount state); this component is a thin renderer
 *  over that state plus the pure `spansTab.ts` derivers — `spanRow`,
 *  `filterSpansClientSide`, `spansFooterLabel` — no re-derivation here.
 *
 *  `type`/`query` (the shared `FilterState`) only narrow the CURRENT PAGE
 *  client-side (Contract C, DEC-010) — offset/limit changes are the only
 *  thing that refetches; see `onLimitChange`'s caller in `TraceExplorer.tsx`.
 *
 *  Egress note: this component adds no egress path of its own — it never
 *  calls `fetchSpans` itself (the parent owns the fetch effect; this
 *  component only reads the already-fetched `page` prop), and it stays
 *  outside every referencing-set pinned by `egress-governance.test.ts`. */
export function SpansTable({
  page,
  loading,
  error,
  filter,
  limit,
  onLimitChange,
  onRowClick,
}: {
  page: SpansPage | null
  loading: boolean
  error: string | null
  filter: FilterState
  limit: number
  onLimitChange: (limit: number) => void
  onRowClick: (span: Span) => void
}) {
  // Error state — mirrors SessionDetail.tsx's `if (error) return <div
  // className="p-8 text-rose-400">...</div>` guard, adapted to this
  // component's own (not the dataset-level) error state. Covers both
  // `ApiError` (non-200) and a raw `TypeError` (dead backend) — both are
  // folded into the same string message by the parent's catch handler.
  if (error) return <div className="p-8 text-rose-400">Failed to load spans: {error}</div>
  // Idle (pre-first-fetch) and in-flight both render the same loading
  // indicator — there is no user-visible difference between them.
  if (loading || page == null) return <Loading label="Loading spans…" />

  const filterActive = (filter.type != null && filter.type !== 'all') || filter.query.trim() !== ''
  const filtered = filterSpansClientSide(page.spans, filter)
  const footer = spansFooterLabel(page, filterActive, filtered.length)

  return (
    <div className="card overflow-hidden">
      <div className="flex items-center gap-3 border-b border-line bg-ink-800/50 px-4 py-2 text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
        <span className="w-20 shrink-0">Start time</span>
        <span className="min-w-0 flex-1">Input</span>
        <span className="min-w-0 flex-1">Output</span>
        <span className="w-14 shrink-0 text-right">Errors</span>
        <span className="w-28 shrink-0">Name</span>
        <span className="w-24 shrink-0">Type</span>
        <span className="w-16 shrink-0 text-right">Duration</span>
        <span className="w-16 shrink-0 text-right">Cost</span>
        <span className="w-20 shrink-0">Tags</span>
      </div>

      {/* Offset-past-end (a fetch that returns `spans: []`) is an honest
          EMPTY ok-state, not an error — no notice needed beyond the footer. */}
      {page.spans.length === 0 ? (
        <div className="p-7 text-center text-sm text-zinc-400">No spans on this page.</div>
      ) : filtered.length === 0 ? (
        <div className="p-7 text-center text-sm text-zinc-400">
          No matches on this page — {page.spans.length} spans here; try another page or clear the
          filter.
        </div>
      ) : (
        <div className="divide-y divide-ink-800">
          {filtered.map((span) => {
            const row = spanRow(span)
            return (
              <div
                key={`${row.sessionId}:${row.spanIndex}`}
                onClick={() => onRowClick(span)}
                className="flex cursor-pointer items-center gap-3 px-4 py-2.5 hover:bg-ink-800/40"
              >
                <span className="w-20 shrink-0 text-xs tabular-nums text-zinc-500">{row.startTime}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-300">{row.input}</span>
                <span className="min-w-0 flex-1 truncate text-sm text-zinc-400">{row.output}</span>
                <span className="w-14 shrink-0 text-right">
                  {row.hasError && (
                    <span className="chip bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30">
                      Error
                    </span>
                  )}
                </span>
                <span className="w-28 shrink-0 truncate text-sm text-zinc-200">{row.name}</span>
                <span className="flex w-24 shrink-0 items-center gap-1.5 text-xs text-zinc-300">
                  <span className={clsx('h-2 w-2 shrink-0 rounded-full', row.typeSwatch)} />
                  {row.typeLabel}
                </span>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
                  {row.duration}
                </span>
                <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
                  {row.cost}
                </span>
                <span className="w-20 shrink-0">
                  {row.tagChip && <span className={clsx('chip', row.tagChip.cls)}>{row.tagChip.label}</span>}
                </span>
              </div>
            )
          })}
        </div>
      )}

      <div className="flex items-center justify-between border-t border-line bg-ink-900/60 px-4 py-2 text-xs text-zinc-400">
        <span title="Total is computed from the enriched index — it may lag the raw capture count.">
          {footer}
        </span>
        <label className="flex items-center gap-2">
          Rows per page
          <select
            value={limit}
            onChange={(e) => onLimitChange(Number(e.target.value))}
            className="rounded-lg border border-line bg-ink-900 px-2 py-1 text-xs text-zinc-300"
          >
            {LIMIT_OPTIONS.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  )
}

export default SpansTable
