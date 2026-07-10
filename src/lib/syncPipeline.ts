// ---------------------------------------------------------------------------
// Sync-pipeline stepper deriver (plan 05, Contract F, `research/01` §3.7).
// Pure — no React, no I/O; the caller (`SyncPipeline` component, Task 6)
// drives egress itself and re-derives on every render. Governance (DEC-018):
// step 1 (trajectory) is a READ-ONLY signal off `run.syncStatus` — its actual
// upload lives entirely in `GateModal` (the sole pinned trajectory-sync call
// site), never here. Steps 2/3 are strictly gated on step 1 being `done`;
// PII findings (step 2) are advisory only (DEC-031) and never set
// `annotations.blocked`.
// ---------------------------------------------------------------------------

import type { SyncStatus } from './theme' // canonical source (DEC-016)
import type { AnnotationsSyncResult } from './api'

export type StepState = 'pending' | 'blocked' | 'armed' | 'syncing' | 'done' | 'error'
type Step = { state: StepState; reason?: string } // `reason` set only on 'error'

export interface SyncPipeline {
  trajectory: Step & { remoteKey?: string; etag?: string }
  pii: Step & { findings?: number } // advisory only — never sets `blocked`
  annotations: Step & { blocked: boolean; key?: string }
}

export interface SyncPipelineInput {
  syncStatus?: SyncStatus // trajectory sync (read-only signal off run.syncStatus)
  annotationsSynced?: boolean // Contract-A field (plan 04 types, plan 01 fills); undefined ⇒ fallback
  scan?: { findings: number } | null // adapted from ScanCounts: findings = Σ by_type (NO `scanned`)
  scanError?: string | null // scan reject / failure reason
  syncResult?: AnnotationsSyncResult | null // in-session result; ok:false-at-200 ⇒ annotations.error
  armedStep?: 'pii' | 'annotations' // which step is armed (per-step, not a global flag)
  syncingStep?: 'annotations' // which step is mid-egress (step 1 egress lives in GateModal)
}

/**
 * Per-step gated transition table (precedence top-to-bottom):
 *   annotationsSynced === true            → trajectory=done, pii=done, annotations=done  (precedence override)
 *   trajectory: syncStatus 'synced'→done | 'pending'→pending | 'missing'/undef→pending
 *   pii/annotations: trajectory !== done  → blocked
 *   pii:  scanError → error(reason) | armedStep==='pii' → armed | scan → done(findings) | pending
 *   annotations: syncingStep → syncing | syncResult.ok===false → error(syncResult.error)
 *              | syncResult.ok/annotationsSynced → done | armedStep==='annotations' → armed | pending
 */
export function syncPipelineState(input: SyncPipelineInput): SyncPipeline {
  // Precedence override: a persistent "annotations synced" signal means the
  // whole pipeline is done, regardless of the (possibly stale/absent)
  // syncStatus/scan/syncResult signals.
  if (input.annotationsSynced === true) {
    return {
      trajectory: { state: 'done' },
      pii: { state: 'done', findings: input.scan?.findings },
      annotations: { state: 'done', blocked: false },
    }
  }

  // Step 1 — trajectory: read-only signal off run.syncStatus. 'missing' and
  // 'pending' (and absent) collapse into the same 'pending' step state; the
  // caller distinguishes the copy shown via the raw syncStatus, not this state.
  const trajectoryDone = input.syncStatus === 'synced'
  const trajectory: SyncPipeline['trajectory'] = { state: trajectoryDone ? 'done' : 'pending' }

  if (!trajectoryDone) {
    return {
      trajectory,
      pii: { state: 'blocked' },
      annotations: { state: 'blocked', blocked: true },
    }
  }

  // Step 2 — PII scan (advisory only; findings never gate step 3).
  let pii: SyncPipeline['pii']
  if (input.scanError) {
    pii = { state: 'error', reason: input.scanError }
  } else if (input.armedStep === 'pii') {
    pii = { state: 'armed' }
  } else if (input.scan) {
    pii = { state: 'done', findings: input.scan.findings }
  } else {
    pii = { state: 'pending' }
  }

  // Step 3 — annotations. Gated only on trajectory (already confirmed done
  // above); never on `pii.findings`.
  let annotations: SyncPipeline['annotations']
  if (input.syncingStep === 'annotations') {
    annotations = { state: 'syncing', blocked: false }
  } else if (input.syncResult?.ok === false) {
    annotations = { state: 'error', reason: input.syncResult.error, blocked: false }
  } else if (input.syncResult?.ok === true || input.annotationsSynced) {
    annotations = { state: 'done', blocked: false, key: input.syncResult?.s3_key }
  } else if (input.armedStep === 'annotations') {
    annotations = { state: 'armed', blocked: false }
  } else {
    annotations = { state: 'pending', blocked: false }
  }

  return { trajectory, pii, annotations }
}
