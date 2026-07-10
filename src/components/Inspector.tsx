import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { ChevronDown, ChevronRight, Clock, Cpu, DollarSign, Hash, Timer, Zap } from 'lucide-react'
import Markdown from './Markdown'
import CodeBlock from './CodeBlock'
import { Pill } from './ui'
import { Bubble, Divider, Field, SmartContent, prettyJson } from './stepRender'
import { SUBAGENT_PREFIX } from './SessionTranscript'
import { deriveDurations, spanKindClass, spanKindGlyph } from '../lib/spantree'
import { fmtCost, fmtSpanDuration, fmtTokens, prettyModel } from '../lib/format'
import {
  anchorFor,
  scanAnnotations,
  syncAnnotations,
  type AnnotationDoc,
  type StepAnchor,
  type StepLabel,
} from '../lib/annotations'
import type { AnnotationsSyncResult, ScanCounts } from '../lib/api'
import type { Run, Step } from '../lib/types'

// ---------------------------------------------------------------------------
// Opik-style run inspector for session runs (Task 6). Header chips summarize the
// selected span (timestamp / duration / tokens / model + run-level cost once);
// two tabs — Messages (role→bubble conversation, adapting SessionTranscript's
// idiom) and Details (Input/Output per span kind + a Metadata section). Every
// payload-v2 read is optional/guarded so pre-v2 and benchmark runs still render:
// span selection degrades to the single selected step (mapped by role), the
// finish reason surfaces only when present, and MetadataView tolerates
// empty/nested/null/non-object metadata. This component is standalone — Task 7
// wires it into TrajectoryViewer's per-run-type rail.
// ---------------------------------------------------------------------------

/** Tab enum — plan 05 adds the persisted `'feedback'` tab (session runs only). */
export type InspectorTab = 'messages' | 'details' | 'feedback'

/** Annotation surface passed in for session runs. When present, the Feedback tab
 *  and the header tags row render; the component owns no persistence — the pure
 *  doc ops + debounced save live in the caller (imperative shell). */
export interface InspectorAnnotations {
  doc: AnnotationDoc
  /** Upsert the label at a step anchor (decision-defaulting handled by the caller's pure core). */
  onUpsertLabel: (anchor: StepAnchor, patch: Partial<StepLabel>) => void
  /** Replace the run-level tag set. */
  onSetTags: (tags: string[]) => void
  /** Jump the viewer to a step by ARRAY POSITION (from the labels list). */
  onJumpToStep: (position: number) => void
}

interface InspectorProps {
  /** Full loaded steps — needed to find the selected span's immediate children. */
  steps: Step[]
  /** ARRAY POSITION of the selected span (never `step.index`). */
  activeStep: number
  /** For run-level cost/tokens in the header. */
  run: Run
  /** Annotation persistence surface — present only for session runs. Absent →
   *  the Inspector is Messages/Details only (degradation for non-session use). */
  annotations?: InspectorAnnotations
}

