import { describe, it, expect } from 'vitest'
import { toggleAll } from './sessions'
import type { Aggregation, HistogramBucket, Run, TabStats, ThreadRollup } from './types'
import type {
  ActiveTabState, FilterState, Tab, ThreadRow, TraceRow,
} from './traceExplorer'
import {
  activeTabState, filterRows, histogramBars, kpiCells, paginate, threadRows, traceRows,
} from './traceExplorer'

// ---------------------------------------------------------------------------
// Pure derivers for the Trace Explorer list page (plan 06, `research/01`
// §2.2/§2.5). Fixture builders follow the repo-wide convention (type-widening
// helpers carrying only the fields each assertion exercises — see
// sessions.test.ts / traceStats.test.ts) since Contract B is a server-computed
// aggregation shape with no natural on-disk fixture to load verbatim.
// ---------------------------------------------------------------------------

/** Fixture builder: runs carry only the fields each assertion exercises. */
function run(fields: Partial<Run>): Run {
  return fields as unknown as Run
}

function bucket(date: string, count: number): HistogramBucket {
  return { date, count }
}

function tabStats(overrides: Partial<TabStats> = {}): TabStats {
  return {
    count: 10,
    countDeltaWeek: 2,
    errorRate: 0.05,
    errorRateDeltaPp: 0.5,
    avgDurationSec: 120,
    totalCostUsd: 12.5,
    histogram: { buckets: [bucket('2026-06-11', 3)], max: 5 },
    ...overrides,
  }
}

function threadRollup(overrides: Partial<ThreadRollup> = {}): ThreadRollup {
  return {
    threadKey: 'branch:main',
    codebase: 'driver',
    branch: 'main',
    sessionCount: 3,
    stepCount: 314,
    durationSec: 6098,
    tokensTotal: 267800,
    costUsd: 18.85,
    lastActiveAt: new Date(Date.now() - 3_600_000).toISOString(),
    syncStatus: 'synced',
    annotationsSynced: true,
    ...overrides,
  }
}

function aggregation(overrides: Partial<Aggregation> = {}): Aggregation {
  return {
    generatedAt: '2026-07-10T12:00:00Z',
    windowDays: 30,
    tabs: { threads: tabStats(), traces: tabStats(), spans: tabStats() },
    threadRollups: [threadRollup()],
    ...overrides,
  }
}

