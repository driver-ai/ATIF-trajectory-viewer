/** Centralized design-token semantic maps (plan 04, DEC-014/015/016).
 *
 *  This module is the single home for the cross-plan types/maps that plans
 *  05–07 reuse. It intentionally does NOT absorb everything that merely
 *  "looks similar" elsewhere in the codebase:
 *    - `KIND_GLYPH` / `KIND_CLASS` (DETAIL-side `SpanKind`) stay single-source
 *      in `src/lib/spantree.ts` — untouched.
 *    - `SYNC_STYLES` (status chips keyed by `SyncStatus`) stays single-source
 *      in `src/lib/sessions.ts` — a distinct key space from `SYNC_BADGE_STYLES`
 *      below; both coexist.
 *    - The two `ROLE_AVATAR` maps (`EnvironmentStage.tsx`, `stepRender.tsx`)
 *      are NOT identical (different role sets) and are out of scope.
 *  The only genuinely duplicated map — `DECISION_STYLES` (Inspector.tsx +
 *  TrajectoryViewer.tsx, byte-identical) — is merged here.
 */

import type { LabelDecision } from './types'

// DEC-016 — SyncStatus declared ONCE here; sessions.ts re-exports it
// (`export type { SyncStatus } from './theme'`) — no second declaration.
export type SyncStatus = 'synced' | 'pending' | 'missing'

/** 3-state sync badge (Contract E) — distinct key space from `SyncStatus`. */
export type BadgeState = 'local' | 'synced' | 'annotations'

// DEC-015 — LIST-side span classification for plan 07. DISTINCT from the
// DETAIL-side SpanKind ('llm'|'tool'|'general'|'system') + KIND_GLYPH/KIND_CLASS
// that stay single-source in src/lib/spantree.ts.
export type SpanType = 'llm_call' | 'tool' | 'subagent' | 'general'

/** Resolve the 3-state sync badge for a run (Contract E).
 *
 *  `annotationsSynced === true` DOMINATES — always 'annotations', regardless
 *  of `syncStatus`. Otherwise 'synced' only for an exact `syncStatus ===
 *  'synced'` match; every other value — 'missing', 'pending', `undefined`,
 *  or an unrecognized/garbage string — falls through to 'local'. */
export function syncBadgeState(
  syncStatus: SyncStatus | undefined,
  annotationsSynced: boolean | undefined,
): BadgeState {
  if (annotationsSynced) return 'annotations' // dominates non-synced status
  if (syncStatus === 'synced') return 'synced'
  return 'local' // pending | missing | undefined | garbage
}

/** Sync badge label + glyph + chip classes, keyed by `BadgeState` — Contract E,
 *  consumed by `<SyncBadge>` (`{glyph} {label}` in a `chip ${cls}` span). */
export const SYNC_BADGE_STYLES: Record<BadgeState, { label: string; cls: string; glyph: string }> = {
  local: {
    label: 'Local only',
    glyph: '○',
    cls: 'bg-zinc-500/15 text-zinc-400 ring-1 ring-zinc-500/30',
  },
  synced: {
    label: 'Synced',
    glyph: '↑',
    cls: 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-500/30',
  },
  annotations: {
    label: 'Annotations',
    glyph: '✓',
    cls: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
  },
}

/** List-side span-type label + swatch classes (plan 07 Spans-tab row indicator). */
export const SPAN_TYPE_STYLES: Record<SpanType, { label: string; swatch: string }> = {
  llm_call: { label: 'LLM call', swatch: 'bg-violet-500/60' },
  tool: { label: 'Tool', swatch: 'bg-emerald-500/60' },
  subagent: { label: 'Subagent', swatch: 'bg-sky-500/60' },
  general: { label: 'General', swatch: 'bg-zinc-500/60' },
}

/** Linked/unlinked tag-chip classes (plan 07 Spans-tab tag indicator). */
export const TAG_CHIP_STYLES = {
  linked: 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/30',
  unlinked: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30',
} as const

/** Merged from the byte-identical ×2 copies (Inspector.tsx keyed by
 *  `StepLabel['decision']`, TrajectoryViewer.tsx keyed by `LabelDecision` —
 *  the same `'correct'|'incorrect'|'unsure'` union). */
export const DECISION_STYLES: Record<LabelDecision, string> = {
  correct: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
  incorrect: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30',
  unsure: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30',
}

/** Span-row mark styles (plan 05, Task 8 — `spanRowMarks`/`isTurnBoundary` in
 *  `spantree.ts`). `labeled` deliberately has no entry here: it reuses
 *  `SpanTree.tsx`'s existing per-decision `LABEL_DOT` dot colors (extending
 *  that dot, not adding a second one) rather than a new color of its own. */
export const SPAN_MARK_STYLES = {
  unlinked: { label: 'unlinked', cls: 'bg-amber-500/15 text-amber-300' },
  error: { glyph: '▲', cls: 'text-rose-400' },
  ok: { glyph: '✓', cls: 'text-emerald-400' },
  boundary: { cls: 'bg-ink-700' },
} as const
