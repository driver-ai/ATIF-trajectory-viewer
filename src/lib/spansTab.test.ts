import { describe, it, expect } from 'vitest'
import { relAge } from './sessions'
import { SPAN_TYPE_STYLES, TAG_CHIP_STYLES } from './theme'
import type { Span, SpanType, SpansPage } from './types'
import { filterSpansClientSide, spanRow, spansFooterLabel } from './spansTab'
import type { SpansFilter } from './spansTab'

// ---------------------------------------------------------------------------
// Pure derivers for the Spans tab (plan 07, Tasks 3-4/6). TDD red half — this
// file is written before spansTab.ts exists (Task 4), so it fails red on the
// missing module first. Fixture builders follow the repo-wide convention
// (type-widening helpers carrying only the fields each assertion exercises —
// see traceExplorer.test.ts / sessions.test.ts).
// ---------------------------------------------------------------------------

/** Fixture builder: a fully-populated span; overrides null out individual
 *  fields per-test. */
function span(overrides: Partial<Span> = {}): Span {
  return {
    sessionId: 's1',
    spanIndex: 0,
    startTime: '2026-07-10T10:00:00Z',
    input: 'run the test suite',
    output: 'all tests passed',
    error: null,
    name: 'run_tests',
    type: 'tool',
    durationSec: 1.2,
    costUsd: 0.0042,
    tag: 'linked',
    ...overrides,
  }
}

/** The hollow all-null span: every NULLABLE `Span` field is null. `sessionId`/
 *  `spanIndex`/`type` are non-nullable on `Span` and so keep real values. This
 *  is the load-bearing case that drives null-guarding across every deriver. */
function hollowSpan(type: SpanType = 'general'): Span {
  return span({
    startTime: null,
    input: null,
    output: null,
    error: null,
    name: null,
    durationSec: null,
    costUsd: null,
    tag: null,
    type,
  })
}

describe('spanRow', () => {
  it('all_four_span_types_map_to_the_real_theme_swatch_and_label', () => {
    const types: SpanType[] = ['llm_call', 'tool', 'subagent', 'general']
    for (const type of types) {
      const row = spanRow(span({ type }))
      expect(row.typeSwatch).toBe(SPAN_TYPE_STYLES[type].swatch)
      expect(row.typeLabel).toBe(SPAN_TYPE_STYLES[type].label)
    }
    // Sanity: the real map really does label 'general' as "General".
    expect(SPAN_TYPE_STYLES.general.label).toBe('General')
  })

  it('tag_chip_uses_the_real_TAG_CHIP_STYLES_for_linked_and_unlinked_none_when_null', () => {
    const linked = spanRow(span({ tag: 'linked' }))
    expect(linked.tagChip).toEqual({ label: 'Linked', cls: TAG_CHIP_STYLES.linked })

    const unlinked = spanRow(span({ tag: 'unlinked' }))
    expect(unlinked.tagChip).toEqual({ label: 'Unlinked', cls: TAG_CHIP_STYLES.unlinked })

    const none = spanRow(span({ tag: null }))
    expect(none.tagChip).toBeNull()
  })

  it('error_chip_only_when_error_present', () => {
    expect(spanRow(span({ error: 'tool reported failure' })).hasError).toBe(true)
    expect(spanRow(span({ error: null })).hasError).toBe(false)
  })

  it('cost_dash_when_null_else_formatted_from_costUsd', () => {
    expect(spanRow(span({ costUsd: null })).cost).toBe('—')
    expect(spanRow(span({ costUsd: 0.0042 })).cost).toBe('$0.0042')
  })

  it('startTime_uses_relAge_when_present_dash_when_null', () => {
    const iso = new Date(Date.now() - 5 * 60_000).toISOString()
    expect(spanRow(span({ startTime: iso })).startTime).toBe(relAge(iso))
    expect(spanRow(span({ startTime: null })).startTime).toBe('—')
  })

  it('name_input_output_pass_through_when_present_dash_when_null', () => {
    const full = spanRow(span({ name: 'run_tests', input: 'in', output: 'out' }))
    expect(full.name).toBe('run_tests')
    expect(full.input).toBe('in')
    expect(full.output).toBe('out')

    const empty = spanRow(span({ name: null, input: null, output: null }))
    expect(empty.name).toBe('—')
    expect(empty.input).toBe('—')
    expect(empty.output).toBe('—')
  })

  it('duration_dash_when_null', () => {
    expect(spanRow(span({ durationSec: null })).duration).toBe('—')
    expect(spanRow(span({ durationSec: 2.3 })).duration).not.toBe('—')
  })

  it('all_null_span_never_throws_and_every_column_dashes_no_chip', () => {
    expect(() => spanRow(hollowSpan())).not.toThrow()
    const row = spanRow(hollowSpan())
    expect(row.name).toBe('—')
    expect(row.startTime).toBe('—')
    expect(row.input).toBe('—')
    expect(row.output).toBe('—')
    expect(row.duration).toBe('—')
    expect(row.cost).toBe('—')
    expect(row.tagChip).toBeNull()
    expect(row.hasError).toBe(false)
    // Type is non-nullable, so the swatch/label still resolve from the real map.
    expect(row.typeLabel).toBe(SPAN_TYPE_STYLES.general.label)
  })
})