describe('kpiCells', () => {
  it('threads_hides_error_rate_card_traces_spans_show_it', () => {
    const agg = aggregation()
    const threads = kpiCells(agg, 'threads')
    const traces = kpiCells(agg, 'traces')
    const spans = kpiCells(agg, 'spans')

    expect(threads.filter((c) => !c.hidden)).toHaveLength(3)
    expect(traces.filter((c) => !c.hidden)).toHaveLength(4)
    expect(spans.filter((c) => !c.hidden)).toHaveLength(4)

    const threadsErrorCell = threads.find((c) => /error/i.test(c.label))
    expect(threadsErrorCell?.hidden).toBe(true)
    const tracesErrorCell = traces.find((c) => /error/i.test(c.label))
    expect(tracesErrorCell?.hidden).toBe(false)
  })

  it('value_null_renders_dash_but_real_zero_error_rate_renders_0pct', () => {
    const agg = aggregation({
      tabs: {
        threads: tabStats({ errorRate: null, avgDurationSec: null, totalCostUsd: null }),
        traces: tabStats({ errorRate: 0.0 }),
        spans: tabStats(),
      },
    })
    const traces = kpiCells(agg, 'traces')
    const errorCell = traces.find((c) => /error/i.test(c.label))
    expect(errorCell?.value).toBe('0%')

    const threads = kpiCells(agg, 'threads')
    const avgCell = threads.find((c) => /duration/i.test(c.label))
    const costCell = threads.find((c) => /cost/i.test(c.label))
    expect(avgCell?.value).toBe('—')
    expect(costCell?.value).toBe('—')
  })

  it('count_delta_polarity', () => {
    const up = kpiCells(aggregation({ tabs: { threads: tabStats({ countDeltaWeek: 3 }), traces: tabStats(), spans: tabStats() } }), 'threads')
    const countUp = up.find((c) => /count|threads|traces|spans|sessions/i.test(c.label)) ?? up[0]
    expect(countUp.tone).toBe('good')
    expect(countUp.delta).not.toBeNull()

    const down = kpiCells(aggregation({ tabs: { threads: tabStats({ countDeltaWeek: -3 }), traces: tabStats(), spans: tabStats() } }), 'threads')
    const countDown = down[0]
    expect(countDown.tone).toBe('bad')

    const flat = kpiCells(aggregation({ tabs: { threads: tabStats({ countDeltaWeek: 0 }), traces: tabStats(), spans: tabStats() } }), 'threads')
    const countFlat = flat[0]
    expect(countFlat.tone).toBe('neutral')
    expect(countFlat.delta).toBeNull()
  })

  it('error_rate_delta_polarity_rising_is_bad_falling_is_good', () => {
    const rising = kpiCells(aggregation({ tabs: { threads: tabStats(), traces: tabStats({ errorRateDeltaPp: 1.2 }), spans: tabStats() } }), 'traces')
    const risingCell = rising.find((c) => /error/i.test(c.label))
    expect(risingCell?.tone).toBe('bad')

    const falling = kpiCells(aggregation({ tabs: { threads: tabStats(), traces: tabStats({ errorRateDeltaPp: -1.2 }), spans: tabStats() } }), 'traces')
    const fallingCell = falling.find((c) => /error/i.test(c.label))
    expect(fallingCell?.tone).toBe('good')

    const flat = kpiCells(aggregation({ tabs: { threads: tabStats(), traces: tabStats({ errorRateDeltaPp: 0 }), spans: tabStats() } }), 'traces')
    const flatCell = flat.find((c) => /error/i.test(c.label))
    expect(flatCell?.tone).toBe('neutral')
    expect(flatCell?.delta).toBeNull()
  })
})

describe('histogramBars', () => {
  it('always_returns_30_bars', () => {
    const agg = aggregation()
    expect(histogramBars(agg, 'threads')).toHaveLength(30)
    expect(histogramBars(agg, 'traces')).toHaveLength(30)
    expect(histogramBars(agg, 'spans')).toHaveLength(30)
  })

  it('max_lte_0_or_empty_aggregation_floors_every_bar_no_nan', () => {
    const zeroMax = aggregation({ tabs: { threads: tabStats({ histogram: { buckets: [], max: 0 } }), traces: tabStats(), spans: tabStats() } })
    const bars = histogramBars(zeroMax, 'threads')
    expect(bars).toHaveLength(30)
    for (const b of bars) {
      expect(Number.isNaN(b.pct)).toBe(false)
      expect(b.pct).toBeGreaterThan(0)
    }

    const empty = aggregation({ tabs: { threads: tabStats({ histogram: { buckets: [], max: 0 } }), traces: tabStats({ histogram: { buckets: [], max: 0 } }), spans: tabStats({ histogram: { buckets: [], max: 0 } }) } })
    for (const tab of ['threads', 'traces', 'spans'] as Tab[]) {
      for (const b of histogramBars(empty, tab)) {
        expect(Number.isNaN(b.pct)).toBe(false)
      }
    }
  })

  it('scales_correctly_against_max_when_positive', () => {
    const agg = aggregation({
      tabs: {
        threads: tabStats({ histogram: { buckets: [bucket('2026-07-10', 10)], max: 10 } }),
        traces: tabStats(),
        spans: tabStats(),
      },
    })
    const bars = histogramBars(agg, 'threads')
    const last = bars[bars.length - 1] // generatedAt's own UTC date -> the bucket we set count=10 on
    expect(last.pct).toBeCloseTo(100, 0)
  })

  it('densifies_sparse_payload_to_30_zero_filled', () => {
    // Only 1 real bucket supplied (out of an expected 30-day window) — missing
    // days must zero-fill, not shrink the bar count.
    const agg = aggregation({
      tabs: {
        threads: tabStats({ histogram: { buckets: [bucket('2026-07-10', 4)], max: 4 } }),
        traces: tabStats(),
        spans: tabStats(),
      },
    })
    const bars = histogramBars(agg, 'threads')
    expect(bars).toHaveLength(30)
    // Exactly one bar should reflect the real (non-zero, non-floor-only) count;
    // the rest floor at the minimum since their count is 0.
    const heights = new Set(bars.map((b) => Math.round(b.pct)))
    expect(heights.has(100)).toBe(true)
  })

  it('index_parity_xticks_never_calendar_day_parity_across_month_boundary', () => {
    // generatedAt anchored so the 30-day window crosses a month boundary
    // (…6/28, 6/29, 6/30, 7/1, 7/2…) — index parity (i % 2 === 0) must hold
    // regardless of the actual day-of-month values.
    const agg = aggregation({ generatedAt: '2026-07-10T00:00:00Z' })
    const bars = histogramBars(agg, 'threads')
    expect(bars).toHaveLength(30)
    bars.forEach((b, i) => {
      if (i % 2 === 0) expect(b.xTick).not.toBeNull()
      else expect(b.xTick).toBeNull()
    })
  })
})

