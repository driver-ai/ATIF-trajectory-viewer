/** Pure derivers for the Trace Explorer list page (plan 06, `research/01`
 *  §2.2/§2.5). All functions here are pure — no I/O, no component/DOM
 *  dependencies — consumed by the page shell (Task 5) and tables (Task 6).
 *
 *  Multi-select selection helpers (`toggleId`/`toggleAll`/`pruneSelection`/
 *  `gateSummary`/`canConfirm`/`relAge`) are reused wholesale from
 *  `src/lib/sessions.ts` — not reimplemented here. `traceRows` also reuses
 *  `sessionRuns` (filter-to-capture-sessions + newest-first sort) rather than
 *  duplicating that logic.
 */

import { relAge, sessionRuns } from './sessions'
import { syncBadgeState, type SyncStatus } from './theme'
import type { Aggregation, Dataset, HistogramBucket, Run, SpanType } from './types'

export type Tab = 'threads' | 'traces' | 'spans'

export interface FilterState {
  query: string
  syncStatus: SyncStatus | 'all'
  erroredOnly: boolean
  /** Spans-tab-only span-type filter (plan 07, Task 6). Unset (or `'all'`) on
   *  Threads/Traces — `FilterRow` only renders the control that sets this
   *  when its `activeTab` prop is `'spans'`. Read by `filterSpansClientSide`
   *  (`spansTab.ts`) via `Pick<FilterState, 'type' | 'query'>`, which is now
   *  structurally identical to that file's local `SpansFilter` alias. */
  type?: SpanType | 'all'
}

export interface KpiCell {
  label: string
  value: string
  delta: string | null
  tone: 'good' | 'bad' | 'neutral'
  hidden: boolean
}

// Minimum visible bar height (%) — keeps a zero-count day visible as a sliver
// and doubles as the degenerate `max <= 0` guard (never `count/max` -> NaN).
const FLOOR_PCT = 2
const WINDOW_DAYS = 30

export interface HistBar {
  pct: number // always >= FLOOR_PCT; never NaN
  label: string
  xTick: string | null
}

export interface ThreadRow {
  threadKey: string
  codebase: string
  branch: string
  sessionCount: number
  stepCount: number
  durationSec: number | null
  tokensTotal: number | null
  costUsd: number | null
  lastActive: string
  syncBadge: SyncStatus
  /** Additive beyond the plan's minimal Task-4 snippet — needed so Task 6 can
   *  render the true Contract-E 3-state `<SyncBadge>` (local/synced/
   *  annotations), which `syncBadge: SyncStatus` alone can't carry. */
  annotationsSynced: boolean
}

export interface TraceRow {
  id: string
  taskId: string | null
  sessionId: string | null
  firstMessage: string
  codebase: string
  branch: string
  errorCount: number | null
  durationSec: number | null
  costUsd: number | null
  stepCount: number
  syncBadge: SyncStatus
  uploadable: boolean
  /** Additive — see `ThreadRow.annotationsSynced`. */
  annotationsSynced: boolean
}

export interface ActiveTabState {
  cells: KpiCell[]
  bars: HistBar[]
  max: number
  rows: (ThreadRow | TraceRow)[]
  filteredUploadableIds: string[]
  pageCount: number
  page: number
}

/** `YYYY-MM-DD` in UTC — the histogram's bucket-key format (Contract B). */
function utcDateKey(d: Date): string {
  return d.toISOString().slice(0, 10)
}

/** 3 cards on Threads (Threads has no meaningful error rate — hidden), 4 on
 *  Traces/Spans. Card order: count, error rate, avg duration, total cost.
 *  Value formatting: `null` -> "—"; a real `errorRate === 0` -> "0%" (not
 *  hidden — presence, not truthiness, gates the dash). Delta polarity:
 *  `countDeltaWeek` rising is good (more captures); `errorRateDeltaPp` rising
 *  is bad (more errors); `0` -> neutral, no arrow; negative flips both arrow
 *  and tone for its own metric. */
