import { describe, it, expect } from 'vitest'
import type { LabelDecision, SpanKind, Step } from './types'
import {
  buildSpanTree,
  deriveDurations,
  filterSpanTree,
  isTurnBoundary,
  spanKindClass,
  spanKindGlyph,
  spanRowMarks,
  type SpanNode,
} from './spantree'

/** Mirrors `SessionTranscript.tsx`'s `SUBAGENT_PREFIX` — kept as a local literal
 *  (not imported) so this pure-lib test file doesn't reach into `components/`. */
const SUBAGENT_PREFIX = '↳ subagent'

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

// ---------------------------------------------------------------------------
// spanRowMarks (plan 05, Task 8) — row-level marks for the span tree: unlinked
// (DEC-028, `step.stepId == null`), labeled (from the injected label lookup —
// NOT derivable from `SpanNode` alone), and error (delegates to `isErrorStep`,
// Task 2 — not reimplemented here).
// ---------------------------------------------------------------------------

/** Wrap a step as a leaf `SpanNode` — the tree shape doesn't matter for marks,
 *  only the step itself and the injected label lookup. */
function node(s: Step): SpanNode {
  return { step: s, children: [], durationSec: null }
}

describe('spanRowMarks', () => {
  it('unlinked_true_when_stepId_null_false_when_present', () => {
    expect(spanRowMarks(node(step({ stepId: null })), () => undefined).unlinked).toBe(true)
    expect(spanRowMarks(node(step({ stepId: undefined })), () => undefined).unlinked).toBe(true)
    expect(spanRowMarks(node(step({ stepId: 42 })), () => undefined).unlinked).toBe(false)
  })

  it('labeled_comes_from_the_injected_label_lookup_not_from_SpanNode_alone', () => {
    const s = step({ stepId: 7 })
    // The SAME step/node with a lookup that returns nothing vs. one that
    // returns a decision — `labeled` flips purely on the injected function,
    // proving it isn't derivable from the node/step shape itself.
    expect(spanRowMarks(node(s), () => undefined).labeled).toBe(false)
    expect(spanRowMarks(node(s), () => 'correct' as LabelDecision).labeled).toBe(true)
  })

  it('unlinked_disambiguated_from_the_subagent_boundary_marker_concept', () => {
    // A genuine subagent-boundary marker (SUBAGENT_PREFIX text, the existing
    // `isSubagentBoundary` divider in SpanTree.tsx) also happens to carry no
    // stable stepId — but `unlinked` (DEC-028, "no parent tool-call link") and
    // the boundary-marker concept are two different things sharing similar
    // vocabulary. A boundary marker must still report unlinked:true (from the
    // null stepId alone, same as any other unlinked span) and must NOT be
    // reported as `labeled` just because it's marker-shaped text.
    const boundaryStep = step({ role: 'system', text: `${SUBAGENT_PREFIX} some-agent`, stepId: null })
    const marks = spanRowMarks(node(boundaryStep), () => undefined)
    expect(marks.unlinked).toBe(true)
    expect(marks.labeled).toBe(false)
  })

  it('error_delegates_to_isErrorStep', () => {
    // Not re-testing isErrorStep's own behavior (Task 2 owns that) — just
    // confirming spanRowMarks passes the step through rather than
    // reimplementing detection.
    expect(
      spanRowMarks(node(step({ role: 'agent', observation: 'exit code 127' })), () => undefined).error,
    ).toBe(true)
    expect(
      spanRowMarks(node(step({ role: 'agent', observation: 'all good' })), () => undefined).error,
    ).toBe(false)
  })
})

// ---------------------------------------------------------------------------
// isTurnBoundary (plan 05, Task 8) — turn-separator boundary rule: a
// user→(non-user) predecessor transition, i.e. `prev.role !== 'user'` and
// `step.role === 'user'` (the first `user` step after an `agent`/`tool` run).
// No `turn`/`section` field exists on `Step` — this is a role-transition
// heuristic over the flat step order, not a field lookup.
// ---------------------------------------------------------------------------

describe('isTurnBoundary', () => {
  it('true_on_agent_to_user_transition', () => {
    expect(isTurnBoundary(step({ role: 'user' }), step({ role: 'agent' }))).toBe(true)
  })

  it('true_on_tool_to_user_transition', () => {
    expect(isTurnBoundary(step({ role: 'user' }), step({ role: 'tool' }))).toBe(true)
  })

  it('false_for_the_first_step_no_predecessor', () => {
    // Nothing to transition FROM — the trace's own first step is never a
    // turn boundary, even if it happens to be role 'user'.
    expect(isTurnBoundary(step({ role: 'user' }), undefined)).toBe(false)
  })

  it('false_for_consecutive_user_steps', () => {
    expect(isTurnBoundary(step({ role: 'user' }), step({ role: 'user' }))).toBe(false)
  })

  it('false_when_the_current_step_is_not_user', () => {
    // Only a step landing ON 'user' can open a new turn.
    expect(isTurnBoundary(step({ role: 'agent' }), step({ role: 'tool' }))).toBe(false)
    expect(isTurnBoundary(step({ role: 'tool' }), step({ role: 'user' }))).toBe(false)
  })

  it('true_after_a_system_subagent_boundary_marker', () => {
    // A subagent-boundary marker (role 'system') counts as "non-user" —
    // the next user step after it still opens a new turn.
    expect(isTurnBoundary(step({ role: 'user' }), step({ role: 'system' }))).toBe(true)
  })
})
