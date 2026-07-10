// ---------------------------------------------------------------------------
// Pure span-tree logic for the run inspector (DEC-007 — no React, no I/O).
// Consumes payload-v2 hierarchy fields (`depth`/`parentIndex`/`timestamp`) and
// degrades to a flat list when they are absent (pre-v2 payloads, benchmark
// runs). All reads are optional/guarded — graceful degradation is a hard
// requirement.
// ---------------------------------------------------------------------------

import type { LabelDecision, SpanKind, Step } from './types'
import { ROLE_STYLES } from './format'
import { isErrorStep } from './traceStats'

export interface SpanNode {
  step: Step
  children: SpanNode[]
  durationSec: number | null
}

/** Parse an ISO timestamp to epoch ms; null when absent or unparseable. */
function parseTs(ts: string | null | undefined): number | null {
  if (!ts) return null
  const ms = Date.parse(ts)
  return Number.isNaN(ms) ? null : ms
}

/**
 * Per-step elapsed seconds ≈ the next same-or-shallower (by `depth ?? 0`) step's
 * timestamp minus this step's, so a parent span encompasses its subtree. Output
 * is position-aligned (one entry per input step). `depth` is coerced with `?? 0`
 * because `undefined <= undefined` is `false` in JS — without it, flat (pre-v2)
 * payloads would find no successor and null every duration. Returns null when a
 * timestamp is absent/unparseable, when there is no same-or-shallower successor
 * (tail of scope), or when the diff is negative (clock skew). A tail-of-subtree
 * leaf may absorb the shallower continuation's gap (accepted approximation).
 */
export function deriveDurations(steps: Step[]): (number | null)[] {
  return steps.map((s, i) => {
    const startMs = parseTs(s.timestamp)
    if (startMs == null) return null
    const depth = s.depth ?? 0
    for (let j = i + 1; j < steps.length; j++) {
      if ((steps[j].depth ?? 0) <= depth) {
        const endMs = parseTs(steps[j].timestamp)
        if (endMs == null) return null
        const sec = (endMs - startMs) / 1000
        return sec < 0 ? null : sec
      }
    }
    return null
  })
}

/**
 * Build a hierarchy from flat steps. `parentIndex` resolves by ARRAY POSITION
 * (never `step.index` — they diverge on capped payloads, and the viewer keys the
 * active step by position). A child attaches under position `p` ONLY when
 * `p != null && 0 <= p < i && (steps[p].depth ?? 0) < (steps[i].depth ?? 0)`;
 * otherwise it re-roots. That guard makes resolution orphan-safe (out-of-range),
 * forward-ref-safe (`p >= i`), and cycle-free (a node can only attach to an
 * earlier, strictly-shallower position). Falls back to a flat single-level list
 * when `depth`/`parentIndex` are absent. `durationSec` is zipped from
 * `deriveDurations` by array position.
 */
export function buildSpanTree(steps: Step[]): SpanNode[] {
  const durations = deriveDurations(steps)
  const nodes: SpanNode[] = steps.map((step, i) => ({
    step,
    children: [],
    durationSec: durations[i],
  }))
  const roots: SpanNode[] = []
  steps.forEach((step, i) => {
    const p = step.parentIndex
    if (p != null && p >= 0 && p < i && (steps[p].depth ?? 0) < (step.depth ?? 0)) {
      nodes[p].children.push(nodes[i])
    } else {
      roots.push(nodes[i])
    }
  })
  return roots
}

/** Human-readable span title, mirroring the viewer's step-title derivation.
 *  Used as the search field for `filterSpanTree` and by `SpanTree` to render row
 *  titles from a single shared derivation (TrajectoryViewer's duplicate copy is
 *  retired onto this one). */
export function stepTitle(s: Step): string {
  if (s.toolCalls?.length) return s.toolCalls.map((t) => t.name).join(', ')
  if (s.role === 'tool') return `${s.toolName ?? 'tool'} result`
  if (s.text) return s.text.replace(/\s+/g, ' ').slice(0, 60)
  if (s.observation) return 'observation'
  return s.role
}

/**
 * Prune the tree to nodes whose `stepTitle` matches `query` (case-insensitive),
 * keeping the ancestor chain of every match. A matching node keeps its full
 * subtree; an ancestor keeps only the branches leading to matches. An empty or
 * whitespace-only query returns the tree unchanged.
 */
export function filterSpanTree(nodes: SpanNode[], query: string): SpanNode[] {
  const q = query.trim().toLowerCase()
  if (!q) return nodes
  const walk = (node: SpanNode): SpanNode | null => {
    if (stepTitle(node.step).toLowerCase().includes(q)) return node
    const children = node.children.map(walk).filter((c): c is SpanNode => c !== null)
    return children.length ? { ...node, children } : null
  }
  return nodes.map(walk).filter((n): n is SpanNode => n !== null)
}

