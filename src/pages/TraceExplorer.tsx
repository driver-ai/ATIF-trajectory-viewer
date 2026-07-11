import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import GateModal from '../components/GateModal'
import { Loading, type TriState } from '../components/ui'
import { KpiStrip } from '../components/KpiStrip'
import { ActivityHistogram } from '../components/ActivityHistogram'
import { TraceExplorerTabs } from '../components/TraceExplorerTabs'
import { FilterRow } from '../components/FilterRow'
import { Pagination } from '../components/Pagination'
import { ThreadsTable } from '../components/ThreadsTable'
import { TracesTable } from '../components/TracesTable'
import { SpansTable } from '../components/SpansTable'
import { SyncBar } from '../components/SyncBar'
import { useDatasetStore } from '../lib/dataset'
import { pruneSelection, sessionRuns, toggleAll, toggleId } from '../lib/sessions'
import { ApiError, fetchAggregation, fetchSpans } from '../lib/api'
import {
  activeTabState, threadRows, type FilterState, type Tab, type ThreadRow, type TraceRow,
} from '../lib/traceExplorer'
import type { Aggregation, Run, SpansPage } from '../lib/types'

const PER_PAGE = 20
const SPANS_DEFAULT_LIMIT = 100
const EMPTY_FILTER: FilterState = { query: '', syncStatus: 'all', erroredOnly: false }
const TABS: Tab[] = ['threads', 'traces', 'spans']

/** The "Capture logs" list page (`research/01` §2) — Threads/Traces/Spans
 *  tabs, a KPI stat strip, a 30-day activity histogram, a filter row, and a
 *  pagination footer, composed over the pure `traceExplorer.ts` derivers.
 *  Supersedes the old flat `Sessions` list (Task 5, gap 5/16). Threads/Traces
 *  tables + the multi-select gated-sync bar (Task 6, PR 2, DEC-013) reuse the
 *  existing `GateModal` for egress — this page is the only place that opens
 *  it; `TracesTable`/`SyncBar` only raise callbacks. */
