import { describe, it, expect } from 'vitest'
import type { SpanKind, Step } from './types'
import {
  buildSpanTree,
  deriveDurations,
  filterSpanTree,
  spanKindClass,
  spanKindGlyph,
} from './spantree'

/** Fixture builder: steps carry only the fields each assertion exercises. */
function step(fields: Partial<Step>): Step {
  return { index: 0, role: 'agent', ...fields } as Step
}

/** ISO timestamp `sec` seconds into 2026-01-01T00:00:00Z (parseable by Date). */
function ts(sec: number): string {
  return new Date(Date.UTC(2026, 0, 1, 0, 0, sec)).toISOString()
}

describe('buildSpanTree', () => {
  it('buildSpanTree_nests_by_parentIndex', () => {
    const steps = [
      step({ index: 0, depth: 0, parentIndex: null, timestamp: ts(0) }),
      step({ index: 1, depth: 1, parentIndex: 0, timestamp: ts(1) }),
      step({ index: 2, depth: 1, parentIndex: 0, timestamp: ts(2) }),
      step({ index: 3, depth: 0, parentIndex: null, timestamp: ts(5) }),
    ]
    const roots = buildSpanTree(steps)
    // Two roots (positions 0 and 3); the two depth-1 steps nest under position 0.
    expect(roots.map((n) => n.step.index)).toEqual([0, 3])
    expect(roots[0].children.map((n) => n.step.index)).toEqual([1, 2])
    expect(roots[1].children).toEqual([])
    // durationSec is zipped from deriveDurations by array position: the root
    // span encompasses its subtree (position 0 → next depth-0 at 5s).
    expect(roots[0].durationSec).toBe(5)
  })

  it('buildSpanTree_by_position_not_index', () => {
    // Capped payload: surviving step.index [0,5,6,12] diverge from array
    // position; parentIndex values [null,0,1,0] are ARRAY POSITIONS. An
    // index-based impl would look for step.index === 1 (which was trimmed) and
    // orphan the grandchild.
    const steps = [
      step({ index: 0, depth: 0, parentIndex: null }),
      step({ index: 5, depth: 1, parentIndex: 0 }),
      step({ index: 6, depth: 2, parentIndex: 1 }),
      step({ index: 12, depth: 1, parentIndex: 0 }),
    ]
    const roots = buildSpanTree(steps)
    expect(roots).toHaveLength(1)
    expect(roots[0].step.index).toBe(0)
    // position 0 has two children (positions 1 and 3): original indices 5 and 12.
    expect(roots[0].children.map((n) => n.step.index)).toEqual([5, 12])
    // the grandchild (original index 6) nests under position 1, not orphaned.
    const child = roots[0].children[0]
    expect(child.step.index).toBe(5)
    expect(child.children.map((n) => n.step.index)).toEqual([6])
  })

  it('buildSpanTree_flat_fallback', () => {
    // No depth / parentIndex (pre-v2 payload, benchmark run) → flat list.
    const steps = [
      step({ index: 0, text: 'a' }),
      step({ index: 1, text: 'b' }),
      step({ index: 2, text: 'c' }),
    ]
    const roots = buildSpanTree(steps)
    expect(roots.map((n) => n.step.index)).toEqual([0, 1, 2])
    expect(roots.every((n) => n.children.length === 0)).toBe(true)
  })

  it('buildSpanTree_orphan_safe', () => {
    // parentIndex out of range (trimmed/missing parent) → re-root, never throws.
    const steps = [
      step({ index: 0, depth: 0, parentIndex: null }),
      step({ index: 1, depth: 1, parentIndex: 99 }), // beyond array end
      step({ index: 2, depth: 1, parentIndex: -1 }), // negative
    ]
    let roots: ReturnType<typeof buildSpanTree> = []
    expect(() => {
      roots = buildSpanTree(steps)
    }).not.toThrow()
    expect(roots.map((n) => n.step.index)).toEqual([0, 1, 2])
    expect(roots.every((n) => n.children.length === 0)).toBe(true)
  })

  it('buildSpanTree_forward_or_cyclic_reref_reroots', () => {
    // Guard: attach only when parent-position < child-position AND
    // parent.depth < child.depth. Forward refs, self/equal-depth refs re-root.
    const steps = [
      step({ index: 0, depth: 0, parentIndex: null }), // root
      step({ index: 1, depth: 1, parentIndex: 3 }), // forward (3 > 1) → re-root
      step({ index: 2, depth: 1, parentIndex: 0 }), // valid: depth 0 < 1 → attach to 0
      step({ index: 3, depth: 1, parentIndex: 2 }), // equal depth (1 == 1) → re-root
      step({ index: 4, depth: 0, parentIndex: 0 }), // equal depth (0 == 0) → re-root
    ]
    let roots: ReturnType<typeof buildSpanTree> = []
    expect(() => {
      roots = buildSpanTree(steps)
    }).not.toThrow()
    // Positions 0, 1, 3, 4 re-root; position 2 is the only valid attach.
    expect(roots.map((n) => n.step.index)).toEqual([0, 1, 3, 4])
    expect(roots[0].children.map((n) => n.step.index)).toEqual([2])
    expect(roots[0].children[0].children).toEqual([])
  })

  it('buildSpanTree_empty_and_single', () => {
    expect(buildSpanTree([])).toEqual([])
    const roots = buildSpanTree([step({ index: 0, text: 'only' })])
    expect(roots).toHaveLength(1)
    expect(roots[0].step.index).toBe(0)
    expect(roots[0].children).toEqual([])
    expect(roots[0].durationSec).toBeNull() // last/only step → null
  })
})

