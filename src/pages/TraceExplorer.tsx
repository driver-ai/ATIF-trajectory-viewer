import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { useSearchParams } from 'react-router-dom'
import GateModal from '../components/GateModal'
import { Loading } from '../components/ui'
import { KpiStrip } from '../components/KpiStrip'
import { ActivityHistogram } from '../components/ActivityHistogram'
import { TraceExplorerTabs } from '../components/TraceExplorerTabs'
import { FilterRow } from '../components/FilterRow'
import { Pagination } from '../components/Pagination'
import { SyncBadge } from '../components/SyncBadge'
import { fmtCost, fmtDuration } from '../lib/format'
import { useDatasetStore } from '../lib/dataset'
import { sessionRuns } from '../lib/sessions'
import { ApiError, fetchAggregation } from '../lib/api'
import {
  activeTabState, type FilterState, type Tab, type ThreadRow, type TraceRow,
} from '../lib/traceExplorer'
import type { Aggregation, Run } from '../lib/types'

const PER_PAGE = 20
const EMPTY_FILTER: FilterState = { query: '', syncStatus: 'all', erroredOnly: false }
const TABS: Tab[] = ['threads', 'traces', 'spans']

/** The "Capture logs" list page (`research/01` §2) — Threads/Traces/Spans
 *  tabs, a KPI stat strip, a 30-day activity histogram, a filter row, and a
 *  pagination footer, composed over the pure `traceExplorer.ts` derivers.
 *  Supersedes the old flat `Sessions` list (Task 5, gap 5/16).
 *
 *  The Threads/Traces table BODIES (`ThreadsTable`/`TracesTable`/`SyncBar`)
 *  are Task 6 (PR 2, DEC-013) — this task renders lightweight placeholders in
 *  their place so the tab -> table switch, pagination, and KPI/histogram
 *  wiring can be verified end to end before Task 6 swaps them in. */
export default function TraceExplorer() {
  const { data, error, reload } = useDatasetStore()
  const [agg, setAgg] = useState<Aggregation | null>(null)
  const [aggError, setAggError] = useState<string | null>(null)

  const [params] = useSearchParams()
  const [tab, setTab] = useState<Tab>(() => {
    const t = params.get('tab')
    return (TABS as string[]).includes(t ?? '') ? (t as Tab) : 'threads'
  })
  // Thread deep-link (gap 16): `TrajectoryViewer`'s "Thread ↗" link points here
  // as `/capture?tab=threads&group=<key>` (repointed off the old, now-lossy
  // `/sessions?group=<key>` — plan 04's `/sessions -> /capture` redirect drops
  // the query string). Read once; not a live filter, just an initial focus.
  const focusGroup = params.get('group')

  const [filter, setFilter] = useState<FilterState>(EMPTY_FILTER)
  const [page, setPage] = useState(0)
  // Snapshot of the selected runs taken when the gate opens (null = closed).
  // Nothing sets this yet — Task 6's SyncBar wires the trigger (gap 8/DEC-013).
  const [gateRuns, setGateRuns] = useState<Run[] | null>(null)

  const loadAggregation = () => {
    fetchAggregation()
      .then((a) => { setAgg(a); setAggError(null) })
      .catch((e: unknown) => {
        setAggError(e instanceof ApiError ? e.message : 'backend unreachable — aggregate stats unavailable')
      })
  }

  // Fetch once per mount — switching tabs reads the cached `agg.tabs[tab]`,
  // never refetches (Contract B returns all three tabs in one payload, gap 7).
  useEffect(() => { loadAggregation() }, [])

  // Refreshes BOTH data sources so no aggregation-derived surface (KPI strip,
  // histogram, Threads sync badges) goes stale after an upload (gap 8).
  const refreshAll = () => {
    reload()
    loadAggregation()
  }

  // Reset to page 1 whenever the active tab or filter changes — a stale page
  // index from a different (larger) row set would otherwise point past the end.
  useEffect(() => { setPage(0) }, [tab, filter])

  const runs = useMemo(() => sessionRuns(data), [data])

  const state = agg ? activeTabState({ agg, runs, tab, filter, page, perPage: PER_PAGE }) : null

  const cardCount: Record<Tab, number> = {
    threads: agg?.tabs.threads.count ?? 0,
    traces: agg?.tabs.traces.count ?? 0,
    spans: agg?.tabs.spans.count ?? 0,
  }

  if (error) return <div className="p-8 text-rose-400">Failed to load dataset: {error}</div>
  if (!data) return <Loading />

  return (
    <div className="flex h-full flex-col overflow-y-auto">
      <div className="px-8 pt-6">
        <div className="text-xs text-zinc-600">ATIF / Capture logs</div>
        <h1 className="mt-1 text-xl font-semibold text-white">Capture logs</h1>
      </div>

      <TraceExplorerTabs tab={tab} onTab={setTab} cardCount={cardCount} />

      {aggError && (
        <div className="mx-8 mt-4 rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-200">
          Failed to load aggregate stats: {aggError}
        </div>
      )}

      {/* KPI strip / histogram only render once aggregation has actually
          loaded (gap 4) — never against a null/partial payload. */}
      {agg && state && (
        <>
          <KpiStrip cells={state.cells} />
          <ActivityHistogram bars={state.bars} max={state.max} />
        </>
      )}

      <FilterRow filter={filter} onChange={setFilter} />

      <div className="mx-8 mt-4 flex-1">
        {state == null ? (
          <Loading label="Loading aggregate stats…" />
        ) : state.rows.length === 0 ? (
          <div className="card p-7 text-center text-sm text-zinc-400">
            {tab === 'spans'
              ? 'Spans table coming soon (plan 07).'
              : `No captures yet — run `}
            {tab !== 'spans' && (
              <code className="rounded bg-ink-800 px-1.5 py-0.5 font-mono text-zinc-200">
                /drvr:capture-session
              </code>
            )}
          </div>
        ) : tab === 'threads' ? (
          <ThreadsPlaceholder rows={state.rows as ThreadRow[]} focusGroup={focusGroup} />
        ) : tab === 'traces' ? (
          <TracesPlaceholder rows={state.rows as TraceRow[]} />
        ) : (
          <div className="card p-7 text-center text-sm text-zinc-500">
            Spans table coming soon (plan 07).
          </div>
        )}
      </div>

      {state && <Pagination page={state.page} pageCount={state.pageCount} onPage={setPage} />}

      {gateRuns && gateRuns.length > 0 && (
        <GateModal
          runs={gateRuns}
          onClose={() => {
            setGateRuns(null)
            refreshAll()
          }}
        />
      )}
    </div>
  )
}