describe('threadRows', () => {
  it('maps_threadRollups_to_row_model', () => {
    const agg = aggregation({
      threadRollups: [
        threadRollup({ threadKey: 't1', codebase: 'driver', branch: 'main', syncStatus: 'pending', annotationsSynced: false }),
      ],
    })
    const rows = threadRows(agg)
    expect(rows).toHaveLength(1)
    expect(rows[0].threadKey).toBe('t1')
    expect(rows[0].codebase).toBe('driver')
    expect(rows[0].branch).toBe('main')
    expect(rows[0].syncBadge).toBe('pending')
  })

  it('null_codebase_branch_degrade_to_dash', () => {
    const agg = aggregation({ threadRollups: [threadRollup({ codebase: null, branch: null })] })
    const [row] = threadRows(agg)
    expect(row.codebase).toBe('—')
    expect(row.branch).toBe('—')
  })
})

describe('traceRows', () => {
  it('maps_runs_to_row_model_newest_first', () => {
    const older = run({
      id: 'r-old', sessionId: 's-old', lastSeen: '2026-07-01T10:00:00Z',
      codebase: 'driver', branch: 'main', firstMessage: 'fix the bug', errorCount: 0,
      durationSec: 30, costUsd: 1.2, stepCount: 5, syncStatus: 'synced', uploadable: false,
    })
    const newer = run({
      id: 'r-new', sessionId: 's-new', lastSeen: '2026-07-08T10:00:00Z',
      codebase: 'driver', branch: 'feat', firstMessage: 'add feature', errorCount: 2,
      durationSec: 60, costUsd: 2.4, stepCount: 10, syncStatus: 'missing', uploadable: true,
    })
    const rows = traceRows([older, newer])
    expect(rows.map((r) => r.id)).toEqual(['r-new', 'r-old'])
    expect(rows[0].firstMessage).toBe('add feature')
    expect(rows[0].errorCount).toBe(2)
    expect(rows[0].syncBadge).toBe('missing')
    expect(rows[0].uploadable).toBe(true)
  })

  it('non_session_runs_are_excluded', () => {
    const benchmark = run({ id: 'bench-1' }) // no sessionId -> not a capture session
    const capture = run({ id: 's1', sessionId: 's1', lastSeen: '2026-07-01T00:00:00Z' })
    const rows = traceRows([benchmark, capture])
    expect(rows.map((r) => r.id)).toEqual(['s1'])
  })

  it('undefined_contract_a_fields_degrade_render_when_present', () => {
    // Pre-plan-01 payload: errorCount/tokensTotal/firstMessage/annotationsSynced
    // are all absent — traceRows must not throw and must degrade gracefully.
    const preContractA = run({ id: 's1', sessionId: 's1', lastSeen: '2026-07-01T00:00:00Z' })
    expect(() => traceRows([preContractA])).not.toThrow()
    const [row] = traceRows([preContractA])
    expect(row.errorCount).toBeNull()
    expect(row.firstMessage).toBe('—')
  })
})

