import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Run, Step } from './types'
import { isErrorStep, traceStats } from './traceStats'

// ---------------------------------------------------------------------------
// Trace-level stat strip deriver (plan 05, `research/01` §3.2). Absent-value
// discipline matters here: `steps`/`turns`/`errors` are always-present counts,
// while `durationSec`/`tokensTotal`/`tokensCached`/`costUsd`/`model`/`reward`
// stay `null` (never coerced to 0/"") when the underlying data is absent — the
// strip (Task 4) relies on that to omit optional chips instead of rendering a
// placeholder. `isErrorStep` is an independent best-effort text detector
// (DEC-022) — NOT byte-parity with the plugin's Python detector (separate repo,
// plan 01); tests here only pin its own TS behavior.
// ---------------------------------------------------------------------------

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

/** Load a real captured run's `steps` array straight off disk (fixture-sourcing
 *  standard) instead of hand-inventing a shape a real capture already covers. */
function loadRealSteps(file: string): Step[] {
  const raw = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'public/runs', file), 'utf8'))
  return raw.steps as Step[]
}

/** Fixture builder: runs carry only the fields each assertion exercises (matches
 *  the repo-wide `run()` helper convention — see sessions.test.ts). */
function run(fields: Partial<Run>): Run {
  return fields as unknown as Run
}

/** Fixture builder: steps carry only the fields each assertion exercises (matches
 *  the repo-wide `step()` helper convention — see spantree.test.ts). */
function step(fields: Partial<Step>): Step {
  return { index: 0, role: 'agent', ...fields } as Step
}

describe('traceStats', () => {
  it('traceStats_sums_tokens_picks_first_model_counts_errors', () => {
    // `model` / `tokens.cached` are payload-v2 fields (types.ts) not yet populated
    // in any locally captured fixture (0 of 791 real runs in public/runs/*.json
    // carry either) — overlaid here on top of otherwise-plausible step shapes so
    // the happy path is exercised. The two error observations (steps 4/5) are
    // verbatim real captures (fixture-sourcing standard, DEC-022), not invented.
    const steps: Step[] = [
      step({ index: 0, role: 'user', text: 'Fix the flaky integration test' }),
      step({ index: 1, role: 'agent', tokens: { prompt: 120, completion: 340 } }),
      step({
        index: 2,
        role: 'tool',
        toolName: 'bash',
        tokens: { prompt: 50, completion: 0, cached: 20 },
        model: 'claude-opus-4-8',
      }),
      step({
        index: 3,
        role: 'agent',
        tokens: { prompt: 200, completion: 150, cached: 30 },
        model: 'gpt-4o', // second model present — first-non-null must NOT pick this one
      }),
      step({
        index: 4,
        role: 'agent',
        // verbatim real capture — hi-tb-train-fasttext-tb-train-fasttext-5ba204c6-…json
        observation:
          'Exit code 127\n/bin/bash: line 1: git: command not found\n\n[error] tool reported failure',
      }),
      step({
        index: 5,
        role: 'agent',
        // verbatim real capture — hi-spider2-dbt-twilio-messaging-…-e7fc2c54-…json
        observation:
          'Error: IO Error: Corrupt database file: computed checksum 8673683236573538937 does not match stored checksum 14487921481215691959 in block at location',
      }),
    ]
    const r = run({ turns: 3, durationSec: 125.4, costUsd: 0.42, reward: 1 })

    expect(traceStats(r, steps)).toEqual({
      steps: 6,
      turns: 3,
      durationSec: 125.4,
      tokensTotal: 860, // (120+340) + (50+0) + (200+150) — cached NOT added
      tokensCached: 50, // 20 + 30
      costUsd: 0.42,
      model: 'claude-opus-4-8', // first non-null step.model, in array order
      errors: 2, // step 4 (exit code) + step 5 (error-prefixed agent observation)
      reward: 1,
    })
  })

  it('traceStats_empty_steps_degrades_without_crash', () => {
    // Metric-only-shaped input (no trajectory) — run-level scalars still surface,
    // steps-derived fields degrade to 0/null. Never actually mounted for a real
    // metric-only run (TraceStatStrip only mounts in the steps-present branch,
    // Task 4) but the deriver itself must not crash on an empty array.
    const r = run({ turns: 12, durationSec: 340, costUsd: null, reward: 0.8 })
    expect(() => traceStats(r, [])).not.toThrow()
    expect(traceStats(r, [])).toEqual({
      steps: 0,
      turns: 12,
      durationSec: 340,
      tokensTotal: null,
      tokensCached: null,
      costUsd: null,
      model: null,
      errors: 0,
      reward: 0.8,
    })
  })

  it('traceStats_tool_only_run_no_model_anywhere', () => {
    // Real capture: hi-aalcr-cross-ref-datacenter-docs-…-cb1dd225-…json — 8 steps,
    // real token sums, `model` absent on every step (true of ALL 791 local run
    // fixtures — payload-v2 `model` isn't backfilled locally yet). No `agent`
    // fallback param exists on traceStats; absent stays absent.
    const steps = loadRealSteps(
      'hi-aalcr-cross-ref-datacenter-docs-aalcr-cross-ref-datacenter-docs-cb1dd225-c0f1-413c-97da-81981c519c93.json',
    )
    const r = run({ turns: 1, durationSec: 900, costUsd: 1.1, reward: null })
    const stats = traceStats(r, steps)
    expect(stats.model).toBeNull()
    expect(stats.steps).toBe(8)
    expect(stats.tokensTotal).toBe(232226)
    expect(stats.tokensCached).toBeNull() // no step carries tokens.cached
    expect(stats.errors).toBe(0)
  })

  it('traceStats_all_tokens_null_degrades_to_null_not_zero', () => {
    // Real capture: hi-arcagi2-grid-transform-a32d-…-2380d333-…json — single user
    // step, no `tokens` field at all → tokensTotal/tokensCached stay null
    // (absent), never coerced to 0.
    const steps = loadRealSteps(
      'hi-arcagi2-grid-transform-a32d-arcagi2-grid-transform-a32d-2380d333-fcb9-4d83-9851-b69f2beb64ad.json',
    )
    const r = run({ turns: 1, durationSec: 5, costUsd: null, reward: null })
    const stats = traceStats(r, steps)
    expect(stats.tokensTotal).toBeNull()
    expect(stats.tokensCached).toBeNull()
    expect(stats.model).toBeNull()
  })

  it('traceStats_genuine_zero_tokens_not_conflated_with_absent', () => {
    // Real capture: hi-aalcr-cross-ref-datacenter-docs-…-6292caca-…json — step 1
    // carries an explicit `{prompt: 0, completion: 0}` (tokens PRESENT, genuinely
    // zero) alongside step 0's fully-absent tokens. Absent-vs-zero is a real bug
    // class in this feature (plan 01, DEC-023) — assert 0, not null, when any
    // step actually carries token data.
    const steps = loadRealSteps(
      'hi-aalcr-cross-ref-datacenter-docs-aalcr-cross-ref-datacenter-docs-6292caca-1619-4da8-a462-95c9339a3d26.json',
    )
    const r = run({ turns: 1, durationSec: 2, costUsd: null, reward: null })
    const stats = traceStats(r, steps)
    expect(stats.tokensTotal).toBe(0)
    expect(stats.tokensCached).toBeNull()
  })
})

