import { describe, it, expect, vi, afterEach } from 'vitest'
import type { Step } from './types'
import { ApiError } from './api'
import type { AnnotationDoc, StepAnchor, StepLabel } from './annotations'
import { anchorFor, upsertStepLabel, loadAnnotations } from './annotations'

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Fixture builder: steps carry only the fields each assertion exercises. */
function step(fields: Partial<Step>): Step {
  return { index: 0, role: 'agent', ...fields } as Step
}

/** Empty annotation doc for a session; tests seed stepLabels as needed. */
function doc(stepLabels: StepLabel[] = []): AnnotationDoc {
  return { version: 1, sessionId: 'sess-1', stepLabels, runLabels: [], tags: [] }
}

describe('anchorFor', () => {
  it('anchorFor_uses_stepId', () => {
    // Real payload-v2 identity: (trajId, stepId) carried through.
    expect(anchorFor(step({ trajId: 't-1', stepId: 42, index: 7 }))).toEqual({
      trajId: 't-1',
      stepId: 42,
    })

    // stepId null → falls back to step.index; trajId absent → null.
    expect(anchorFor(step({ stepId: null, index: 3 }))).toEqual({
      trajId: null,
      stepId: 3,
    })

    // Two distinct null-stepId steps (different index) → DISTINCT anchors.
    const a = anchorFor(step({ trajId: 't-1', stepId: null, index: 3 }))
    const b = anchorFor(step({ trajId: 't-1', stepId: null, index: 4 }))
    expect(a.stepId).not.toBe(b.stepId)
    expect(a.stepId).toBe(3)
    expect(b.stepId).toBe(4)

    // trajId is carried, and null when step.trajId is absent.
    expect(anchorFor(step({ trajId: 't-9', stepId: 1 })).trajId).toBe('t-9')
    expect(anchorFor(step({ stepId: 1 })).trajId).toBeNull()
  })
})

describe('upsertStepLabel', () => {
  it('upsertStepLabel_by_anchor', () => {
    const a1: StepAnchor = { trajId: 't-1', stepId: 1 }
    const a2: StepAnchor = { trajId: 't-1', stepId: 2 }
    const seeded = doc([
      { anchor: a1, decision: 'correct', note: 'first' },
      { anchor: a2, decision: 'incorrect', note: 'second' },
    ])

    // Upsert at an existing anchor REPLACES that label (merges the patch) — keyed
    // by anchor equality, not by list position; count unchanged.
    const updated = upsertStepLabel(seeded, a1, { note: 'first-edited' })
    expect(updated.stepLabels).toHaveLength(2)
    const l1 = updated.stepLabels.find(
      (l) => l.anchor.trajId === 't-1' && l.anchor.stepId === 1,
    )
    expect(l1?.note).toBe('first-edited')
    // The other label at a2 is untouched.
    const l2 = updated.stepLabels.find(
      (l) => l.anchor.trajId === 't-1' && l.anchor.stepId === 2,
    )
    expect(l2?.note).toBe('second')
    expect(l2?.decision).toBe('incorrect')

    // Upsert at a NEW anchor appends.
    const a3: StepAnchor = { trajId: 't-1', stepId: 3 }
    const appended = upsertStepLabel(updated, a3, { decision: 'unsure', note: 'third' })
    expect(appended.stepLabels).toHaveLength(3)
    expect(
      appended.stepLabels.find((l) => l.anchor.stepId === 3)?.note,
    ).toBe('third')

    // Pure: original doc not mutated.
    expect(seeded.stepLabels).toHaveLength(2)
    expect(seeded.stepLabels[0].note).toBe('first')
  })

  it('upsertStepLabel_defaults_decision', () => {
    const a: StepAnchor = { trajId: 't-1', stepId: 1 }
    // A note-only patch (no decision) on a NEW label stamps decision = "unsure".
    const updated = upsertStepLabel(doc(), a, { note: 'just a note' })
    const l = updated.stepLabels.find((x) => x.anchor.stepId === 1)
    expect(l?.decision).toBe('unsure')
    expect(l?.note).toBe('just a note')
    // Every label in the returned doc has a decision.
    expect(updated.stepLabels.every((x) => x.decision != null)).toBe(true)
  })

  it('upsertStepLabel_preserves_author_createdAt', () => {
    const a: StepAnchor = { trajId: 't-1', stepId: 1 }
    const seeded = doc([
      { anchor: a, decision: 'correct', author: 'alice', createdAt: 'T0', note: 'orig' },
    ])

    // Upsert a note change WITHOUT author/createdAt in the patch → keep them.
    const kept = upsertStepLabel(seeded, a, { note: 'edited' })
    const l = kept.stepLabels.find((x) => x.anchor.stepId === 1)
    expect(l?.author).toBe('alice')
    expect(l?.createdAt).toBe('T0')
    expect(l?.note).toBe('edited')

    // A brand-new label created via upsert (no author) has author === undefined
    // (server fills it later).
    const fresh = upsertStepLabel(doc(), { trajId: 't-1', stepId: 9 }, { note: 'new' })
    const nl = fresh.stepLabels.find((x) => x.anchor.stepId === 9)
    expect(nl?.author).toBeUndefined()
    expect(nl?.createdAt).toBeUndefined()

    // If a patch DOES supply author/createdAt, they win (client-authoritative round-trip).
    const overridden = upsertStepLabel(seeded, a, { author: 'bob', createdAt: 'T5' })
    const ol = overridden.stepLabels.find((x) => x.anchor.stepId === 1)
    expect(ol?.author).toBe('bob')
    expect(ol?.createdAt).toBe('T5')
  })
})