describe('deriveDurations', () => {
  it('deriveDurations_next_timestamp_diff', () => {
    // A parent span encompasses its subtree: its duration runs to the next
    // same-or-shallower step (past the children).
    const steps = [
      step({ index: 0, depth: 0, timestamp: ts(0) }),
      step({ index: 1, depth: 1, timestamp: ts(1) }),
      step({ index: 2, depth: 1, timestamp: ts(2) }),
      step({ index: 3, depth: 0, timestamp: ts(5) }),
    ]
    // 0 → next depth<=0 is step3 (5s) = 5; 1 → next depth<=1 is step2 (2s) = 1;
    // 2 → next depth<=1 is step3 (5s) = 3; 3 → no successor = null.
    expect(deriveDurations(steps)).toEqual([5, 1, 3, null])
  })

  it('deriveDurations_flat_degraded', () => {
    // Absent depth coerced to 0. A buggy `undefined <= undefined` (false in JS)
    // would find no successor and null every duration; the ?? 0 fix yields
    // simple next-step diffs.
    const steps = [
      step({ index: 0, timestamp: ts(0) }),
      step({ index: 1, timestamp: ts(2) }),
      step({ index: 2, timestamp: ts(3) }),
    ]
    expect(deriveDurations(steps)).toEqual([2, 1, null])
  })

  it('deriveDurations_tail_parent_null', () => {
    // A non-last parent whose only successors are deeper has no same-or-shallower
    // continuation → null (tail-of-scope approximation).
    const steps = [
      step({ index: 0, depth: 0, timestamp: ts(0) }), // successors all deeper → null
      step({ index: 1, depth: 1, timestamp: ts(1) }), // next depth<=1 is step2 → 2
      step({ index: 2, depth: 1, timestamp: ts(3) }), // last → null
    ]
    expect(deriveDurations(steps)).toEqual([null, 2, null])
  })

  it('deriveDurations_bad_timestamps', () => {
    const steps = [
      step({ index: 0, depth: 0, timestamp: null }), // own timestamp null → null
      step({ index: 1, depth: 0, timestamp: 'garbage' }), // unparseable → null
      step({ index: 2, depth: 0, timestamp: ts(10) }), // next is 5s → -5 → clamp null
      step({ index: 3, depth: 0, timestamp: ts(5) }), // next is 8s → 3
      step({ index: 4, depth: 0, timestamp: ts(8) }), // last → null
    ]
    expect(deriveDurations(steps)).toEqual([null, null, null, 3, null])
  })
})