describe('filterSpansClientSide', () => {
  const noFilter: SpansFilter = { type: 'all', query: '' }

  it('filters_by_type', () => {
    const spans = [
      span({ spanIndex: 0, type: 'llm_call', name: 'chat completion' }),
      span({ spanIndex: 1, type: 'tool', name: 'run_tests' }),
      span({ spanIndex: 2, type: 'subagent', name: 'delegate' }),
    ]
    expect(filterSpansClientSide(spans, { ...noFilter, type: 'tool' }).map((s) => s.spanIndex)).toEqual([1])
    expect(filterSpansClientSide(spans, { ...noFilter, type: 'subagent' }).map((s) => s.spanIndex)).toEqual([2])
    expect(filterSpansClientSide(spans, noFilter).map((s) => s.spanIndex)).toEqual([0, 1, 2])
  })

  it('filters_by_case_insensitive_query_over_nullable_input_output_name_without_throwing', () => {
    const spans = [
      span({ spanIndex: 0, name: null, input: 'FIX login bug', output: null }),
      span({ spanIndex: 1, name: 'add export button', input: null, output: null }),
      span({ spanIndex: 2, name: null, input: null, output: 'export complete' }),
    ]
    expect(() => filterSpansClientSide(spans, { ...noFilter, query: 'export' })).not.toThrow()
    expect(filterSpansClientSide(spans, { ...noFilter, query: 'export' }).map((s) => s.spanIndex)).toEqual([1, 2])
    expect(filterSpansClientSide(spans, { ...noFilter, query: 'LOGIN' }).map((s) => s.spanIndex)).toEqual([0])
  })

  it('empty_filter_type_unset_or_all_and_empty_query_passes_every_span_through_unchanged', () => {
    const spans = [span({ spanIndex: 0 }), span({ spanIndex: 1, type: 'llm_call' })]
    expect(filterSpansClientSide(spans, { type: 'all', query: '' })).toEqual(spans)
    expect(filterSpansClientSide(spans, { query: '' })).toEqual(spans)
  })

  it('page_has_rows_but_zero_match_returns_an_empty_array_not_a_throw', () => {
    const spans = [span({ spanIndex: 0, name: 'alpha' }), span({ spanIndex: 1, name: 'beta' })]
    expect(() => filterSpansClientSide(spans, { ...noFilter, query: 'no-such-match-zzz' })).not.toThrow()
    expect(filterSpansClientSide(spans, { ...noFilter, query: 'no-such-match-zzz' })).toEqual([])
  })
})

describe('spansFooterLabel', () => {
  type FooterPage = Pick<SpansPage, 'showingFrom' | 'showingTo' | 'total' | 'limit'>

  it('filter_inactive_shows_showing_range_of_total', () => {
    const page: FooterPage = { showingFrom: 1, showingTo: 10, total: 128, limit: 10 }
    expect(spansFooterLabel(page, false, 0)).toBe('Showing 1–10 of 128')
  })

  it('filter_inactive_total_null_omits_the_total_tail', () => {
    const page: FooterPage = { showingFrom: 1, showingTo: 10, total: null, limit: 10 }
    expect(spansFooterLabel(page, false, 0)).toBe('Showing 1–10')
  })

  it('filter_active_shows_match_count_of_page_size_and_total_hides_the_showing_form', () => {
    const page: FooterPage = { showingFrom: 1, showingTo: 10, total: 128, limit: 10 }
    const label = spansFooterLabel(page, true, 3)
    expect(label).toBe('3 of 10 on this page match · 128 total')
    expect(label).not.toMatch(/Showing/)
  })

  it('filter_active_total_null_omits_the_total_tail', () => {
    const page: FooterPage = { showingFrom: 1, showingTo: 10, total: null, limit: 10 }
    expect(spansFooterLabel(page, true, 3)).toBe('3 of 10 on this page match')
  })
})
