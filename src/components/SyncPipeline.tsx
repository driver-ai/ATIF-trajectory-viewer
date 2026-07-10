import { useEffect, useState } from 'react'
import clsx from 'clsx'
import {
  contentSignature,
  rearmSyncPhase,
  scanAnnotations,
  syncAnnotations,
  type AnnotationDoc,
  type SyncPhase,
} from '../lib/annotations'
import type { AnnotationsSyncResult, ScanCounts } from '../lib/api'
import { syncPipelineState, type StepState } from '../lib/syncPipeline'
import type { Run } from '../lib/types'

// ---------------------------------------------------------------------------
// Sync-pipeline stepper — the Feedback-tab egress surface (plan 05, Contract F,
// replacing the single `SyncAnnotations` button). A thin renderer over
// `syncPipelineState` (Task 5): this component holds only step-local UI state
// and dispatches, then re-derives on every render — it never reimplements the
// transition table inline.
//
// Governance (DEC-018): step 1 (Trajectory) is READ-ONLY here — this file
// never calls the trajectory-upload endpoint. It delegates to the caller via
// `onOpenGate`, which mounts the confirmation gate modal (`runs={[run]}`) —
// the sole call site for that upload, pinned structurally by
// `egress-governance.test.ts`. Steps 2–3 dispatch the existing
// `scanAnnotations`/`syncAnnotations` annotation dispatchers (not egress-
// pinned; only their private primitives are, and this file never references
// those).
//
// Two-step confirm — the note-PII scan counts are fetched BEFORE any egress
// (DEC-031) and shown with the standing honest-gate caveat; the annotations
// upload runs only on explicit confirm. Steps 2/3 are disabled until the
// trajectory itself is synced (no orphan annotation objects); a content edit
// re-arms only the annotations step, never step 1, never interrupting an
// in-flight sync (`contentSignature`/`rearmSyncPhase`, preserved verbatim from
// the prior single-button flow — capture-viewer DEC-013/DEC-031/DEC-032/033).
// ---------------------------------------------------------------------------

/** Per-status copy for why steps 2/3 are disabled (capture-viewer DEC-034). */
const SYNC_DISABLED_COPY: Record<'pending' | 'missing', string> = {
  pending: 'Sync the trajectory first',
  missing: 'Trajectory artifact missing — annotations stay local until it re-syncs',
}

const STEP_DOT: Record<StepState, { glyph: string; cls: string }> = {
  pending: { glyph: '○', cls: 'text-zinc-500' },
  blocked: { glyph: '○', cls: 'text-zinc-700' },
  armed: { glyph: '↑', cls: 'text-accent' },
  syncing: { glyph: '◌', cls: 'text-accent' },
  done: { glyph: '✓', cls: 'text-emerald-400' },
  error: { glyph: '!', cls: 'text-rose-400' },
}

function StepDot({ state }: { state: StepState }): JSX.Element {
  const { glyph, cls } = STEP_DOT[state]
  return <span className={clsx('w-4 shrink-0 text-center font-mono text-xs', cls)}>{glyph}</span>
}

function sumByType(counts: ScanCounts): number {
  return Object.values(counts.by_type).reduce((a, b) => a + b, 0)
}

