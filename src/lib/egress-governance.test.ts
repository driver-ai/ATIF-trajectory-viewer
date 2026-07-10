import { describe, it, expect } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

// Structural egress governance: `postSync` is the app's only way to trigger an
// upload, and the gate modal's confirm handler must be its only caller. This
// test scans every non-test module under src/ and pins the set of files that
// reference `postSync` to exactly { api.ts (the definition), GateModal.tsx }.
// Test files (*.test.ts / *.test.tsx) are excluded — api.test.ts legitimately
// exercises the client.

const SRC_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    return entry.isDirectory() ? walk(full) : [full]
  })
}

describe('egress governance', () => {
  it('postSync_referenced_by_exactly_one_non_test_module', () => {
    const sources = walk(SRC_DIR).filter(
      (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
    )
    expect(sources.length).toBeGreaterThan(0)

    const referencing = sources
      .filter((f) => /\bpostSync\b/.test(fs.readFileSync(f, 'utf8')))
      .map((f) => path.relative(SRC_DIR, f))
      .sort()

    // api.ts defines postSync; GateModal.tsx (the confirm handler) is the one
    // and only module allowed to call it.
    expect(referencing).toEqual(['components/GateModal.tsx', 'lib/api.ts'])
  })

  it('annotations_egress_referenced_by_exactly_one_module', () => {
    const sources = walk(SRC_DIR).filter(
      (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
    )
    expect(sources.length).toBeGreaterThan(0)

    const referencing = sources
      .filter((f) =>
        /\b(fetchAnnotations|postAnnotations)\b/.test(fs.readFileSync(f, 'utf8')),
      )
      .map((f) => path.relative(SRC_DIR, f))
      .sort()

    // annotations.ts defines both egress primitives; its public dispatchers
    // (loadAnnotations/saveAnnotations) are the only surface consumers touch, so
    // no other module may reference the raw fetch/post primitives.
    expect(referencing).toEqual(['lib/annotations.ts'])
  })

  it('annotations_sync_egress_referenced_by_exactly_one_module', () => {
    const sources = walk(SRC_DIR).filter(
      (f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f),
    )
    expect(sources.length).toBeGreaterThan(0)

    // A SEPARATE pin for the plan-06 sync primitives (capture-viewer DEC-033, G4):
    // `\bpostAnnotations\b` above does NOT match `postAnnotationsSync` (no word
    // boundary before `Sync`), so these need their own it-block — do not widen the
    // existing regex.
    const referencing = sources
      .filter((f) =>
        /\b(postAnnotationsSync|fetchAnnotationsScan)\b/.test(
          fs.readFileSync(f, 'utf8'),
        ),
      )
      .map((f) => path.relative(SRC_DIR, f))
      .sort()

    // annotations.ts defines both sync/scan egress primitives; the exported
    // dispatchers (syncAnnotations/scanAnnotations) are the only surface the
    // Feedback-tab action touches, so no other module references the primitives.
    expect(referencing).toEqual(['lib/annotations.ts'])
  })
})