describe('loadAnnotations', () => {
  it('loadAnnotations_backend', async () => {
    // Session run → backend GET parsed straight into an AnnotationDoc (mocked
    // fetch, same idiom as api.test.ts). The server-stamped attribution
    // (author/createdAt) round-trips untouched.
    const stored: AnnotationDoc = {
      version: 1,
      sessionId: 'sess-1',
      stepLabels: [
        {
          anchor: { trajId: 't-1', stepId: 1 },
          decision: 'correct',
          author: 'alice',
          createdAt: 'T0',
          updatedAt: 'T1',
        },
      ],
      runLabels: [],
      tags: ['reviewed'],
    }
    const getOk = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response(JSON.stringify(stored), { status: 200 })
    })
    vi.stubGlobal('fetch', getOk)

    await expect(loadAnnotations('sess-1')).resolves.toEqual(stored)
    expect(getOk).toHaveBeenCalledTimes(1)
    expect(getOk.mock.calls[0][0]).toBe('/api/sessions/sess-1/annotations')
  })

  it('loadAnnotations_degrades_on_failure', async () => {
    // Empty default doc the loader must synthesize when the backend can't serve.
    const empty: AnnotationDoc = {
      version: 1,
      sessionId: 'sess-x',
      stepLabels: [],
      runLabels: [],
      tags: [],
    }

    // (a) 404 (unknown session) → empty default doc; labeling still works. No throw.
    const notFound = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response('no such session', { status: 404 })
    })
    vi.stubGlobal('fetch', notFound)
    await expect(loadAnnotations('sess-x')).resolves.toEqual(empty)

    // (b) Network reject (dead backend — fetch itself rejects) → empty default doc. No throw.
    const dead = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      throw new TypeError('fetch failed')
    })
    vi.stubGlobal('fetch', dead)
    await expect(loadAnnotations('sess-x')).resolves.toEqual(empty)

    // (c) 500 (unreadable doc / real server error) → SURFACES (rejects). It must
    // NOT be swallowed into the empty doc.
    const boom = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response('boom', { status: 500 })
    })
    vi.stubGlobal('fetch', boom)
    const err = await loadAnnotations('sess-x').catch((e: unknown) => e)
    expect(err).toBeInstanceOf(ApiError)
    expect((err as ApiError).status).toBe(500)
  })
})