describe('filterRows', () => {
  const traces: TraceRow[] = [
    { id: 't1', taskId: null, sessionId: 's1', firstMessage: 'fix login bug', codebase: 'driver', branch: 'main', errorCount: 2, durationSec: 30, costUsd: 1, stepCount: 5, syncBadge: 'synced', uploadable: false, annotationsSynced: false },
    { id: 't2', taskId: null, sessionId: 's2', firstMessage: 'add export button', codebase: 'atif-viewer', branch: 'feat/x', errorCount: 0, durationSec: 30, costUsd: 1, stepCount: 5, syncBadge: 'missing', uploadable: true, annotationsSynced: false },
  ]
  const noFilter: FilterState = { query: '', syncStatus: 'all', erroredOnly: false }

  it('query_matches_case_insensitive_across_codebase_branch_firstMessage', () => {
    expect(filterRows(traces, { ...noFilter, query: 'LOGIN' }).map((r) => r.id)).toEqual(['t1'])
    expect(filterRows(traces, { ...noFilter, query: 'atif-viewer' }).map((r) => r.id)).toEqual(['t2'])
    expect(filterRows(traces, { ...noFilter, query: 'feat/x' }).map((r) => r.id)).toEqual(['t2'])
    expect(filterRows(traces, { ...noFilter, query: 'nonexistent' })).toEqual([])
  })

  it('syncStatus_narrows_to_a_badge_state_or_all', () => {
    expect(filterRows(traces, { ...noFilter, syncStatus: 'synced' }).map((r) => r.id)).toEqual(['t1'])
    expect(filterRows(traces, { ...noFilter, syncStatus: 'missing' }).map((r) => r.id)).toEqual(['t2'])
    expect(filterRows(traces, noFilter).map((r) => r.id)).toEqual(['t1', 't2'])
  })

  it('erroredOnly_keeps_errorCount_gt_0', () => {
    expect(filterRows(traces, { ...noFilter, erroredOnly: true }).map((r) => r.id)).toEqual(['t1'])
  })

  it('erroredOnly_is_a_noop_over_rows_without_an_errorCount_field', () => {
    const threads: ThreadRow[] = [
      { threadKey: 'a', codebase: 'driver', branch: 'main', sessionCount: 1, stepCount: 1, durationSec: 1, tokensTotal: 1, costUsd: 1, lastActive: '1h', syncBadge: 'synced', annotationsSynced: false },
    ]
    expect(filterRows(threads, { ...noFilter, erroredOnly: true })).toEqual(threads)
  })
})

describe('paginate', () => {
  const rows = Array.from({ length: 25 }, (_, i) => i)

  it('slices_and_reports_pageCount', () => {
    const p0 = paginate(rows, 0, 10)
    expect(p0.pageRows).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
    expect(p0.pageCount).toBe(3)
    expect(p0.page).toBe(0)

    const p2 = paginate(rows, 2, 10)
    expect(p2.pageRows).toEqual([20, 21, 22, 23, 24])
  })

  it('clamps_out_of_range_page_post_reload', () => {
    // Page pointed past the end (e.g. after an upload shrank the list).
    const clampedHigh = paginate(rows, 99, 10)
    expect(clampedHigh.page).toBe(2)
    expect(clampedHigh.pageRows).toEqual([20, 21, 22, 23, 24])

    const clampedLow = paginate(rows, -5, 10)
    expect(clampedLow.page).toBe(0)
  })

  it('empty_rows_never_reports_zero_pageCount', () => {
    const empty = paginate([], 0, 10)
    expect(empty.pageCount).toBe(1)
    expect(empty.pageRows).toEqual([])
    expect(empty.page).toBe(0)
  })
})