export function Inspector({ steps, activeStep, run, annotations }: InspectorProps): JSX.Element {
  const [tab, setTab] = useState<InspectorTab>('messages')
  const tabs: InspectorTab[] = annotations
    ? ['messages', 'details', 'feedback']
    : ['messages', 'details']
  // Position-aligned durations (approximate — see deriveDurations); indexed by
  // ARRAY POSITION, matching `activeStep`.
  const durations = useMemo(() => deriveDurations(steps), [steps])

  if (steps.length === 0) {
    return <div className="p-4 text-sm text-zinc-600">No span selected.</div>
  }

  // Clamp to a valid position defensively; the viewer keys `activeStep` by array
  // position, but a stale index shouldn't crash the inspector.
  const pos = Math.min(Math.max(0, activeStep), steps.length - 1)
  const step = steps[pos]
  const durationSec = durations[pos] ?? null

  const tok = (step.tokens?.prompt ?? 0) + (step.tokens?.completion ?? 0)
  const cached = step.tokens?.cached
  // Run-level cost only — no per-step cost exists. Shown once in the header.
  const costUsd = run.tokens?.costUsd ?? run.costUsd ?? null
  const timeLabel = fmtClockTime(step.timestamp)

  return (
    <div className="flex h-full flex-col">
      {/* Header: span summary chips (run-level cost shown once). */}
      <div className="border-b border-ink-700 px-3 py-2">
        <div className="flex flex-wrap items-center gap-2">
          {timeLabel && (
            <HeaderChip icon={<Clock size={12} />} title={step.timestamp ?? undefined}>
              {timeLabel}
            </HeaderChip>
          )}
          <HeaderChip
            icon={<Timer size={12} />}
            title="Derived duration — approximate (computed from step timestamps)"
          >
            {fmtSpanDuration(durationSec)}
          </HeaderChip>
          {tok > 0 && (
            <HeaderChip icon={<Hash size={12} />} title="prompt + completion tokens">
              {fmtTokens(tok)} tok
              {cached != null && (
                <span className="inline-flex items-center gap-0.5 text-zinc-500" title="cached prompt tokens">
                  <Zap size={11} />
                  {fmtTokens(cached)}
                </span>
              )}
            </HeaderChip>
          )}
          {step.model && (
            <HeaderChip icon={<Cpu size={12} />} title={step.model}>
              {prettyModel(step.model)}
            </HeaderChip>
          )}
          {costUsd != null && (
            <HeaderChip
              icon={<DollarSign size={12} />}
              title="run total cost"
              className="bg-emerald-500/10 text-emerald-300"
            >
              {fmtCost(costUsd)}
            </HeaderChip>
          )}
        </div>
        {/* plan-05 tags row (session runs only) — run-level tags, persisted with the doc. */}
        {annotations && <TagsRow tags={annotations.doc.tags} onSetTags={annotations.onSetTags} />}
      </div>

      {/* Tab switcher. */}
      <div className="flex border-b border-ink-700">
        {tabs.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={clsx(
              'flex-1 px-3 py-2.5 text-center text-[11px] font-medium capitalize transition-colors',
              tab === t ? 'bg-ink-800 text-white' : 'text-zinc-500 hover:text-zinc-300',
            )}
          >
            {t}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {tab === 'feedback' && annotations ? (
          <FeedbackTab steps={steps} pos={pos} run={run} annotations={annotations} />
        ) : tab === 'details' ? (
          <DetailsTab step={step} />
        ) : (
          <MessagesTab steps={steps} pos={pos} />
        )}
      </div>
    </div>
  )
}

function HeaderChip({
  icon,
  children,
  title,
  className,
}: {
  icon: React.ReactNode
  children: React.ReactNode
  title?: string
  className?: string
}) {
  return (
    <span
      title={title}
      className={clsx(
        'inline-flex items-center gap-1 rounded-md bg-ink-800 px-2 py-1 text-[11px] tabular-nums text-zinc-400',
        className,
      )}
    >
      <span className="text-zinc-500">{icon}</span>
      {children}
    </span>
  )
}

// ---------------------------------------------------------------------------
// Messages tab — the selected span's conversation as role→bubble.
// ---------------------------------------------------------------------------

function MessagesTab({ steps, pos }: { steps: Step[]; pos: number }): JSX.Element {
  const selected = steps[pos]
  // Feed selection: the selected step, plus — when it is a subagent-boundary /
  // parent (has immediate children, i.e. steps whose `parentIndex` === this
  // position) — its immediate child steps. A leaf span shows just itself.
  //
  // Degradation: pre-v2 / benchmark rows carry no `parentIndex`, so the child
  // query is empty and the feed collapses to the single selected step, which
  // renders via role→bubble (all roles styled) — so the tab still populates and
  // is never empty for a normal step.
  const feed = useMemo(() => {
    const children = steps.filter((s, i) => i !== pos && s.parentIndex === pos)
    return children.length ? [selected, ...children] : [selected]
  }, [steps, pos, selected])

  // Finish reason: rendered ONLY if `step.metadata.stop_reason` is present.
  // Plan 03 v1 does NOT emit it (it lives in `step.extra`) — forward-compatible,
  // never assumed, never a blocker.
  const stopReason = readStopReason(selected.metadata)

  if (feed.length === 0) {
    return <p className="text-sm text-zinc-600">No messages for this span.</p>
  }

  return (
    <div className="space-y-3">
      {stopReason && (
        <div className="flex items-center gap-2 text-[11px] text-zinc-500">
          <span className="uppercase tracking-wide">Finish reason</span>
          <span className="chip bg-zinc-500/15 text-zinc-300">{stopReason}</span>
        </div>
      )}
      {feed.map((s, i) => {
        const key = `${s.index}-${i}`
        if (s.role === 'system' && (s.text ?? '').startsWith(SUBAGENT_PREFIX)) {
          return <Divider key={key} label={s.text ?? ''} />
        }
        return <Bubble key={key} step={s} />
      })}
    </div>
  )
}

/** Read a `stop_reason` from curated metadata, guarding non-object metadata and
 *  non-scalar values. Returns null when absent — never throws. */
function readStopReason(metadata: unknown): string | null {
  if (typeof metadata !== 'object' || metadata === null) return null
  const v = (metadata as Record<string, unknown>).stop_reason
  return typeof v === 'string' || typeof v === 'number' ? String(v) : null
}

// ---------------------------------------------------------------------------
// Details tab — Input/Output per span kind + a Metadata section, rendered with
// the shared Field / SmartContent / prettyJson step-detail helpers.
// ---------------------------------------------------------------------------

function DetailsTab({ step }: { step: Step }): JSX.Element {
  // Span kind drives the Input/Output framing; degrade to role when spanKind is
  // absent (pre-v2 / benchmark) so a tool step still frames as Input/Output.
  const isTool = step.spanKind === 'tool' || (step.spanKind == null && step.role === 'tool')
  const hasContent = !!(step.text || step.reasoning || step.toolCalls?.length || step.observation)

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx('grid h-6 w-6 place-items-center rounded text-xs', spanKindClass(step.spanKind, step.role))}>
          {spanKindGlyph(step.spanKind, step.role)}
        </span>
        <h3 className="text-sm font-semibold capitalize text-white">{step.spanKind ?? step.role}</h3>
        <span className="text-xs text-zinc-500">step {step.index + 1}</span>
      </div>

      {step.reasoning && (
        <Field label="Reasoning" muted>
          <Markdown content={step.reasoning} className="opacity-90" />
        </Field>
      )}

      {isTool ? (
        <>
          {step.toolCalls && step.toolCalls.length > 0 && (
            <Field label="Input">
              <div className="space-y-2">
                {step.toolCalls.map((tc, i) => (
                  <div key={i}>
                    <div className="mb-1 flex items-center gap-2 text-xs uppercase tracking-wide text-zinc-500">
                      <Pill className="bg-violet-500/15 font-mono text-violet-300 normal-case">{tc.name}</Pill>
                    </div>
                    <CodeBlock content={prettyJson(tc.args)} language="json" lineNumbers={false} />
                  </div>
                ))}
              </div>
            </Field>
          )}
          {step.observation && (
            <Field label="Output" muted>
              <SmartContent text={step.observation} mono />
            </Field>
          )}
        </>
      ) : (
        <>
          {step.text && (
            <Field label="Output">
              <SmartContent text={step.text} />
            </Field>
          )}
          {step.toolCalls?.map((tc, i) => (
            <div key={i}>
              <div className="mb-1 flex items-center gap-2 text-xs uppercase tracking-wide text-zinc-500">
                Tool call
                <Pill className="bg-violet-500/15 font-mono text-violet-300 normal-case">{tc.name}</Pill>
              </div>
              <CodeBlock content={prettyJson(tc.args)} language="json" lineNumbers={false} />
            </div>
          ))}
          {step.observation && (
            <Field label="Observation" muted>
              <SmartContent text={step.observation} mono />
            </Field>
          )}
        </>
      )}

      {!hasContent && <p className="text-sm text-zinc-600">No content for this span.</p>}

      <MetadataView metadata={step.metadata} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// MetadataView — collapsible YAML-ish key/value view of curated `step.metadata`.
// Edge-case-hardened (AC): renders nothing for empty `{}` or non-object
// metadata; nested objects recurse; null values show `—`; nothing throws.
// ---------------------------------------------------------------------------

export function MetadataView({ metadata }: { metadata: unknown }): JSX.Element | null {
  // useState first so the hook count is stable across the early returns below.
  const [open, setOpen] = useState(true)

  // Non-object metadata (string / number / null / array) → skip the section.
  if (typeof metadata !== 'object' || metadata === null || Array.isArray(metadata)) return null
  const entries = Object.entries(metadata as Record<string, unknown>)
  // Empty `{}` → omit the whole section.
  if (entries.length === 0) return null

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="mb-1 flex w-full items-center gap-1.5 text-xs uppercase tracking-wide text-zinc-500 transition-colors hover:text-zinc-300"
      >
        {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
        Metadata
        <span className="ml-1 normal-case text-zinc-600">({entries.length})</span>
      </button>
      {open && (
        <div className="rounded-lg border border-ink-700 bg-ink-950 p-3 text-[12.5px] leading-relaxed">
          <div className="space-y-0.5">
            {entries.map(([k, v]) => (
              <div key={k} className="flex gap-1.5">
                <span className="shrink-0 font-mono text-zinc-500">{k}:</span>
                <MetaValue v={v} />
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** Recursive metadata value. Guards `typeof === 'object' && !== null` before
 *  recursing; arrays JSON-stringify; null → `—`; primitives stringify. */
function MetaValue({ v }: { v: unknown }): JSX.Element {
  if (v === null) return <span className="text-zinc-600">—</span>
  if (Array.isArray(v)) return <span className="break-all font-mono text-zinc-300">{JSON.stringify(v)}</span>
  if (typeof v === 'object') {
    const entries = Object.entries(v as Record<string, unknown>)
    if (entries.length === 0) return <span className="font-mono text-zinc-600">{'{}'}</span>
    return (
      <div className="mt-0.5 min-w-0 space-y-0.5 border-l border-ink-700 pl-2.5">
        {entries.map(([ck, cv]) => (
          <div key={ck} className="flex gap-1.5">
            <span className="shrink-0 font-mono text-zinc-500">{ck}:</span>
            <MetaValue v={cv} />
          </div>
        ))}
      </div>
    )
  }
  return <span className="break-all font-mono text-zinc-300">{String(v)}</span>
}

/** Time-of-day label from an ISO timestamp; raw string when unparseable; null
 *  when absent (so the header chip is omitted). */
function fmtClockTime(ts: string | null | undefined): string | null {
  if (!ts) return null
  const ms = Date.parse(ts)
  if (Number.isNaN(ms)) return ts
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

// ---------------------------------------------------------------------------
// Feedback tab — persisted human-review labels for session runs. Editing keys on
// the stable anchor (trajId, stepId) via annotations.onUpsertLabel; the pure doc
// core stamps a default decision and preserves author/createdAt (G2/G3). Null-
// stepId spans (subagent boundary markers) are not labelable (DEC-028).
// ---------------------------------------------------------------------------

const DECISIONS = ['correct', 'incorrect', 'unsure'] as const

const DECISION_STYLES: Record<StepLabel['decision'], string> = {
  correct: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
  incorrect: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30',
  unsure: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30',
}

function sameAnchor(a: StepAnchor, b: StepAnchor): boolean {
  return a.trajId === b.trajId && a.stepId === b.stepId
}

function FeedbackTab({
  steps,
  pos,
  run,
  annotations,
}: {
  steps: Step[]
  pos: number
  run: Run
  annotations: InspectorAnnotations
}): JSX.Element {
  const step = steps[pos]
  const labelable = step.stepId != null // DEC-028 — never label null-stepId markers
  const anchor = anchorFor(step)
  const cur = annotations.doc.stepLabels.find((l) => sameAnchor(l.anchor, anchor))

  return (
    <div className="space-y-4">
      <div>
        <div className="mb-1 text-xs uppercase tracking-wide text-zinc-500">Label step #{step.index + 1}</div>
        {labelable ? (
          <>
            <div className="grid grid-cols-3 gap-2">
              {DECISIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => annotations.onUpsertLabel(anchor, { decision: d })}
                  className={clsx(
                    'rounded-lg px-2 py-2 text-xs font-medium capitalize ring-1 transition-colors',
                    cur?.decision === d ? DECISION_STYLES[d] : 'text-zinc-400 ring-ink-700 hover:bg-ink-800',
                  )}
                >
                  {d}
                </button>
              ))}
            </div>
            {/* Remount per anchor (key) so the note draft never bleeds across steps. */}
            <NoteEditor
              key={`${anchor.trajId}:${anchor.stepId}`}
              initial={cur?.note ?? ''}
              onSave={(note) => annotations.onUpsertLabel(anchor, { note })}
            />
          </>
        ) : (
          <p className="text-sm text-zinc-600">This span isn’t labelable (no stable step id).</p>
        )}
      </div>

      <div>
        <div className="mb-2 text-xs uppercase tracking-wide text-zinc-500">
          Labels ({annotations.doc.stepLabels.length})
        </div>
        <div className="space-y-2">
          {annotations.doc.stepLabels.length === 0 && <p className="text-sm text-zinc-600">No labels yet.</p>}
          {annotations.doc.stepLabels.map((l, i) => {
            const p = steps.findIndex((s) => sameAnchor(anchorFor(s), l.anchor))
            return (
              <button
                key={i}
                type="button"
                onClick={() => { if (p >= 0) annotations.onJumpToStep(p) }}
                className="block w-full rounded-lg border border-ink-700 p-2 text-left hover:bg-ink-800/40"
              >
                <div className="flex items-center gap-2">
                  <span className={clsx('chip capitalize', DECISION_STYLES[l.decision])}>{l.decision}</span>
                  <span className="text-xs text-zinc-500">{p >= 0 ? `step ${steps[p].index + 1}` : 'step —'}</span>
                </div>
                {l.note && <p className="mt-1 text-xs text-zinc-400">{l.note}</p>}
              </button>
            )
          })}
        </div>
      </div>

      <SyncAnnotations run={run} doc={annotations.doc} />
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sync annotations to S3 — the Feedback-tab egress action (capture-viewer
// DEC-013/DEC-032/DEC-033). Deliberately SEPARATE from the trajectory gate modal:
// annotations upload as a sibling object next to the already-synced trajectory.
// Two-step confirm — the note-PII scan counts are fetched BEFORE any egress
// (DEC-031) and shown with the standing honest-gate caveat; the upload runs only
// on explicit confirm, via the exported dispatchers (the primitives stay pinned to
// lib/annotations.ts — G4). Disabled unless the trajectory itself is synced (no
// orphan annotation objects); re-arms after edits since the ledger row is
// last-write-wins.
// ---------------------------------------------------------------------------

/** Per-status copy for why the action is disabled (capture-viewer DEC-034). */
const SYNC_DISABLED_COPY: Record<'pending' | 'missing', string> = {
  pending: 'Sync the trajectory first',
  missing:
    'Trajectory artifact missing — annotations stay local until it re-syncs',
}

/** Signature over the HUMAN-AUTHORED content only (decisions/notes/tags + anchors)
 *  — deliberately NOT author/createdAt/updatedAt/version, which the server stamps.
 *  The debounced save (600ms) re-stamps the doc with fresh timestamps; keying the
 *  re-arm on the full doc would treat that spurious re-stamp as an edit and yank an
 *  open confirm dialog to idle mid-flow. Content-only means only a real edit re-arms. */
function contentSignature(doc: AnnotationDoc): string {
  return JSON.stringify({
    s: doc.stepLabels.map((l) => [l.anchor.trajId, l.anchor.stepId, l.decision, l.note ?? '']),
    r: doc.runLabels.map((l) => [l.decision, l.note ?? '']),
    t: doc.tags,
  })
}

type SyncPhase = 'idle' | 'confirming' | 'syncing' | 'done'

function SyncAnnotations({ run, doc }: { run: Run; doc: AnnotationDoc }): JSX.Element | null {
  const sessionId = run.sessionId
  const [phase, setPhase] = useState<SyncPhase>('idle')
  const [counts, setCounts] = useState<ScanCounts | null>(null)
  const [result, setResult] = useState<AnnotationsSyncResult | null>(null)
  const [error, setError] = useState<string | null>(null)
  const sig = contentSignature(doc)

  // Re-arm after a real content edit (an LWW re-sync is then expected), but never
  // interrupt an open confirm or an in-flight sync — only a completed result
  // returns to idle. Content-only `sig` already ignores the debounced save's
  // timestamp re-stamp; this guard additionally protects the rare case of editing
  // while the confirm dialog is open.
  useEffect(() => {
    setPhase((p) => (p === 'done' ? 'idle' : p))
    setError(null)
  }, [sig])

  // Only session runs reach the Feedback tab, but guard the id defensively.
  if (sessionId == null) return null

  const synced = run.syncStatus === 'synced'

  const beginConfirm = async () => {
    setError(null)
    try {
      const c = await scanAnnotations(sessionId)
      setCounts(c)
      setPhase('confirming')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'scan failed')
    }
  }

  const confirmSync = async () => {
    setPhase('syncing')
    setError(null)
    try {
      setResult(await syncAnnotations(sessionId))
      setPhase('done')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'sync failed')
      setPhase('idle')
    }
  }

  return (
    <div className="border-t border-ink-700 pt-4">
      <div className="mb-2 text-xs uppercase tracking-wide text-zinc-500">Sync annotations</div>

      {!synced ? (
        <p className="text-sm text-zinc-600">
          {run.syncStatus === 'missing'
            ? SYNC_DISABLED_COPY.missing
            : SYNC_DISABLED_COPY.pending}
        </p>
      ) : phase === 'confirming' && counts ? (
        <div className="space-y-3">
          <ScanCountsView counts={counts} />
          <p className="text-xs text-amber-300/90">
            Heads up: the scan does <strong>not</strong> detect names / usernames or
            home-directory paths. Labels deliberately carry the git author name for
            attribution.
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className="btn-ghost justify-center" onClick={() => setPhase('idle')}>
              Cancel
            </button>
            <button type="button" className="btn-primary justify-center" onClick={confirmSync}>
              Confirm sync
            </button>
          </div>
        </div>
      ) : phase === 'syncing' ? (
        <button type="button" className="btn-primary w-full justify-center" disabled>
          Syncing…
        </button>
      ) : phase === 'done' && result ? (
        <SyncResultView result={result} onResync={beginConfirm} />
      ) : (
        <>
          <button type="button" className="btn-primary w-full justify-center" onClick={beginConfirm}>
            Sync annotations to S3
          </button>
          {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}
        </>
      )}
    </div>
  )
}

/** Counts-only note-PII disclosure shown before the confirm (capture-viewer
 *  DEC-031) — never snippets or locations, only by-type totals. */
function ScanCountsView({ counts }: { counts: ScanCounts }): JSX.Element {
  const entries = Object.entries(counts.by_type)
  return (
    <div>
      <div className="mb-1 text-xs text-zinc-500">Pre-sync scan of notes &amp; tags:</div>
      {entries.length === 0 ? (
        <p className="text-sm text-zinc-400">No detectable PII patterns in notes or tags.</p>
      ) : (
        <ul className="space-y-1">
          {entries.map(([type, n]) => (
            <li key={type} className="flex items-center justify-between text-sm">
              <span className="text-zinc-300">{type}</span>
              <span className="text-zinc-500">{n}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

/** Result state — key tail + etag on success (noop when the sha was unchanged),
 *  an actionable error otherwise; both offer a re-run. */
function SyncResultView({
  result,
  onResync,
}: {
  result: AnnotationsSyncResult
  onResync: () => void
}): JSX.Element {
  if (!result.ok) {
    return (
      <div className="space-y-2">
        <p className="text-xs text-rose-300">Sync failed: {result.error ?? 'unknown error'}</p>
        <button type="button" className="btn-primary w-full justify-center" onClick={onResync}>
          Retry
        </button>
      </div>
    )
  }
  const keyTail = result.s3_key ? result.s3_key.split('/').slice(-2).join('/') : null
  return (
    <div className="space-y-1 text-xs">
      <p className="text-emerald-300">
        {result.noop ? 'Already up to date — no changes to sync.' : 'Annotations synced ✓'}
      </p>
      {keyTail && <p className="font-mono text-zinc-500">…/{keyTail}</p>}
      {result.etag && <p className="font-mono text-zinc-500">etag {result.etag}</p>}
    </div>
  )
}

/** Note draft, local to the editor; remounted per anchor by the caller's `key` so
 *  a draft can't carry across steps. Save flushes through onUpsertLabel (which
 *  stamps a default decision when the label is new). */
function NoteEditor({ initial, onSave }: { initial: string; onSave: (note: string) => void }): JSX.Element {
  const [draft, setDraft] = useState(initial)
  return (
    <div className="mt-3">
      <div className="mb-1 text-xs uppercase tracking-wide text-zinc-500">Note</div>
      <textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        rows={3}
        placeholder="Why is this step right/wrong?"
        className="w-full resize-none rounded-lg border border-ink-700 bg-ink-950 p-2 text-sm text-zinc-200 outline-none focus:border-accent"
      />
      <button type="button" className="btn-primary mt-2 w-full justify-center" onClick={() => onSave(draft)}>
        Save note
      </button>
    </div>
  )
}

/** Run-level tags row in the Inspector header (session runs only). Add via Enter,
 *  remove via the chip ×; de-duplicated; persisted with the annotation doc. */
function TagsRow({ tags, onSetTags }: { tags: string[]; onSetTags: (tags: string[]) => void }): JSX.Element {
  const [draft, setDraft] = useState('')
  const add = () => {
    const t = draft.trim()
    if (t && !tags.includes(t)) onSetTags([...tags, t])
    setDraft('')
  }
  return (
    <div className="mt-2 flex flex-wrap items-center gap-1.5">
      {tags.map((t) => (
        <span
          key={t}
          className="inline-flex items-center gap-1 rounded-md bg-ink-800 px-2 py-0.5 text-[11px] text-zinc-300"
        >
          {t}
          <button
            type="button"
            onClick={() => onSetTags(tags.filter((x) => x !== t))}
            className="text-zinc-500 transition-colors hover:text-zinc-200"
            title="Remove tag"
          >
            ×
          </button>
        </span>
      ))}
      <input
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
        placeholder="add tag…"
        className="w-24 rounded-md border border-ink-700 bg-ink-950 px-2 py-0.5 text-[11px] text-zinc-200 outline-none placeholder:text-zinc-600 focus:border-accent"
      />
    </div>
  )
}

export default Inspector
