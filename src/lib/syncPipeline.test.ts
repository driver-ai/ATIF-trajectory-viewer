import { describe, it, expect } from 'vitest'
import { syncPipelineState, type SyncPipelineInput } from './syncPipeline'

// ---------------------------------------------------------------------------
// Contract-F state matrix (plan 05, dry-run gap 2 — HIGH severity; the
// highest-risk deriver in the plan). `syncPipelineState` takes a **per-step**
// input (`armedStep?`/`syncingStep?`, NOT a scalar `armed`/`phase`) so it can
// express e.g. "step 2 armed while step 1 done". Governance (DEC-018): this
// deriver never touches egress itself — step 1 (`syncStatus`) is a read-only
// signal off `run.syncStatus` (the real upload lives in GateModal); steps 2/3
// are gated strictly on step 1 being `done`; PII findings are advisory only
// (DEC-031) and never set `annotations.blocked`.
// ---------------------------------------------------------------------------

/** Minimal-input helper — every field is optional on `SyncPipelineInput`. */
function input(fields: SyncPipelineInput): SyncPipelineInput {
  return fields
}

describe('syncPipelineState — precedence', () => {
  it('annotationsSynced_true_forces_all_three_steps_done_regardless_of_syncStatus', () => {
    for (const syncStatus of ['pending', 'missing', undefined] as const) {
      const result = syncPipelineState(input({ annotationsSynced: true, syncStatus }))
      expect(result.trajectory.state).toBe('done')
      expect(result.pii.state).toBe('done')
      expect(result.annotations.state).toBe('done')
      expect(result.annotations.blocked).toBe(false)
    }
  })

  it('annotationsSynced_true_dominates_even_with_scanError_and_no_syncResult', () => {
    // Precedence overrides everything else in the input — even an otherwise
    // error-shaped scan/sync input.
    const result = syncPipelineState(
      input({ annotationsSynced: true, syncStatus: 'missing', scanError: 'scan endpoint down' }),
    )
    expect(result.trajectory.state).toBe('done')
    expect(result.pii.state).toBe('done')
    expect(result.annotations.state).toBe('done')
  })
})

describe('syncPipelineState — trajectory (step 1)', () => {
  it('syncStatus_synced_is_done', () => {
    expect(syncPipelineState(input({ syncStatus: 'synced' })).trajectory.state).toBe('done')
  })

  it('syncStatus_pending_missing_or_absent_all_stay_pending', () => {
    for (const syncStatus of ['pending', 'missing', undefined] as const) {
      expect(syncPipelineState(input({ syncStatus })).trajectory.state).toBe('pending')
    }
  })
})

describe('syncPipelineState — steps 2/3 strictly gated on step 1', () => {
  it('pii_and_annotations_blocked_while_trajectory_pending', () => {
    const result = syncPipelineState(input({ syncStatus: 'pending' }))
    expect(result.pii.state).toBe('blocked')
    expect(result.annotations.state).toBe('blocked')
    expect(result.annotations.blocked).toBe(true)
  })

  it('pii_and_annotations_blocked_while_trajectory_missing', () => {
    const result = syncPipelineState(input({ syncStatus: 'missing' }))
    expect(result.pii.state).toBe('blocked')
    expect(result.annotations.state).toBe('blocked')
    expect(result.annotations.blocked).toBe(true)
  })

  it('gating_overrides_armed_and_syncing_signals_when_trajectory_not_done', () => {
    // Even if the caller (stale UI state, race) still carries an armed/syncing
    // signal for steps 2/3, gating on step 1 wins — never surface armed/syncing
    // for a step that's supposed to be blocked.
    const result = syncPipelineState(
      input({
        syncStatus: 'pending',
        armedStep: 'pii',
        syncingStep: 'annotations',
        scan: { findings: 2 },
        syncResult: { ok: true, s3_key: 'x' },
      }),
    )
    expect(result.pii.state).toBe('blocked')
    expect(result.annotations.state).toBe('blocked')
  })
})