export function kpiCells(agg: Aggregation, tab: Tab): KpiCell[] {
  const stats = agg.tabs[tab]
  const hasErrorRate = tab !== 'threads'

  const countDelta = polarity(stats.countDeltaWeek, 'countUp')
  const errorDelta = polarity(stats.errorRateDeltaPp ?? 0, 'errorUp', stats.errorRateDeltaPp == null)

  return [
    {
      label: tab === 'threads' ? 'Threads' : tab === 'traces' ? 'Traces' : 'Spans',
      value: String(stats.count),
      delta: countDelta.delta,
      tone: countDelta.tone,
      hidden: false,
    },
    {
      label: 'Error rate',
      value: stats.errorRate == null ? '—' : `${Math.round(stats.errorRate * 100)}%`,
      delta: errorDelta.delta,
      tone: errorDelta.tone,
      hidden: !hasErrorRate,
    },
    {
      label: 'Avg duration',
      value: stats.avgDurationSec == null ? '—' : fmtDurationSec(stats.avgDurationSec),
      delta: null,
      tone: 'neutral',
      hidden: false,
    },
    {
      label: 'Total cost',
      value: stats.totalCostUsd == null ? '—' : `$${stats.totalCostUsd.toFixed(2)}`,
      delta: null,
      tone: 'neutral',
      hidden: false,
    },
  ]
}

function fmtDurationSec(sec: number): string {
  if (sec < 60) return `${Math.round(sec)}s`
  const m = Math.floor(sec / 60)
  return `${m}m`
}

/** Shared delta-polarity rule for `countDeltaWeek` (rising = good) and
 *  `errorRateDeltaPp` (rising = bad) — same shape, opposite `sense`. */
function polarity(
  delta: number,
  sense: 'countUp' | 'errorUp',
  absent = false,
): { delta: string | null; tone: 'good' | 'bad' | 'neutral' } {
  if (absent || delta === 0) return { delta: null, tone: 'neutral' }
  const rising = delta > 0
  const arrow = rising ? '↑' : '↓'
  const magnitude = Math.abs(delta)
  const label = sense === 'errorUp' ? `${arrow}${magnitude}pp` : `${arrow}${magnitude}`
  const goodWhenRising = sense === 'countUp'
  const tone: 'good' | 'bad' = rising === goodWhenRising ? 'good' : 'bad'
  return { delta: label, tone }
}

/** Always 30 daily bars ending at `agg.generatedAt`'s UTC date, zero-filled
 *  for any date missing from a sparse/empty `buckets` payload. `max <= 0`
 *  (or an all-zero window) floors every bar at `FLOOR_PCT` — never
 *  `count / max` -> NaN. x-labels use INDEX parity (`i % 2 === 0`), not
 *  calendar day-of-month parity, so spacing stays even across a month
 *  boundary. */
export function histogramBars(agg: Aggregation, tab: Tab): HistBar[] {
  const stats = agg.tabs[tab]
  const anchor = new Date(agg.generatedAt)
  const byDate = new Map<string, number>()
  for (const b of stats.histogram.buckets as HistogramBucket[]) byDate.set(b.date, b.count)

  const max = stats.histogram.max
  const dates: string[] = []
  for (let i = WINDOW_DAYS - 1; i >= 0; i--) {
    const d = new Date(anchor)
    d.setUTCDate(d.getUTCDate() - i)
    dates.push(utcDateKey(d))
  }

  return dates.map((date, i) => {
    const count = byDate.get(date) ?? 0
    const pct = max > 0 ? Math.max((count / max) * 100, FLOOR_PCT) : FLOOR_PCT
    return {
      pct,
      label: date,
      xTick: i % 2 === 0 ? shortDate(date) : null,
    }
  })
}

/** `YYYY-MM-DD` -> `M/D` (no leading zeros), used for the sparse x-axis. */
function shortDate(isoDate: string): string {
  const [, m, d] = isoDate.split('-')
  return `${Number(m)}/${Number(d)}`
}

/** Maps `agg.threadRollups` -> the Threads table's row model. */
export function threadRows(agg: Aggregation): ThreadRow[] {
  return agg.threadRollups.map((t) => ({
    threadKey: t.threadKey,
    codebase: t.codebase ?? '—',
    branch: t.branch ?? '—',
    sessionCount: t.sessionCount,
    stepCount: t.stepCount,
    durationSec: t.durationSec,
    tokensTotal: t.tokensTotal,
    costUsd: t.costUsd,
    lastActive: relAge(t.lastActiveAt),
    syncBadge: t.syncStatus,
    annotationsSynced: t.annotationsSynced,
  }))
}

