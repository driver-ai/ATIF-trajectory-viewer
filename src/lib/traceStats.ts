// ---------------------------------------------------------------------------
// Trace-level stat strip deriver (plan 05, `research/01` §3.2). Pure — no
// React, no I/O (DEC-007 discipline, carried from spantree.ts). Consumed by
// `TraceStatStrip` (Task 4), which owns the absent-value rendering rules
// (scalars → "—"; optional model/token chips omitted when null) — this module
// only computes the numbers and is careful to keep "absent" (null) distinct
// from "genuinely zero" (a real bug class in this feature — plan 01, DEC-023).
// ---------------------------------------------------------------------------

import type { Run, Step } from './types'

export interface TraceStats {
  steps: number
  turns: number
  durationSec: number | null
  tokensTotal: number | null
  tokensCached: number | null
  costUsd: number | null
  model: string | null
  errors: number
  reward: number | null
}

/**
 * Best-effort text detector (DEC-022) — NOT byte-parity with the plugin's
 * `is_error_step` (a separate Python function in another repo, plan 01). The
 * fork `Step` carries only free-text `observation` (no structured exit_code /
 * error fields), so this is deliberately weaker; once the payload carries
 * `errorCount` (Contract A), callers should prefer it and use this only as
 * the absent-`errorCount` fallback.
 */
export function isErrorStep(step: Step): boolean {
  const obs = step.observation ?? ''
  if (/\bexit(?:\s*code)?\s*[:=]?\s*[1-9]\d*\b/i.test(obs)) return true
  if (step.role === 'agent' || step.role === 'assistant' || step.spanKind === 'llm') {
    const head = obs.trimStart().slice(0, 80).toLowerCase()
    return head.startsWith('error') || head.startsWith('apierror') || head.startsWith('{"error"')
  }
  return false
}

/**
 * Trace-level summary for the stat strip. `steps`/`errors` are always-present
 * counts; every other field stays `null` when the underlying data is absent
 * (never coerced to 0) so the strip can omit the optional model/token chips
 * per the absent-value rules. `tokensTotal` sums `prompt + completion` only —
 * `cached` is tracked separately in `tokensCached`, never folded into the
 * total. `model` is the first non-null `step.model` in array order (no
 * fallback param — a tool-only run with no `step.model` anywhere yields
 * `null`).
 */
export function traceStats(run: Run, steps: Step[]): TraceStats {
  let tokensTotal: number | null = null
  let tokensCached: number | null = null
  let model: string | null = null
  let errors = 0

  for (const step of steps) {
    if (step.tokens) {
      const { prompt, completion, cached } = step.tokens
      if (prompt != null || completion != null) {
        tokensTotal = (tokensTotal ?? 0) + (prompt ?? 0) + (completion ?? 0)
      }
      if (cached != null) {
        tokensCached = (tokensCached ?? 0) + cached
      }
    }
    if (model == null && step.model != null) model = step.model
    if (isErrorStep(step)) errors++
  }

  return {
    steps: steps.length,
    turns: run.turns,
    durationSec: run.durationSec,
    tokensTotal,
    tokensCached,
    costUsd: run.costUsd ?? null,
    model,
    errors,
    reward: run.reward,
  }
}