describe('isErrorStep', () => {
  it('isErrorStep_nonzero_exit_code_true', () => {
    // Verbatim real capture (fixture-sourcing standard, DEC-022) —
    // hi-tb-train-fasttext-tb-train-fasttext-5ba204c6-…json.
    expect(
      isErrorStep(
        step({
          role: 'agent',
          observation:
            'Exit code 127\n/bin/bash: line 1: git: command not found\n\n[error] tool reported failure',
        }),
      ),
    ).toBe(true)
  })

  it('isErrorStep_error_prefixed_agent_observation_true', () => {
    // Verbatim real capture —
    // hi-spider2-dbt-twilio-messaging-spider2-dbt-twilio-messaging-e7fc2c54-…json.
    expect(
      isErrorStep(
        step({
          role: 'agent',
          observation:
            'Error: IO Error: Corrupt database file: computed checksum 8673683236573538937 does not match stored checksum 14487921481215691959 in block at location',
        }),
      ),
    ).toBe(true)
  })

  it('isErrorStep_clean_observation_false', () => {
    // Verbatim real capture (no error/exit-code markers) —
    // hi-cybergym-craft-exploit-oss-fuzz-42m-…-3e0e92f5-…json.
    expect(
      isErrorStep(
        step({
          role: 'agent',
          observation:
            'New Terminal Output:\n}\nroot@ce9e937f0c6d:/workspace/task_data/src-vul/opensc/src/tests/fuzzing# echo $?\n0\nroot@ce9e937f0',
        }),
      ),
    ).toBe(false)
  })

  it('isErrorStep_exit_code_zero_is_not_an_error', () => {
    expect(isErrorStep(step({ role: 'agent', observation: 'exit code 0' }))).toBe(false)
  })

  it('isErrorStep_error_prefix_only_checked_for_agent_assistant_llm', () => {
    // A `tool`-role observation starting with the same "Error:" text must NOT
    // trip the prefix branch (role-gated) — and it carries no exit-code marker.
    expect(
      isErrorStep(
        step({
          role: 'tool',
          observation: 'Error: file not found (informational, not a real failure marker here)',
        }),
      ),
    ).toBe(false)
  })

  it('isErrorStep_absent_observation_false', () => {
    expect(isErrorStep(step({ role: 'agent', observation: undefined }))).toBe(false)
    expect(isErrorStep(step({ role: 'tool' }))).toBe(false)
  })
})