export function SyncPipeline({
  run,
  doc,
  onOpenGate,
}: {
  run: Run
  doc: AnnotationDoc
  onOpenGate: () => void
}): JSX.Element | null {
  const sessionId = run.sessionId
  const [phase, setPhase] = useState<SyncPhase>('idle')
  const [scanning, setScanning] = useState(false)
  const [scan, setScan] = useState<ScanCounts | null>(null)
  const [scanError, setScanError] = useState<string | null>(null)
  const [result, setResult] = useState<AnnotationsSyncResult | null>(null)
  const sig = contentSignature(doc)

  // Re-arm on a real content edit. `sig` (content-only) ignores the debounced
  // save's timestamp re-stamp, so this fires only on a human edit — which
  // invalidates the scan the user is looking at or has completed: drop a shown
  // confirm panel AND a done result back to idle so the next sync re-scans the
  // edited content before egress (DEC-031), never confirming against stale
  // counts. `rearmSyncPhase` never interrupts an in-flight `syncing` — that
  // egress is already committed. Clear the stale scan/result too (both unused
  // while syncing).
  useEffect(() => {
    setPhase(rearmSyncPhase)
    setScan(null)
    setScanError(null)
    setResult(null)
  }, [sig])

  // Only session runs reach the Feedback tab, but guard the id defensively.
  if (sessionId == null) return null

  // Step 2 — arming the PII scan fires it immediately (a read-only fetch, not
  // an egress). On success the scan result also arms step 3 (its confirm
  // panel becomes visible); a failure lands step 2 in `error` with a reason.
  const beginConfirm = async () => {
    setScanError(null)
    setScanning(true)
    try {
      const c = await scanAnnotations(sessionId)
      setScan(c)
      setPhase('confirming')
    } catch (e) {
      setScanError(e instanceof Error ? e.message : 'scan failed')
    } finally {
      setScanning(false)
    }
  }

  // Step 3 — the explicit confirm click dispatches the actual annotations
  // upload. `ok:false`-at-HTTP-200 (KMS/upload failure) arrives as a resolved,
  // non-throwing result (api.ts) — only a guard/transport failure (404/409/
  // 503, dead network) throws here; fold that into the same `result` slot so
  // `syncPipelineState`'s error handling covers both uniformly (never
  // stranded in `syncing`).
  const confirmSync = async () => {
    setPhase('syncing')
    try {
      setResult(await syncAnnotations(sessionId))
      setPhase('done')
    } catch (e) {
      setResult({ ok: false, error: e instanceof Error ? e.message : 'sync failed' })
      setPhase('idle')
    }
  }

  const cancelConfirm = () => {
    setPhase('idle')
    setScan(null) // back to the neutral "scan notes & tags" starting point
  }

  const pipeline = syncPipelineState({
    syncStatus: run.syncStatus,
    annotationsSynced: run.annotationsSynced,
    scan: scan ? { findings: sumByType(scan) } : null,
    scanError,
    syncResult: result,
    armedStep: scanning ? 'pii' : phase === 'confirming' ? 'annotations' : undefined,
    syncingStep: phase === 'syncing' ? 'annotations' : undefined,
  })

  return (
    <div className="border-t border-ink-700 pt-4">
      <div className="mb-3 text-xs uppercase tracking-wide text-zinc-500">Sync pipeline</div>
      <div className="space-y-4">
        {/* Step 1 — Trajectory (read-only signal; egress lives in GateModal). */}
        <div>
          <div className="flex items-center gap-2 text-sm text-zinc-200">
            <StepDot state={pipeline.trajectory.state} />
            Trajectory
          </div>
          <div className="ml-6 mt-1.5">
            {pipeline.trajectory.state === 'done' ? (
              <p className="text-xs text-zinc-500">Trajectory synced</p>
            ) : (
              <button type="button" className="btn-primary text-xs" onClick={onOpenGate}>
                ↑ Sync trajectory to S3
              </button>
            )}
          </div>
        </div>

        {/* Step 2 — PII scan (advisory only; findings never block step 3). */}
        <div>
          <div className="flex items-center gap-2 text-sm text-zinc-200">
            <StepDot state={pipeline.pii.state} />
            PII scan
          </div>
          <div className="ml-6 mt-1.5">
            {pipeline.pii.state === 'blocked' ? (
              <p className="text-xs text-zinc-600">
                {run.syncStatus === 'missing' ? SYNC_DISABLED_COPY.missing : SYNC_DISABLED_COPY.pending}
              </p>
            ) : pipeline.pii.state === 'error' ? (
              <div className="space-y-1.5">
                <p className="text-xs text-rose-300">Scan failed: {pipeline.pii.reason}</p>
                <button type="button" className="btn-ghost text-xs" onClick={beginConfirm}>
                  Retry
                </button>
              </div>
            ) : pipeline.pii.state === 'armed' ? (
              <p className="text-xs text-zinc-500">Scanning…</p>
            ) : pipeline.pii.state === 'done' && scan ? (
              <div className="space-y-2">
                <ScanCountsView counts={scan} />
                <p className="text-xs text-amber-300/90">
                  Heads up: the scan does <strong>not</strong> detect names / usernames or
                  home-directory paths. Labels deliberately carry the git author name for
                  attribution.
                </p>
              </div>
            ) : (
              <button type="button" className="btn-primary text-xs" onClick={beginConfirm}>
                Scan notes &amp; tags
              </button>
            )}
          </div>
        </div>

        {/* Step 3 — Annotations (gated on step 1 only, never on PII findings). */}
        <div>
          <div className="flex items-center gap-2 text-sm text-zinc-200">
            <StepDot state={pipeline.annotations.state} />
            Annotations
          </div>
          <div className="ml-6 mt-1.5">
            {pipeline.annotations.state === 'blocked' ? (
              <p className="text-xs text-zinc-700">—</p>
            ) : pipeline.annotations.state === 'syncing' ? (
              <button type="button" className="btn-primary w-full justify-center text-xs" disabled>
                Syncing…
              </button>
            ) : (pipeline.annotations.state === 'done' || pipeline.annotations.state === 'error') &&
              result ? (
              <SyncResultView result={result} onResync={beginConfirm} />
            ) : pipeline.annotations.state === 'armed' ? (
              <div className="grid grid-cols-2 gap-2">
                <button type="button" className="btn-ghost justify-center text-xs" onClick={cancelConfirm}>
                  Cancel
                </button>
                <button type="button" className="btn-primary justify-center text-xs" onClick={confirmSync}>
                  Confirm — upload to S3 ↑
                </button>
              </div>
            ) : (
              <p className="text-xs text-zinc-600">Waiting on the PII scan (step 2).</p>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

/** Counts-only note-PII disclosure shown before the confirm (capture-viewer
 *  DEC-031) — never snippets or locations, only by-type totals. */
function ScanCountsView({ counts }: { counts: ScanCounts }): JSX.Element {
  const entries = Object.entries(counts.by_type)
  return (
    <div>
      <div className="mb-1 text-xs text-zinc-500">Pre-sync scan of notes &amp; tags:</div>
      {entries.length === 0 ? (
        <p className="text-sm text-zinc-400">No detectable PII patterns in notes or tags.</p>
      ) : (
        <ul className="space-y-1">
          {entries.map(([type, n]) => (
            <li key={type} className="flex items-center justify-between text-sm">
              <span className="text-zinc-300">{type}</span>
              <span className="text-zinc-500">{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Result state — key tail + etag on success (noop when the sha was unchanged),
 *  an actionable error otherwise; both offer a re-run. */
function SyncResultView({
  result,
  onResync,
}: {
  result: AnnotationsSyncResult
  onResync: () => void
}): JSX.Element {
  if (!result.ok) {
    return (
      <div className="space-y-2">
        <p className="text-xs text-rose-300">Sync failed: {result.error ?? 'unknown error'}</p>
        <button type="button" className="btn-primary w-full justify-center text-xs" onClick={onResync}>
          Retry
        </button>
      </div>
    )
  }
  const keyTail = result.s3_key ? result.s3_key.split('/').slice(-2).join('/') : null
  return (
    <div className="space-y-1 text-xs">
      <p className="text-emerald-300">
        {result.noop ? 'Already up to date — no changes to sync.' : 'Annotations synced ✓'}
      </p>
      {keyTail && <p className="font-mono text-zinc-500">…/{keyTail}</p>}
      {result.etag && <p className="font-mono text-zinc-500">etag {result.etag}</p>}
    </div>
  )
}

export default SyncPipeline