/** Placeholder Threads row list — Task 6 swaps this for the real
 *  `<ThreadsTable>` (columns, click-to-focus-Traces). Preserves the `?group=`
 *  scroll-into-view/highlight behavior from the retired `Sessions.tsx`. */
function ThreadsPlaceholder({ rows, focusGroup }: { rows: ThreadRow[]; focusGroup: string | null }) {
  const focusRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (focusGroup) focusRef.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [focusGroup, rows])

  return (
    <div className="card divide-y divide-ink-800">
      {rows.map((r) => {
        const isFocus = r.threadKey === focusGroup
        return (
          <div
            key={r.threadKey}
            ref={isFocus ? focusRef : undefined}
            className={clsx('flex items-center gap-3 px-4 py-2.5', isFocus && 'bg-accent/10')}
          >
            <span className="min-w-0 flex-1 truncate font-mono text-sm text-zinc-200">
              {r.codebase}@{r.branch}
            </span>
            <SyncBadge syncStatus={r.syncBadge} annotationsSynced={r.annotationsSynced} />
            <span className="w-14 shrink-0 text-right text-xs tabular-nums text-zinc-400">{r.sessionCount}</span>
            <span className="w-14 shrink-0 text-right text-xs tabular-nums text-zinc-400">{r.lastActive}</span>
            <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
              {fmtDuration(r.durationSec)}
            </span>
          </div>
        )
      })}
    </div>
  )
}

/** Placeholder Traces row list — Task 6 swaps this for the real
 *  `<TracesTable>` (tri-state select-all, whole-row click routing). */
function TracesPlaceholder({ rows }: { rows: TraceRow[] }) {
  return (
    <div className="card divide-y divide-ink-800">
      {rows.map((r) => (
        <div key={r.id} className="flex items-center gap-3 px-4 py-2.5">
          <span className="min-w-0 flex-1 truncate text-sm text-zinc-200">{r.firstMessage}</span>
          <SyncBadge syncStatus={r.syncBadge} annotationsSynced={r.annotationsSynced} />
          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
            {fmtDuration(r.durationSec)}
          </span>
          <span className="w-16 shrink-0 text-right text-xs tabular-nums text-zinc-400">
            {fmtCost(r.costUsd)}
          </span>
        </div>
      ))}
    </div>
  )
}
