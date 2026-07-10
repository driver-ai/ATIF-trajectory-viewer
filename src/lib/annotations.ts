/** Human-review annotations for capture-session runs. The pure doc layer here
 *  (anchor derivation + label upsert) is I/O-free and vitest-covered; the
 *  backend load/save dispatchers land in a later task. Labels key on the stable
 *  payload-v2 anchor `(trajId, stepId)` — never the flat index — so persistence
 *  survives rolling re-captures that shift indices (DEC-025). */

import type { Step } from './types'
import { ApiError, parseOk } from './api'
import type { AnnotationsSyncResult, ScanCounts } from './api'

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

/** The empty doc a session run starts from when the backend has nothing (or is
 *  unreachable) — labeling still works offline against it. Exported so the viewer
 *  can seed its optimistic state while a load is in flight (one shape, one place). */
export function emptyDoc(sessionId: string): AnnotationDoc {
  return { version: 1, sessionId, stepLabels: [], runLabels: [], tags: [] }
}

/** Egress primitive (GET) — un-exported; governance-pinned to this module. Mirrors
 *  `api.ts`'s discipline: reuse `parseOk`, which throws `ApiError` (carrying the
 *  structured `.status`) on any non-OK response and lets a network reject propagate. */
async function fetchAnnotations(sessionId: string): Promise<AnnotationDoc> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/annotations`)
  return parseOk<AnnotationDoc>(res, 'annotations')
}

/** Egress primitive (POST, JSON Content-Type) — un-exported; governance-pinned to
 *  this module. Sends only the doc's mutable fields (stepLabels/runLabels/tags);
 *  the server stamps author/updatedAt/version and returns the stored doc. */
async function postAnnotations(
  sessionId: string,
  doc: AnnotationDoc,
): Promise<AnnotationDoc> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/annotations`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      stepLabels: doc.stepLabels,
      runLabels: doc.runLabels,
      tags: doc.tags,
    }),
  })
  return parseOk<AnnotationDoc>(res, 'annotations')
}

/** Public read dispatcher for a session run. Degrades so labeling works offline:
 *  a 404 (unknown session) or a network reject (dead backend) yields an empty doc.
 *  A real server error (500 / unreadable doc) surfaces so it isn't masked. */
export async function loadAnnotations(sessionId: string): Promise<AnnotationDoc> {
  try {
    return await fetchAnnotations(sessionId)
  } catch (e) {
    if (e instanceof ApiError && e.status && e.status !== 404) throw e
    return emptyDoc(sessionId)
  }
}

/** Public write dispatcher for a session run (debounced by the caller). Bound to
 *  the `sessionId` passed at call time — NOT a live ref — so a save queued for run
 *  A never lands on run B after a switch (the cross-run bleed fix). Returns the
 *  server's stored doc (server-stamped author/updatedAt/version). */
export async function saveAnnotations(
  sessionId: string,
  doc: AnnotationDoc,
): Promise<AnnotationDoc> {
  return postAnnotations(sessionId, doc)
}

/** Egress primitive (GET) — un-exported; governance-pinned to this module. The
 *  pre-egress note-PII counts for a session's annotation sidecar (capture-viewer
 *  DEC-031), disclosed at the confirm affordance BEFORE any upload. Reuses
 *  `parseOk`, so an unknown session (404) or server error surfaces as `ApiError`. */
async function fetchAnnotationsScan(sessionId: string): Promise<ScanCounts> {
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/annotations/scan`,
  )
  return parseOk<ScanCounts>(res, 'annotations scan')
}

/** Egress primitive (POST, JSON Content-Type) — un-exported; governance-pinned to
 *  this module. Triggers the S3 sibling upload with the strict `{confirm: true}`
 *  body (capture-viewer DEC-032). The flat result rides straight back — an
 *  upload/KMS failure is `ok:false` at 200 (parseOk returns it), so only a
 *  guard/transport failure (404/409/503, or a dead backend) throws. */
async function postAnnotationsSync(
  sessionId: string,
): Promise<AnnotationsSyncResult> {
  const res = await fetch(
    `/api/sessions/${encodeURIComponent(sessionId)}/annotations/sync`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirm: true }),
    },
  )
  return parseOk<AnnotationsSyncResult>(res, 'annotations sync')
}

/** Public sync/scan dispatchers — the ONLY annotations-egress surface the Feedback
 *  tab imports, so the primitives' referencing set stays exactly
 *  ['lib/annotations.ts'] (G4, capture-viewer DEC-033 — mirrors
 *  loadAnnotations/saveAnnotations over fetch/postAnnotations). */
export const scanAnnotations = (sessionId: string): Promise<ScanCounts> =>
  fetchAnnotationsScan(sessionId)

export const syncAnnotations = (
  sessionId: string,
): Promise<AnnotationsSyncResult> => postAnnotationsSync(sessionId)

// ---------------------------------------------------------------------------
// Sync-action state logic (pure) — the Feedback-tab "Sync annotations" flow is a
// two-step gate (scan → confirm → sync). Its re-arm decision is security-relevant
// (DEC-031: the counts a user confirms against must reflect the content that will
// egress), so it lives here as pure, unit-tested logic rather than inline in the
// component.
// ---------------------------------------------------------------------------

export type SyncPhase = 'idle' | 'confirming' | 'syncing' | 'done'

/** Signature over the HUMAN-AUTHORED content only (decisions/notes/tags + anchors)
 *  — deliberately NOT author/createdAt/updatedAt/version, which the server stamps.
 *  The debounced save (600ms) re-stamps the doc with fresh timestamps; keying the
 *  re-arm on the full doc would treat that spurious re-stamp as an edit and yank an
 *  open confirm dialog to idle mid-flow. Content-only means only a real edit re-arms. */
export function contentSignature(doc: AnnotationDoc): string {
  return JSON.stringify({
    s: doc.stepLabels.map((l) => [l.anchor.trajId, l.anchor.stepId, l.decision, l.note ?? '']),
    r: doc.runLabels.map((l) => [l.decision, l.note ?? '']),
    t: doc.tags,
  })
}

/** Next sync phase when the annotation content changes (a real edit, since
 *  `contentSignature` already ignores the debounced save's timestamp re-stamp).
 *
 *  A content edit invalidates any scan the user is looking at or has completed:
 *  drop a shown `confirming` panel AND a `done` result back to `idle`, so the next
 *  sync re-scans the edited content before egress (DEC-031) rather than confirming
 *  against stale counts. The one phase we must NOT interrupt is `syncing` — the
 *  egress POST is already in flight and committed; let it resolve. */
export function rearmSyncPhase(prev: SyncPhase): SyncPhase {
  return prev === 'syncing' ? prev : 'idle'
}