describe('filterSpanTree', () => {
  it('filterSpanTree_keeps_ancestors', () => {
    const steps = [
      step({ index: 0, depth: 0, parentIndex: null, text: 'root alpha' }),
      step({ index: 1, depth: 1, parentIndex: 0, text: 'middle beta' }),
      step({ index: 2, depth: 2, parentIndex: 1, text: 'deep TARGET here' }),
      step({ index: 3, depth: 1, parentIndex: 0, text: 'other branch' }),
    ]
    const tree = buildSpanTree(steps)
    const filtered = filterSpanTree(tree, 'target')
    // The deep match's parent chain stays visible; the non-matching sibling
    // (position 3) is pruned.
    expect(filtered).toHaveLength(1)
    expect(filtered[0].step.index).toBe(0)
    expect(filtered[0].children.map((n) => n.step.index)).toEqual([1])
    expect(filtered[0].children[0].children.map((n) => n.step.index)).toEqual([2])
  })

  it('filterSpanTree_predicate', () => {
    const steps = [
      step({ index: 0, parentIndex: null, text: 'Deploy the service to prod' }),
      step({ index: 1, parentIndex: null, role: 'agent', toolCalls: [{ name: 'run_tests' }] }),
    ]
    const tree = buildSpanTree(steps)

    // Case-insensitive text-derived title match; assert the matched node's field.
    const byText = filterSpanTree(tree, 'DEPLOY')
    expect(byText).toHaveLength(1)
    expect(byText[0].step.text).toBe('Deploy the service to prod')

    // Tool-call-derived title also matches; assert the matched tool name.
    const byTool = filterSpanTree(tree, 'run_tests')
    expect(byTool).toHaveLength(1)
    expect(byTool[0].step.toolCalls?.[0].name).toBe('run_tests')

    // Whitespace-only query → unchanged tree.
    expect(filterSpanTree(tree, '   ')).toHaveLength(2)
  })
})

describe('spanKindGlyph / spanKindClass', () => {
  it('spanKind_icon_mapping', () => {
    const kinds: SpanKind[] = ['llm', 'tool', 'general', 'system']
    const expected: Record<SpanKind, string> = {
      llm: '◆',
      tool: '⚙',
      general: '•',
      system: '⌘',
    }
    // Each kind maps to its intended, distinct glyph.
    for (const k of kinds) expect(spanKindGlyph(k)).toBe(expected[k])
    expect(new Set(kinds.map((k) => spanKindGlyph(k))).size).toBe(kinds.length)
    // Each kind yields a non-empty, per-kind-distinct color class.
    const classes = kinds.map((k) => spanKindClass(k))
    for (const c of classes) expect(c.length).toBeGreaterThan(0)
    expect(new Set(classes).size).toBe(kinds.length)
  })

  it('spanKind_icon_mapping_defaults_when_absent', () => {
    const kindGlyphs = new Set(['◆', '⚙', '•', '⌘'])
    // Absent spanKind (undefined AND null) falls back to a ROLE-based glyph/class,
    // NOT a kind glyph. Both absent forms behave identically.
    for (const role of ['tool', 'user', 'agent']) {
      const gUndef = spanKindGlyph(undefined, role)
      const gNull = spanKindGlyph(null, role)
      expect(gUndef).toBe(gNull)
      expect(gUndef.length).toBeGreaterThan(0)
      expect(kindGlyphs.has(gUndef)).toBe(false) // role glyph, not a kind glyph

      const cUndef = spanKindClass(undefined, role)
      const cNull = spanKindClass(null, role)
      expect(cUndef).toBe(cNull)
      expect(cUndef.length).toBeGreaterThan(0)
    }
    // The role fallback is role-sensitive (distinct roles → distinct glyphs).
    expect(spanKindGlyph(undefined, 'user')).not.toBe(spanKindGlyph(undefined, 'tool'))

    // Absent spanKind AND absent role → a safe default (no throw, non-empty).
    expect(() => spanKindGlyph(undefined)).not.toThrow()
    expect(spanKindGlyph(undefined).length).toBeGreaterThan(0)
    expect(spanKindClass(undefined).length).toBeGreaterThan(0)
  })
})
