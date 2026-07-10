/** Pure derivers for the Spans tab (plan 07, Tasks 3-4/6). All functions here
 *  are pure — no I/O, no component/DOM dependencies — the (later) SpansTable
 *  renderer is a thin shell over these. Every deriver null-guards every
 *  nullable `Span` field so a hollow (all-null) span never throws — that
 *  hollow-span case is the load-bearing correctness property this file
 *  exists to satisfy (see spansTab.test.ts's all-null-span case).
 *
 *  Reuses `SPAN_TYPE_STYLES`/`TAG_CHIP_STYLES` from `theme.ts` (DEC-015) for
 *  the type swatch/label and tag chip — deliberately does NOT reuse
 *  `spantree.ts`'s `KIND_GLYPH`/`KIND_CLASS`; those are keyed by the
 *  DETAIL-side `SpanKind` ('llm'|'tool'|'general'|'system'), a distinct key
 *  space from the LIST-side `SpanType` used here. Reuses `relAge` from
 *  `sessions.ts` for `startTime` formatting, the same helper `traceExplorer.ts`'s
 *  `threadRows` already uses for its `lastActive` column.
 */

import { relAge } from './sessions'
import { SPAN_TYPE_STYLES, TAG_CHIP_STYLES } from './theme'
import type { FilterState } from './traceExplorer'
import type { Span, SpansPage, SpanType } from './types'

/** The subset of `FilterState` this tab's client-side filter reads. Spelled
 *  as `Pick<FilterState, 'query'> & { type?: SpanType | 'all' }` rather than
 *  `Pick<FilterState, 'type' | 'query'>` because `type` is not yet a member
 *  of `FilterState` at this point in the plan sequence — `Pick`'s second
 *  parameter requires `K extends keyof T`, so naming a not-yet-existent key
 *  does not compile today. Task 6 of this plan adds `type?: SpanType | 'all'`
 *  to `FilterState`; once it lands, this alias is structurally identical to
 *  `Pick<FilterState, 'type' | 'query'>` (same two fields), so every caller
 *  keeps compiling unchanged. */
export type SpansFilter = Pick<FilterState, 'query'> & { type?: SpanType | 'all' }

export interface TagChip {
  label: string
  cls: string
}

export interface SpanRow {
  sessionId: string
  spanIndex: number
  typeLabel: string
  typeSwatch: string
  name: string
  startTime: string
  input: string
  output: string
  duration: string
  cost: string
  tagChip: TagChip | null
  hasError: boolean
}

/** `1.2` -> "1.2s"; sub-second durations render as whole milliseconds
 *  ("450ms") so a fast tool call doesn't round to "0.0s". `null` -> "—". */
function fmtDuration(sec: number | null): string {
  if (sec == null) return '—'
  if (sec < 1) return `${Math.round(sec * 1000)}ms`
  return `${sec.toFixed(1)}s`
}

/** `0.0042` -> "$0.0042" (4 decimal places — span costs are often sub-cent
 *  fractions where 2 decimals would round to "$0.00"). `null` -> "—". */
function fmtCost(costUsd: number | null): string {
  return costUsd == null ? '—' : `$${costUsd.toFixed(4)}`
}

/** Row-model deriver for a single span (Spans tab table row). Every nullable
 *  `Span` field (`startTime`/`name`/`input`/`output`/`costUsd`/`tag`/`error`/
 *  `durationSec`) degrades to '—' (or a `null` chip) rather than throwing.
 *  `type` is non-nullable on `Span`, so the swatch/label always resolve from
 *  the real `SPAN_TYPE_STYLES` map. */
export function spanRow(span: Span): SpanRow {
  const style = SPAN_TYPE_STYLES[span.type]
  return {
    sessionId: span.sessionId,
    spanIndex: span.spanIndex,
    typeLabel: style.label,
    typeSwatch: style.swatch,
    name: span.name ?? '—',
    startTime: span.startTime ? relAge(span.startTime) : '—',
    input: span.input ?? '—',
    output: span.output ?? '—',
    duration: fmtDuration(span.durationSec),
    cost: fmtCost(span.costUsd),
    tagChip:
      span.tag == null
        ? null
        : { label: span.tag === 'linked' ? 'Linked' : 'Unlinked', cls: TAG_CHIP_STYLES[span.tag] },
    hasError: span.error != null,
  }
}

/** Client-side `type`/`query` filter over the CURRENT PAGE only (Contract C —
 *  the server ignores `type`/`q` entirely, DEC-010; see `fetchSpans`'s
 *  doc-comment in `api.ts`). Null-guarded against `name`/`input`/`output`
 *  (all nullable on `Span`) so a query never throws over a hollow span.
 *  `query` matching is case-insensitive substring. Empty filter (`type`
 *  unset or `'all'`, `query` empty/whitespace) passes every span through
 *  unchanged — same reference-preserving passthrough shape as
 *  `traceExplorer.ts`'s `filterRows`. */
export function filterSpansClientSide(spans: Span[], filter: SpansFilter): Span[] {
  const type = filter.type
  const q = filter.query.trim().toLowerCase()
  if ((type == null || type === 'all') && !q) return spans
  return spans.filter((span) => {
    if (type != null && type !== 'all' && span.type !== type) return false
    if (q) {
      const haystacks = [span.name, span.input, span.output].filter(
        (v): v is string => typeof v === 'string',
      )
      if (!haystacks.some((v) => v.toLowerCase().includes(q))) return false
    }
    return true
  })
}

/** Footer wording for the Spans tab — the SOLE owner of this text; no other
 *  component/deriver should duplicate it. `page` carries just the
 *  `SpansPage`-derived fields this needs: `showingFrom`/`showingTo`/`total`
 *  (all nullable per Contract C) plus `limit` (the page size, for the "K of
 *  <pageSize>" wording once a client-side filter narrows the page).
 *
 *  - Filter inactive: "Showing <showingFrom>–<showingTo> of <total>" — when
 *    `total` is null (server didn't/couldn't compute a count) the "of
 *    <total>" tail is omitted entirely, leaving "Showing <from>–<to>".
 *  - Filter active: "<matchCount> of <limit> on this page match[ · <total>
 *    total]" — the "Showing X–Y of Z" wording above is never shown in this
 *    branch; the " · <total> total" tail likewise omits when `total` is
 *    null. */
export function spansFooterLabel(
  page: Pick<SpansPage, 'showingFrom' | 'showingTo' | 'total' | 'limit'>,
  filterActive: boolean,
  matchCount: number,
): string {
  if (filterActive) {
    const totalTail = page.total == null ? '' : ` · ${page.total} total`
    return `${matchCount} of ${page.limit} on this page match${totalTail}`
  }
  const from = page.showingFrom ?? 0
  const to = page.showingTo ?? 0
  const totalTail = page.total == null ? '' : ` of ${page.total}`
  return `Showing ${from}–${to}${totalTail}`
}
