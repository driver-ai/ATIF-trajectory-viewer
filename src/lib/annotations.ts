/** Human-review annotations for capture-session runs. The pure doc layer here
 *  (anchor derivation + label upsert) is I/O-free and vitest-covered; the
 *  backend load/save dispatchers land in a later task. Labels key on the stable
 *  payload-v2 anchor `(trajId, stepId)` — never the flat index — so persistence
 *  survives rolling re-captures that shift indices (DEC-025). */

import type { Step } from './types'

export interface StepAnchor {
  trajId: string | null
  stepId: number | null
}

export interface StepLabel {
  anchor: StepAnchor
  decision: 'correct' | 'incorrect' | 'unsure'
  note?: string
  author?: string // client-authoritative; omit on first write (server fills), round-trip after (DEC-021/026)
  createdAt?: string
  updatedAt?: string
}

export interface RunLabel {
  decision: 'correct' | 'incorrect' | 'unsure'
  note?: string
  author?: string
  createdAt?: string
  updatedAt?: string
}

export interface AnnotationDoc {
  version: 1
  sessionId: string
  stepLabels: StepLabel[]
  runLabels: RunLabel[]
  tags: string[]
}

/** Stable anchor from payload-v2 identity; `stepId = step.stepId ?? step.index`
 *  so anchors are unique even when `stepId` is null (deferred static tier).
 *  `trajId = step.trajId ?? null`. */
export function anchorFor(step: Step): StepAnchor {
  return { trajId: step.trajId ?? null, stepId: step.stepId ?? step.index }
}

/** Drop keys whose value is `undefined` so a patch built with explicit
 *  `undefined` fields (e.g. `{ author: undefined }`) never clobbers a preserved
 *  value on spread. */
function definedOnly(patch: Partial<StepLabel>): Partial<StepLabel> {
  return Object.fromEntries(
    Object.entries(patch).filter(([, v]) => v !== undefined),
  ) as Partial<StepLabel>
}

/** Upsert a label at its anchor (by anchor equality, NOT list position) — survives
 *  re-rolls. Always stamps a decision (default "unsure"); preserves an existing
 *  label's author/createdAt untouched; a brand-new label omits author (server fills).
 *  Pure — no clock/Date, no I/O; `updatedAt`/`version` are the server's job. */
export function upsertStepLabel(
  doc: AnnotationDoc,
  a: StepAnchor,
  patch: Partial<StepLabel>,
): AnnotationDoc {
  const clean = definedOnly(patch)
  const idx = doc.stepLabels.findIndex(
    (l) => l.anchor.trajId === a.trajId && l.anchor.stepId === a.stepId,
  )
  const existing = idx >= 0 ? doc.stepLabels[idx] : undefined
  const label: StepLabel = {
    ...existing,
    ...clean,
    anchor: a,
    decision: clean.decision ?? existing?.decision ?? 'unsure',
  }
  const next =
    idx >= 0
      ? doc.stepLabels.map((l, i) => (i === idx ? label : l))
      : [...doc.stepLabels, label]
  return { ...doc, stepLabels: next }
}