export default function TraceExplorer() {
  const navigate = useNavigate()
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
  // Traces multi-select — reuses `toggleId`/`toggleAll`/`pruneSelection`
  // wholesale from `sessions.ts` rather than reimplementing selection logic.
  const [sel, setSel] = useState<Set<string>>(new Set())
  // Snapshot of the selected runs taken when the gate opens (null = closed).
  const [gateRuns, setGateRuns] = useState<Run[] | null>(null)

  // Spans tab — server-window pagination (plan 07, Task 6). Independent of
  // `agg`/`state`: Contract C (`/api/spans`) is a separate paginated fetch
  // from Contract B's (`/api/aggregation`) single-shot rollups, which still
  // supply the Spans tab's KPI/histogram (`state.cells`/`state.bars` below,
  // unaffected by this task). Fetches once per mount (mirrors
  // `loadAggregation`'s "fetch once, tab switches never refetch" precedent)
  // plus whenever `spansOffset`/`spansLimit` change; `type`/`query` filter
  // changes never refetch — they narrow the already-fetched page client-side
  // only, inside `SpansTable` via `filterSpansClientSide`.
  const [spansOffset, setSpansOffset] = useState(0)
  const [spansLimit, setSpansLimit] = useState(SPANS_DEFAULT_LIMIT)
  const [spansPage, setSpansPage] = useState<SpansPage | null>(null)
  const [spansLoading, setSpansLoading] = useState(true)
  const [spansError, setSpansError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    setSpansLoading(true)
    setSpansError(null)
    fetchSpans(spansOffset, spansLimit)
      .then((p) => {
        if (cancelled) return
        setSpansPage(p)
        setSpansLoading(false)
      })
      .catch((e: unknown) => {
        if (cancelled) return
        setSpansError(e instanceof ApiError ? e.message : 'backend unreachable — spans unavailable')
        setSpansLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [spansOffset, spansLimit])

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

  // Gate + tri-state header always scope to the FILTERED uploadable set
  // (`activeTabState.filteredUploadableIds`), never the global set — so the
  // header checkbox and the visible rows always agree (gap 11).
  const uploadableIds = state?.filteredUploadableIds ?? []
  const uploadableKey = uploadableIds.join(',')
  useEffect(() => {
    setSel((prev) => {
      const next = pruneSelection(prev, uploadableIds)
      return next.size === prev.size ? prev : next
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on content, not identity
  }, [uploadableKey])

  const selectedCount = uploadableIds.filter((id) => sel.has(id)).length
  const allState: TriState =
    selectedCount === 0 ? 'none' : selectedCount === uploadableIds.length ? 'all' : 'some'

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

      <FilterRow filter={filter} onChange={setFilter} activeTab={tab} />

      <div className="mx-8 mt-4 flex-1">
        {tab === 'spans' ? (
          <SpansTable
            page={spansPage}
            loading={spansLoading}
            error={spansError}
            filter={filter}
            limit={spansLimit}
            onLimitChange={(n) => {
              // "Rows per page" change resets offset -> 0 (a stale offset
              // from the old page size would otherwise point mid-page or
              // past the end of the resized window).
              setSpansLimit(n)
              setSpansOffset(0)
            }}
            onRowClick={(span) => {
              // Row-click routing, extended to Spans: find the dataset Run
              // whose sessionId matches this span's session — the same join
              // TracesTable's onRowClick performs via traceRows()'s
              // precomputed taskId/sessionId (DEC-019), just resolved inline
              // here since spanRow() carries no taskId field of its own.
              // Falls back to the session-detail route when no Run matches
              // (degrades to the existing "Session not found" card).
              const match = runs.find((r) => r.sessionId === span.sessionId)
              if (match) navigate(`/tasks/${match.taskId}/runs/${match.id}?step=${span.spanIndex}`)
              else navigate(`/sessions/${span.sessionId}`)
            }}
          />
        ) : state == null ? (
          <Loading label="Loading aggregate stats…" />
        ) : state.rows.length === 0 ? (
          <div className="card p-7 text-center text-sm text-zinc-400">
            No captures yet — run{' '}
            <code className="rounded bg-ink-800 px-1.5 py-0.5 font-mono text-zinc-200">
              /drvr:capture-session
            </code>
          </div>
        ) : tab === 'threads' ? (
          <ThreadsTable
            rows={state.rows as ThreadRow[]}
            focusGroup={focusGroup}
            onFocusThread={(threadKey) => {
              // A thread row is a group (no single run id) — it never
              // navigates; it focuses/filters the Traces tab by that thread's
              // branch instead (DEC-019). Looked up from the FULL (unpaginated,
              // unfiltered) thread list so it works regardless of which page
              // the clicked row was on.
              const match = agg ? threadRows(agg).find((r) => r.threadKey === threadKey) : undefined
              setTab('traces')
              setFilter((f) => ({ ...f, query: match?.branch && match.branch !== '—' ? match.branch : '' }))
            }}
          />
        ) : (
          <TracesTable
            rows={state.rows as TraceRow[]}
            sel={sel}
            allState={allState}
            onToggle={(id) => setSel((prev) => toggleId(prev, id))}
            onToggleAll={() => setSel((prev) => toggleAll(prev, uploadableIds))}
            onRowClick={(row) => {
              // Row-click routing (DEC-019): Traces -> the plan-05 V2 detail
              // page, falling back to the legacy session detail route when
              // `taskId` is absent.
              if (row.taskId) navigate(`/tasks/${row.taskId}/runs/${row.id}`)
              else if (row.sessionId) navigate(`/sessions/${row.sessionId}`)
            }}
          />
        )}
      </div>

      {tab === 'traces' && (
        <SyncBar
          selCount={selectedCount}
          total={uploadableIds.length}
          onUpload={() => setGateRuns(runs.filter((r) => sel.has(r.id)))}
        />
      )}

      {tab === 'spans' ? (
        // Server-window mode (DEC per `Pagination.tsx`'s own doc-comment):
        // `page`/`pageCount` are derived from `spansOffset`/`spansLimit`/
        // `spansPage.total` rather than sliced from an in-memory list.
        // `total == null` (the `?session` fast path some future caller of
        // `fetchSpans` might use) can't yield an exact page count — floor it
        // at "one page past the current one" so Next stays enabled and the
        // empty-page render (`spans: []`) is the real end-of-list signal,
        // per the plan's Constraint 2.
        spansPage && (
          <Pagination
            page={spansOffset / spansLimit}
            pageCount={
              spansPage.total != null
                ? Math.max(1, Math.ceil(spansPage.total / spansLimit))
                : spansOffset / spansLimit + 2
            }
            onPage={(p) => setSpansOffset(p * spansLimit)}
          />
        )
      ) : (
        state && <Pagination page={state.page} pageCount={state.pageCount} onPage={setPage} />
      )}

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
