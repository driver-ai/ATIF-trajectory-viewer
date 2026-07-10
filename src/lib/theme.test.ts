import { describe, it, expect } from 'vitest'
import type { LabelDecision } from './types'
import type { BadgeState, SpanType, SyncStatus } from './theme'
import { DECISION_STYLES, SPAN_TYPE_STYLES, SYNC_BADGE_STYLES, syncBadgeState } from './theme'

describe('syncBadgeState', () => {
  const SYNC_STATUSES: (SyncStatus | undefined)[] = ['synced', 'pending', 'missing', undefined]
  const ANNOTATIONS_SYNCED: (boolean | undefined)[] = [true, false, undefined]

  // Full 12-combo matrix (4 syncStatus x 3 annotationsSynced). Contract:
  // annotationsSynced === true DOMINATES — always 'annotations', regardless of
  // syncStatus. Otherwise, 'synced' only when syncStatus === 'synced'; every
  // other syncStatus (including missing/pending/undefined/garbage) is 'local'.
  const EXPECTED: Record<string, BadgeState> = {
    'synced|true': 'annotations',
    'pending|true': 'annotations',
    'missing|true': 'annotations',
    'undefined|true': 'annotations',
    'synced|false': 'synced',
    'pending|false': 'local',
    'missing|false': 'local',
    'undefined|false': 'local',
    'synced|undefined': 'synced',
    'pending|undefined': 'local',
    'missing|undefined': 'local',
    'undefined|undefined': 'local',
  }

  it('syncBadgeState_full_matrix', () => {
    for (const syncStatus of SYNC_STATUSES) {
      for (const annotationsSynced of ANNOTATIONS_SYNCED) {
        const key = `${syncStatus}|${annotationsSynced}`
        expect(syncBadgeState(syncStatus, annotationsSynced)).toBe(EXPECTED[key])
      }
    }
  })

  it('syncBadgeState_annotationsSynced_dominates', () => {
    // annotationsSynced=true wins even over non-synced/incomplete syncStatus.
    expect(syncBadgeState('missing', true)).toBe('annotations')
    expect(syncBadgeState('pending', true)).toBe('annotations')
  })

  it('syncBadgeState_synced_without_annotations', () => {
    expect(syncBadgeState('synced', false)).toBe('synced')
    expect(syncBadgeState('synced', undefined)).toBe('synced')
  })

  it('syncBadgeState_both_undefined_is_local', () => {
    expect(syncBadgeState(undefined, undefined)).toBe('local')
  })

  it('syncBadgeState_garbage_syncStatus_falls_through_to_local', () => {
    // Unknown/garbage syncStatus values (e.g. a stale backend enum) must not
    // throw — they fall through to the 'local' default, same as 'missing'.
    const garbage = 'not-a-real-status' as SyncStatus
    expect(syncBadgeState(garbage, undefined)).toBe('local')
    expect(syncBadgeState(garbage, false)).toBe('local')
    // ...unless annotationsSynced dominance still applies.
    expect(syncBadgeState(garbage, true)).toBe('annotations')
  })
})

describe('SPAN_TYPE_STYLES', () => {
  it('has_all_SpanType_keys', () => {
    const kinds: SpanType[] = ['llm_call', 'tool', 'subagent', 'general']
    for (const k of kinds) {
      expect(SPAN_TYPE_STYLES[k]).toBeDefined()
      // DEC-015: list-side span styles are objects (swatch class + label), not bare strings.
      expect(SPAN_TYPE_STYLES[k].label.length).toBeGreaterThan(0)
      expect(SPAN_TYPE_STYLES[k].swatch.length).toBeGreaterThan(0)
    }
  })
})

describe('DECISION_STYLES', () => {
  it('has_all_LabelDecision_keys', () => {
    const decisions: LabelDecision[] = ['correct', 'incorrect', 'unsure']
    for (const d of decisions) {
      expect(DECISION_STYLES[d]).toBeDefined()
      expect(typeof DECISION_STYLES[d]).toBe('string')
      expect(DECISION_STYLES[d].length).toBeGreaterThan(0)
    }
  })
})

describe('SYNC_BADGE_STYLES', () => {
  it('has_all_BadgeState_keys', () => {
    const states: BadgeState[] = ['local', 'synced', 'annotations']
    for (const s of states) {
      expect(SYNC_BADGE_STYLES[s]).toBeDefined()
      // Contract E: 3-state badge carries glyph + label + cls (object), not a bare string.
      expect(SYNC_BADGE_STYLES[s].label.length).toBeGreaterThan(0)
      expect(SYNC_BADGE_STYLES[s].cls.length).toBeGreaterThan(0)
      expect(SYNC_BADGE_STYLES[s].glyph.length).toBeGreaterThan(0)
    }
  })
})
