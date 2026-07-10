import { describe, it, expect } from 'vitest'
import type { Dataset, Run } from './types'
import {
  LOW_SIGNAL_TYPES,
  canConfirm,
  gateSummary,
  groupByThread,
  pruneSelection,
  relAge,
  sessionRuns,
  toggleAll,
  toggleId,
  uploadBlockReason,
} from './sessions'

/** Fixture builder: runs carry only the fields each assertion exercises. */
function run(fields: Record<string, unknown>): Run {
  return fields as unknown as Run
}

describe('sessions helpers', () => {
  it('sessionRuns_filters_and_sorts', () => {
    const benchmark = run({ id: 'bench-1' })
    const older = run({ id: 's-old', sessionId: 's-old', lastSeen: '2026-07-01T10:00:00Z' })
    const newer = run({ id: 's-new', sessionId: 's-new', lastSeen: '2026-07-08T10:00:00Z' })
    const undated = run({ id: 's-undated', sessionId: 's-undated', lastSeen: null })

    expect(sessionRuns(null)).toEqual([])

    const d = { runs: [benchmark, older, undated, newer] } as unknown as Dataset
    // Only runs with sessionId survive; lastSeen desc; missing lastSeen last.
    expect(sessionRuns(d).map((r: Run) => r.id)).toEqual(['s-new', 's-old', 's-undated'])
  })

  it('gateSummary_totals_and_low_signal_split', () => {
    expect(LOW_SIGNAL_TYPES.has('High-entropy string')).toBe(true)
    expect(LOW_SIGNAL_TYPES.has('Secret-ish assignment')).toBe(true)
    expect(LOW_SIGNAL_TYPES.has('Email address')).toBe(false)

    const summary = gateSummary({
      'sess-a': { 'Email address': 2, 'High-entropy string': 5 },
      'sess-b': { 'Email address': 1, 'IPv4 address': 4, 'Secret-ish assignment': 1 },
    })
    expect(summary.sessionCount).toBe(2)
    // High-signal rows first, then by count desc.
    expect(summary.rows).toEqual([
      { type: 'IPv4 address', count: 4, lowSignal: false },
      { type: 'Email address', count: 3, lowSignal: false },
      { type: 'High-entropy string', count: 5, lowSignal: true },
      { type: 'Secret-ish assignment', count: 1, lowSignal: true },
    ])
    expect(summary.highSignalTotal).toBe(7)
    expect(summary.lowSignalTotal).toBe(6)

    // Empty scans: a zero-row summary, never a throw — the caveat still renders.
    expect(gateSummary({})).toEqual({
      rows: [],
      highSignalTotal: 0,
      lowSignalTotal: 0,
      sessionCount: 0,
    })
  })

  it('selection_helpers_semantics', () => {
    const start = new Set(['a'])
    const added = toggleId(start, 'b')
    expect([...added].sort()).toEqual(['a', 'b'])
    const removed = toggleId(added, 'a')
    expect([...removed]).toEqual(['b'])
    // New Sets, no mutation.
    expect(added).not.toBe(start)
    expect([...start]).toEqual(['a'])

    const uploadable = ['u1', 'u2', 'u3']
    // none selected -> select all uploadable
    expect([...toggleAll(new Set(), uploadable)].sort()).toEqual(['u1', 'u2', 'u3'])
    // some selected -> select all uploadable
    const some = new Set(['u2'])
    const filled = toggleAll(some, uploadable)
    expect([...filled].sort()).toEqual(['u1', 'u2', 'u3'])
    expect(filled).not.toBe(some)
    expect([...some]).toEqual(['u2'])
    // all uploadable selected -> clear
    expect(toggleAll(new Set(uploadable), uploadable).size).toBe(0)

    // pruneSelection = sel ∩ uploadableIds
    const sel = new Set(['u1', 'stale'])
    const pruned = pruneSelection(sel, uploadable)
    expect([...pruned]).toEqual(['u1'])
    expect(pruned).not.toBe(sel)
    expect([...sel].sort()).toEqual(['stale', 'u1'])
  })

  it('relAge_and_null_conventions', () => {
    const now = Date.now()
    expect(relAge(new Date(now - 3 * 3_600_000).toISOString())).toBe('3h')
    expect(relAge(new Date(now - 2 * 86_400_000).toISOString())).toBe('2d')
    expect(relAge(new Date(now - 5 * 60_000).toISOString())).toBe('5m')
    expect(relAge(new Date(now - 30_000).toISOString())).toBe('now')
    expect(relAge(null)).toBe('—')
    // Future timestamps clamp to "now".
    expect(relAge(new Date(now + 3_600_000).toISOString())).toBe('now')
  })

  it('groupByThread_by_groupKey', () => {
    // Input is already newest-first (sessionRuns sorts it); groupByThread must
    // preserve that order within each group and order groups by first appearance.
    const runs = [
      run({ id: 'a1', sessionId: 'a1', groupKey: 'branch:main', branch: 'main' }),
      run({ id: 'b1', sessionId: 'b1', groupKey: 'branch:feat', branch: 'feat' }),
      run({ id: 'a2', sessionId: 'a2', groupKey: 'branch:main', branch: 'main' }),
      run({ id: 'u1', sessionId: 'u1', groupKey: null, branch: null }),
      run({ id: 'u2', sessionId: 'u2' }), // no groupKey at all → ungrouped
    ]
    const groups = groupByThread(runs)

    // Groups in first-appearance order; ungrouped bucket last (it first appears last).
    expect(groups.map((g) => g.groupKey)).toEqual(['branch:main', 'branch:feat', null])
    // Label derived from the group's branch; ungrouped → "Ungrouped".
    expect(groups.map((g) => g.label)).toEqual(['main', 'feat', 'Ungrouped'])
    // Within-group order preserved (newest-first from input).
    expect(groups[0].runs.map((r) => r.id)).toEqual(['a1', 'a2'])
    expect(groups[1].runs.map((r) => r.id)).toEqual(['b1'])
    // Both null and absent groupKey collapse into the single ungrouped bucket.
    expect(groups[2].runs.map((r) => r.id)).toEqual(['u1', 'u2'])

    // Every run is placed exactly once (partition of the flat set).
    expect(groups.reduce((n, g) => n + g.runs.length, 0)).toBe(runs.length)
    expect(groupByThread([])).toEqual([])
  })

  it('canConfirm_and_uploadBlockReason', () => {
    // Every selected id has counts (zero findings still counts as scanned).
    expect(canConfirm({ a: { 'Email address': 1 }, b: {} })).toBe(true)
    // A loading/failed entry (null) blocks confirmation — honest-gate discipline.
    expect(canConfirm({ a: { 'Email address': 1 }, b: null })).toBe(false)

    expect(
      uploadBlockReason(
        run({ sessionId: 's', uploadable: false, syncStatus: 'synced', branch: 'main' }),
      ),
    ).toBe('already synced')
    expect(
      uploadBlockReason(
        run({ sessionId: 's', uploadable: false, syncStatus: 'pending', branch: null }),
      ),
    ).toBe('not branch-grouped')
    expect(
      uploadBlockReason(
        run({ sessionId: 's', uploadable: false, syncStatus: 'missing', branch: 'main' }),
      ),
    ).toBe('artifact missing')
    expect(
      uploadBlockReason(
        run({ sessionId: 's', uploadable: true, syncStatus: 'pending', branch: 'main' }),
      ),
    ).toBe(null)
  })
})