describe('activeTabState', () => {
  it('composes_cells_bars_filtered_paged_rows', () => {
    const agg = aggregation()
    const runs = [
      run({ id: 's1', sessionId: 's1', lastSeen: '2026-07-01T00:00:00Z', codebase: 'driver', branch: 'main', uploadable: true }),
      run({ id: 's2', sessionId: 's2', lastSeen: '2026-07-02T00:00:00Z', codebase: 'driver', branch: 'main', uploadable: false }),
    ]
    const filter: FilterState = { query: '', syncStatus: 'all', erroredOnly: false }
    const state: ActiveTabState = activeTabState({ agg, runs, tab: 'traces', filter, page: 0, perPage: 10 })
    expect(state.cells).toHaveLength(4)
    expect(state.bars).toHaveLength(30)
    expect(state.rows).toHaveLength(2)
    expect(state.pageCount).toBe(1)
    expect(state.page).toBe(0)
  })

  it('filteredUploadableIds_scoped_to_filtered_set_not_global', () => {
    const agg = aggregation()
    const runs = [
      run({ id: 's1', sessionId: 's1', lastSeen: '2026-07-01T00:00:00Z', codebase: 'driver', branch: 'main', uploadable: true, firstMessage: 'alpha task' }),
      run({ id: 's2', sessionId: 's2', lastSeen: '2026-07-02T00:00:00Z', codebase: 'driver', branch: 'main', uploadable: true, firstMessage: 'beta task' }),
    ]
    const filter: FilterState = { query: 'alpha', syncStatus: 'all', erroredOnly: false }
    const state = activeTabState({ agg, runs, tab: 'traces', filter, page: 0, perPage: 10 })
    // Both runs are globally uploadable, but only 's1' survives the 'alpha' filter.
    expect(state.filteredUploadableIds).toEqual(['s1'])
  })

  it('clamps_page_after_a_shrunk_reload', () => {
    const agg = aggregation()
    const runs = [run({ id: 's1', sessionId: 's1', lastSeen: '2026-07-01T00:00:00Z' })]
    const filter: FilterState = { query: '', syncStatus: 'all', erroredOnly: false }
    const state = activeTabState({ agg, runs, tab: 'traces', filter, page: 50, perPage: 10 })
    expect(state.page).toBe(0)
  })

  it('spans_tab_is_a_wired_but_empty_placeholder', () => {
    const agg = aggregation()
    const filter: FilterState = { query: '', syncStatus: 'all', erroredOnly: false }
    const state = activeTabState({ agg, runs: [], tab: 'spans', filter, page: 0, perPage: 10 })
    expect(state.cells).toHaveLength(4) // stats still populate from Contract B
    expect(state.rows).toEqual([]) // no table yet — plan 07 fills it
    expect(state.filteredUploadableIds).toEqual([])
  })
})

describe('selection over a filtered subset (reused sessions.ts toggleAll)', () => {
  it('toggleAll_scopes_to_the_filtered_uploadable_ids_not_the_global_set', () => {
    const globalUploadable = ['s1', 's2', 's3']
    const filteredUploadable = ['s1'] // e.g. after a query narrows the visible rows
    const sel = toggleAll(new Set(), filteredUploadable)
    expect([...sel]).toEqual(['s1'])
    // Selecting-all while filtered never reaches into ids outside the filtered set.
    expect(sel.has('s2')).toBe(false)
    expect(globalUploadable).toContain('s2') // sanity: s2 is uploadable, just filtered out
  })
})