// ---------------------------------------------------------------------------
// Span-kind presentation helpers (pure — no React/JSX/DOM). Consumed by the
// SpanTree rows. Every read is absent-safe: payload-v2 emits `spanKind`, but
// pre-v2 baked datasets and benchmark runs do not, so an absent kind degrades to
// a role-based glyph/class (graceful degradation is a hard requirement).
// ---------------------------------------------------------------------------

/** Distinct per-kind row glyph. */
const KIND_GLYPH: Record<SpanKind, string> = { llm: '◆', tool: '⚙', general: '•', system: '⌘' }

/** Distinct per-kind chip class, drawn from the fork's dark-only chip palette. */
const KIND_CLASS: Record<SpanKind, string> = {
  llm: 'bg-violet-500/15 text-violet-300',
  tool: 'bg-emerald-500/15 text-emerald-300',
  general: 'bg-zinc-500/15 text-zinc-400',
  system: 'bg-amber-500/15 text-amber-300',
}

/** Role-based glyph fallback, mirroring TrajectoryViewer's ROLE_GLYPH spirit
 *  (kept pure — no React). Unknown/absent role → a neutral bullet. */
const ROLE_GLYPH: Record<string, string> = {
  user: '👤',
  agent: '✦',
  assistant: '✦',
  system: '⚙',
  tool: '↩',
}

function roleGlyphFallback(role?: string): string {
  return (role && ROLE_GLYPH[role]) || '•'
}

function roleClassFallback(role?: string): string {
  return (role && ROLE_STYLES[role]) || 'bg-ink-700 text-zinc-400'
}

/** Row glyph for a span. Absent `spanKind` (pre-v2/benchmark) → role fallback. */
export function spanKindGlyph(k: SpanKind | undefined | null, role?: string): string {
  return k ? KIND_GLYPH[k] : roleGlyphFallback(role)
}

/** Chip color class for a span. Absent `spanKind` → role fallback → neutral. */
export function spanKindClass(k: SpanKind | undefined | null, role?: string): string {
  return k ? KIND_CLASS[k] : roleClassFallback(role)
}

// ---------------------------------------------------------------------------
// Span-row marks (plan 05, Task 8) — additive polish over the existing tree
// rows: unlinked / labeled / error, plus the turn-separator boundary rule.
// Pure — no React/JSX/DOM; `SpanTree.tsx` renders these, it doesn't derive them.
// ---------------------------------------------------------------------------

export interface SpanRowMarks {
  /** No stable step-id link (DEC-028) — "no parent tool-call link, surfaced
   *  at root". A fact about the STEP itself; NOT the same concept as a
   *  subagent-boundary marker (`isSubagentBoundary`/`SUBAGENT_PREFIX` text,
   *  a separate, pre-existing degradation cue handled in `SpanTree.tsx`). */
  unlinked: boolean
  /** Whether `labelFor` resolves a decision for this step. Not derivable from
   *  `SpanNode`/`Step` alone — the label lives in the caller's annotation
   *  doc, keyed by an anchor `SpanNode` doesn't carry. */
  labeled: boolean
  /** Delegates to `isErrorStep` (Task 2) — not reimplemented here. */
  error: boolean
}

/**
 * Row-level marks for a span (plan 05, Task 8). `labelFor` is the same label
 * lookup already passed into `SpanTree` (the `labelDot` prop / keyed off
 * `AnnotationDoc.stepLabels`) — this function takes it as a second argument
 * rather than reading it off `node` because the labeled fact isn't part of
 * the `SpanNode` shape.
 */
export function spanRowMarks(
  node: SpanNode,
  labelFor: (step: Step) => LabelDecision | undefined,
): SpanRowMarks {
  return {
    unlinked: node.step.stepId == null,
    labeled: labelFor(node.step) !== undefined,
    error: isErrorStep(node.step),
  }
}

/**
 * Turn-separator boundary rule: the first `user` step after a non-user
 * (`agent`/`tool`/`system`) predecessor opens a new turn. There is no
 * `turn`/`section` field on `Step` (`run.turns` is only a count) — this is a
 * role-transition heuristic over flat step order, not a field lookup. The
 * trace's own first step (no predecessor) is never a boundary, and
 * consecutive `user` steps (multi-user conversations) never re-trigger it.
 */
export function isTurnBoundary(step: Step, prevStep: Step | undefined): boolean {
  return step.role === 'user' && prevStep != null && prevStep.role !== 'user'
}
