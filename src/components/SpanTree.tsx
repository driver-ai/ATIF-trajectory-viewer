import { useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import {
  buildSpanTree,
  filterSpanTree,
  isTurnBoundary,
  spanKindClass,
  spanKindGlyph,
  spanRowMarks,
  stepTitle,
  type SpanNode,
} from '../lib/spantree'
import { fmtSpanDuration, fmtTokens, prettyModel } from '../lib/format'
import { SUBAGENT_PREFIX } from './SessionTranscript'
import { SPAN_MARK_STYLES } from '../lib/theme'
import type { LabelDecision, Step } from '../lib/types'

// ---------------------------------------------------------------------------
// Recursive span-tree pane for the run inspector. Renders the v2 hierarchy as
// collapsible rows and degrades to a flat list when hierarchy fields are absent.
// Purely presentational — all tree/duration/search logic lives in spantree.ts
// (DEC-007); this component only maps that pure output to dark-theme rows,
// carrying over the flat timeline's label-dot + AFT/tool/mutation chips.
// ---------------------------------------------------------------------------

const LABEL_DOT: Record<LabelDecision, string> = {
  correct: 'bg-emerald-400',
  incorrect: 'bg-rose-400',
  unsure: 'bg-amber-400',
}

/** A subagent-boundary marker step renders as a divider (matching
 *  SessionTranscript). In v2 payloads the boundary is encoded by nesting, so
 *  these markers only appear in flat pre-v2 payloads — the degradation cue. */
function isSubagentBoundary(step: Step): boolean {
  return (step.text ?? '').startsWith(SUBAGENT_PREFIX)
}

interface SpanTreeProps {
  steps: Step[]
  /** Active step, keyed by ARRAY POSITION (not `step.index`). */
  activeStep: number
  /** Called with the selected node's ARRAY POSITION (not `step.index`). */
  onSelect: (position: number) => void
  /** Optional overlays carried over from the flat timeline (wired in Task 5/7);
   *  when absent, the AFT chip / label-dot simply don't render. */
  aftSteps?: Set<number>
  /** Per-step label-dot lookup. The caller keys it however it stores labels —
   *  session runs by the stable anchor `(trajId, stepId)`, the legacy rail by
   *  flat `step.index` — so this component stays presentational and agnostic. */
  labelDot?: (step: Step) => LabelDecision | undefined
}

export default function SpanTree({
  steps,
  activeStep,
  onSelect,
  aftSteps,
  labelDot,
}: SpanTreeProps): JSX.Element {
  const [query, setQuery] = useState('')
  const [collapsed, setCollapsed] = useState<Set<number>>(() => new Set())
  // Bring the active row into view when `activeStep` changes (e.g. Transport
  // playback advances it). No-ops when the active row is collapsed / filtered
  // out of the visible tree (ref is then null).
  const activeRowRef = useRef<HTMLDivElement | null>(null)
  useEffect(() => {
    activeRowRef.current?.scrollIntoView({ block: 'nearest' })
  }, [activeStep])

  const tree = useMemo(() => buildSpanTree(steps), [steps])
  const visible = useMemo(() => filterSpanTree(tree, query), [tree, query])
  // Map each node back to its ARRAY POSITION in `steps` via step identity
  // (filterSpanTree preserves the original `step` reference on every retained /
  // ancestor node). Positions — not `step.index` (which diverges on capped
  // payloads) — key both selection and the active-row highlight.
  const posByStep = useMemo(() => {
    const m = new Map<Step, number>()
    steps.forEach((s, i) => m.set(s, i))
    return m
  }, [steps])

  const toggle = (pos: number) =>
    setCollapsed((prev) => {
      const next = new Set(prev)
      if (next.has(pos)) next.delete(pos)
      else next.add(pos)
      return next
    })

  function renderNode(node: SpanNode, depth: number): JSX.Element {
    const step = node.step
    const pos = posByStep.get(step) ?? step.index
    const hasChildren = node.children.length > 0
    const isCollapsed = collapsed.has(pos)

    // Flat pre-v2 fallback: boundary markers become dividers.
    if (isSubagentBoundary(step)) {
      return (
        <li key={pos} className="py-1" style={{ paddingLeft: depth * 14 + 8 }}>
          <div className="flex items-center gap-2">
            <span className="h-px flex-1 bg-ink-700" />
            <span className="min-w-0 shrink truncate font-mono text-[10px] text-zinc-500">{step.text}</span>
            <span className="h-px flex-1 bg-ink-700" />
          </div>
        </li>
      )
    }

    const dec = labelDot?.(step)
    const tok = (step.tokens?.prompt ?? 0) + (step.tokens?.completion ?? 0)
    const cached = step.tokens?.cached
    // Row-level marks (plan 05, Task 8) — unlinked/labeled/error, plus the
    // turn-separator boundary rule. Position-based (flat `steps` order), not
    // tree-sibling order — a turn boundary follows conversational flow, not
    // nesting depth.
    const marks = spanRowMarks(node, labelDot ?? (() => undefined))
    const prevStep = pos > 0 ? steps[pos - 1] : undefined
    const turnBoundary = isTurnBoundary(step, prevStep)

    const row = (
      <li key={pos}>
        <div
          ref={pos === activeStep ? activeRowRef : undefined}
          className="flex items-stretch"
          style={{ paddingLeft: depth * 14 }}
        >
          {hasChildren ? (
            <button
              type="button"
              onClick={() => toggle(pos)}
              className="grid w-5 shrink-0 place-items-center text-zinc-500 hover:text-zinc-200"
              title={isCollapsed ? 'Expand' : 'Collapse'}
            >
              {isCollapsed ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
            </button>
          ) : (
            <span className="w-5 shrink-0" />
          )}
          <button
            type="button"
            onClick={() => onSelect(pos)}
            className={clsx(
              'flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-1.5 text-left text-sm transition-colors',
              pos === activeStep ? 'bg-ink-800 ring-1 ring-accent/40' : 'hover:bg-ink-800/50',
            )}
          >
            <span
              className={clsx(
                'mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded text-[11px]',
                spanKindClass(step.spanKind, step.role),
              )}
            >
              {spanKindGlyph(step.spanKind, step.role)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="flex flex-wrap items-center gap-1.5">
                <span className="text-xs text-zinc-500">#{step.index + 1}</span>
                {step.edits?.length ? (
                  <span className="chip bg-emerald-500/15 text-emerald-300" title="environment change">▦</span>
                ) : step.toolCalls?.length ? (
                  <span className="chip bg-violet-500/15 text-violet-300">tool</span>
                ) : null}
                {step.mutations?.length ? (
                  <span className="chip bg-accent/15 text-accent" title="artifact change">±{step.mutations.length}</span>
                ) : null}
                {marks.unlinked ? (
                  <span
                    className={clsx('chip', SPAN_MARK_STYLES.unlinked.cls)}
                    title="no parent tool-call link — surfaced at root"
                  >
                    {SPAN_MARK_STYLES.unlinked.label}
                  </span>
                ) : null}
                {aftSteps?.has(step.index) ? (
                  <span className="chip bg-rose-500/20 text-rose-300" title="AFT-flagged failure step">AFT</span>
                ) : null}
                {step.model ? (
                  <span className="chip bg-zinc-500/15 text-zinc-400" title={step.model}>{prettyModel(step.model)}</span>
                ) : null}
                {tok > 0 ? (
                  <span className="text-[10px] tabular-nums text-zinc-600" title="prompt + completion tokens">
                    {fmtTokens(tok)} tok
                  </span>
                ) : null}
                {cached != null ? (
                  <span className="text-[10px] tabular-nums text-zinc-600" title="cached prompt tokens">
                    ⚡{fmtTokens(cached)}
                  </span>
                ) : null}
                <span
                  className="ml-auto shrink-0 font-mono text-[10px] tabular-nums text-zinc-600"
                  title="derived duration (approximate — from step timestamps)"
                >
                  {fmtSpanDuration(node.durationSec)}
                </span>
                {/* Extends the existing decision-colored dot — gated on
                    `marks.labeled` (the injected label lookup), not a second dot. */}
                {marks.labeled && dec ? <span className={clsx('h-2 w-2 rounded-full', LABEL_DOT[dec])} /> : null}
                <span
                  className={clsx('shrink-0 text-[11px]', marks.error ? SPAN_MARK_STYLES.error.cls : SPAN_MARK_STYLES.ok.cls)}
                  title={marks.error ? 'error step' : 'ok'}
                >
                  {marks.error ? SPAN_MARK_STYLES.error.glyph : SPAN_MARK_STYLES.ok.glyph}
                </span>
              </span>
              <span className="block truncate text-zinc-200">{stepTitle(step)}</span>
            </span>
          </button>
        </div>
        {hasChildren && !isCollapsed && <ul>{node.children.map((c) => renderNode(c, depth + 1))}</ul>}
      </li>
    )

    // Turn-separator boundary (plan 05, Task 8) — a new turn opens on the
    // first `user` step after a non-user predecessor. Rendered as a sibling
    // divider `<li>` immediately before the row, same visual idiom as the
    // existing subagent-boundary divider above.
    if (turnBoundary) {
      return (
        <>
          <li key={`${pos}-turn`} className="py-1" style={{ paddingLeft: depth * 14 + 8 }}>
            <div className="flex items-center gap-2">
              <span className={clsx('h-px flex-1', SPAN_MARK_STYLES.boundary.cls)} />
              <span className="shrink-0 font-mono text-[10px] text-zinc-600">turn</span>
              <span className={clsx('h-px flex-1', SPAN_MARK_STYLES.boundary.cls)} />
            </div>
          </li>
          {row}
        </>
      )
    }
    return row
  }

  return (
    <div className="flex h-full flex-col">
      <div className="p-2">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Filter spans…"
          className="w-full rounded-lg border border-ink-700 bg-ink-950 px-2.5 py-1.5 text-sm text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-accent"
        />
      </div>
      <div className="flex-1 overflow-y-auto px-1 pb-3">
        {steps.length === 0 ? (
          <p className="px-2 py-3 text-xs text-zinc-600">No steps.</p>
        ) : visible.length === 0 ? (
          <p className="px-2 py-3 text-xs text-zinc-600">No spans match “{query}”.</p>
        ) : (
          <ul className="space-y-0.5">{visible.map((n) => renderNode(n, 0))}</ul>
        )}
      </div>
    </div>
  )
}