describe('syncPipelineState — pii (step 2)', () => {
  const done = { syncStatus: 'synced' } as const

  it('scanError_wins_over_armed_and_scan', () => {
    const result = syncPipelineState(
      input({ ...done, scanError: 'scan failed', armedStep: 'pii', scan: { findings: 1 } }),
    )
    expect(result.pii.state).toBe('error')
    expect(result.pii.reason).toBe('scan failed')
  })

  it('armed_when_no_scanError_and_no_scan_yet', () => {
    const result = syncPipelineState(input({ ...done, armedStep: 'pii' }))
    expect(result.pii.state).toBe('armed')
  })

  it('done_with_zero_findings', () => {
    const result = syncPipelineState(input({ ...done, scan: { findings: 0 } }))
    expect(result.pii.state).toBe('done')
    expect(result.pii.findings).toBe(0)
  })

  it('done_with_nonzero_findings_still_reaches_done_advisory_only', () => {
    // DEC-031 honest-gate — findings > 0 is advisory, not a block.
    const result = syncPipelineState(input({ ...done, scan: { findings: 5 } }))
    expect(result.pii.state).toBe('done')
    expect(result.pii.findings).toBe(5)
  })

  it('pending_when_nothing_armed_scanned_or_errored', () => {
    expect(syncPipelineState(input({ ...done })).pii.state).toBe('pending')
  })
})

describe('syncPipelineState — annotations (step 3)', () => {
  const done = { syncStatus: 'synced' } as const

  it('syncing_takes_priority_over_a_stale_syncResult', () => {
    const result = syncPipelineState(
      input({ ...done, syncingStep: 'annotations', syncResult: { ok: false, error: 'stale' } }),
    )
    expect(result.annotations.state).toBe('syncing')
  })

  it('ok_false_at_http_200_lands_in_error_not_stranded_in_syncing', () => {
    const result = syncPipelineState(
      input({ ...done, syncResult: { ok: false, error: 'KMS access denied' } }),
    )
    expect(result.annotations.state).toBe('error')
    expect(result.annotations.reason).toBe('KMS access denied')
  })

  it('ok_true_is_done_with_key', () => {
    const result = syncPipelineState(
      input({ ...done, syncResult: { ok: true, s3_key: 'annotations/v1/sess-1.json' } }),
    )
    expect(result.annotations.state).toBe('done')
    expect(result.annotations.key).toBe('annotations/v1/sess-1.json')
  })

  it('annotationsSynced_undefined_falls_back_to_syncResult_for_done', () => {
    // The named fallback: no persisted signal yet (pre-plan-01 payload), the
    // in-session syncAnnotations result is authoritative — matches today's
    // SyncAnnotations behavior.
    const result = syncPipelineState(
      input({ ...done, annotationsSynced: undefined, syncResult: { ok: true, s3_key: 'k' } }),
    )
    expect(result.annotations.state).toBe('done')
  })

  it('armed_when_no_syncing_result_and_armedStep_is_annotations', () => {
    const result = syncPipelineState(input({ ...done, armedStep: 'annotations' }))
    expect(result.annotations.state).toBe('armed')
  })

  it('pending_when_nothing_set', () => {
    expect(syncPipelineState(input({ ...done })).annotations.state).toBe('pending')
  })

  it('pii_findings_never_set_annotations_blocked_at_findings_zero_or_nonzero', () => {
    for (const findings of [0, 5]) {
      const result = syncPipelineState(input({ ...done, scan: { findings } }))
      expect(result.annotations.blocked).toBe(false)
      // step 3 stays reachable (not forced to 'blocked' state) regardless of findings.
      expect(result.annotations.state).not.toBe('blocked')
    }
  })
})

describe('syncPipelineState — per-step independence (not a scalar armed/phase)', () => {
  it('step_2_armed_while_step_1_done_and_step_3_still_pending', () => {
    // The whole point of the per-step (armedStep/syncingStep) input shape over
    // a single scalar `armed`/`phase`: step 2 can be mid-arm while step 1 is
    // already done and step 3 hasn't been touched yet.
    const result = syncPipelineState(input({ syncStatus: 'synced', armedStep: 'pii' }))
    expect(result.trajectory.state).toBe('done')
    expect(result.pii.state).toBe('armed')
    expect(result.annotations.state).toBe('pending')
  })

  it('step_3_syncing_while_step_2_already_done', () => {
    const result = syncPipelineState(
      input({ syncStatus: 'synced', scan: { findings: 0 }, syncingStep: 'annotations' }),
    )
    expect(result.pii.state).toBe('done')
    expect(result.annotations.state).toBe('syncing')
  })
})