/** Maps dataset runs -> the Traces table's row model, newest-first. Reuses
 *  `sessionRuns` (filter to capture-session runs + sort) rather than
 *  duplicating that logic. Contract-A fields (`firstMessage`/`errorCount`/
 *  `tokensTotal`/`annotationsSynced`) degrade render-when-present: absent on
 *  a pre-plan-01 payload never throws. */
export function traceRows(runs: Run[]): TraceRow[] {
  return sessionRuns({ runs } as Dataset).map((r) => ({
    id: r.id,
    taskId: r.taskId ?? null,
    sessionId: r.sessionId ?? null,
    firstMessage: r.firstMessage ?? '—',
    codebase: r.codebase ?? '—',
    branch: r.branch ?? '—',
    errorCount: r.errorCount ?? null,
    durationSec: r.durationSec,
    costUsd: r.costUsd ?? null,
    stepCount: r.stepCount,
    syncBadge: r.syncStatus ?? 'missing',
    uploadable: r.uploadable ?? false,
    annotationsSynced: r.annotationsSynced ?? false,
  }))
}

/** Pure filter over the enumerated fields: `query` (case-insensitive
 *  substring over `codebase`/`branch`/`firstMessage`, whichever the row type
 *  carries), `syncStatus` (exact match against the row's raw `syncBadge`, or
 *  `'all'`), `erroredOnly` (`errorCount > 0`; a no-op for row types that carry
 *  no `errorCount` field at all, e.g. `ThreadRow`). */
export function filterRows<T extends { codebase: string; branch: string; syncBadge: SyncStatus }>(
  rows: T[],
  filter: FilterState,
): T[] {
  const q = filter.query.trim().toLowerCase()
  return rows.filter((row) => {
    const r = row as unknown as Record<string, unknown>
    if (q) {
      const haystacks = [row.codebase, row.branch, r.firstMessage].filter(
        (v): v is string => typeof v === 'string',
      )
      if (!haystacks.some((v) => v.toLowerCase().includes(q))) return false
    }
    if (filter.syncStatus !== 'all' && row.syncBadge !== filter.syncStatus) return false
    if (filter.erroredOnly && 'errorCount' in r) {
      const ec = r.errorCount as number | null
      if (!(ec != null && ec > 0)) return false
    }
    return true
  })
}

/** Client-side pagination — slices `rows` into `perPage`-sized pages and
 *  clamps `page` into `[0, pageCount - 1]` (the post-reload case: an upload
 *  or filter change can shrink the list out from under a stale page index).
 *  `pageCount` is never 0 — an empty list still reports a single (empty)
 *  page. */
export function paginate<T>(
  rows: T[],
  page: number,
  perPage: number,
): { pageRows: T[]; pageCount: number; page: number } {
  const pageCount = Math.max(1, Math.ceil(rows.length / perPage))
  const clamped = Math.min(Math.max(page, 0), pageCount - 1)
  const start = clamped * perPage
  return { pageRows: rows.slice(start, start + perPage), pageCount, page: clamped }
}

/** Composes the active tab's full view model: KPI cells, histogram bars, the
 *  filtered+paginated row set, and the filtered (not global) uploadable id
 *  set so the header tri-state and the visible rows always agree. Order of
 *  operations matters: filter, THEN paginate. */
export function activeTabState(input: {
  agg: Aggregation
  runs: Run[]
  tab: Tab
  filter: FilterState
  page: number
  perPage: number
}): ActiveTabState {
  const { agg, runs, tab, filter, page, perPage } = input
  const cells = kpiCells(agg, tab)
  const bars = histogramBars(agg, tab)
  const max = agg.tabs[tab].histogram.max

  const allRows: (ThreadRow | TraceRow)[] =
    tab === 'threads' ? threadRows(agg) : tab === 'traces' ? traceRows(runs) : []
  const filtered = filterRows(allRows, filter)
  const { pageRows, pageCount, page: clampedPage } = paginate(filtered, page, perPage)

  const filteredUploadableIds =
    tab === 'traces'
      ? (filtered as TraceRow[]).filter((r) => r.uploadable).map((r) => r.id)
      : []

  return { cells, bars, max, rows: pageRows, filteredUploadableIds, pageCount, page: clampedPage }
}

// Re-export so consumers can resolve a row's 3-state badge without importing
// `theme.ts` separately (`syncBadgeState(row.syncBadge, row.annotationsSynced)`).
export { syncBadgeState }
