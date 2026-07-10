import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import clsx from 'clsx'
import { Panel, PanelGroup, PanelResizeHandle, type ImperativePanelHandle } from 'react-resizable-panels'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { PageHeader } from '../components/Layout'
import { Loading, Pill, StatCell, StatusBadge } from '../components/ui'
import GradePanel from '../components/GradePanel'
import Markdown from '../components/Markdown'
import EnvironmentStage from '../components/EnvironmentStage'
import SpanTree from '../components/SpanTree'
import Inspector from '../components/Inspector'
import AgentGraphPanel from '../components/AgentGraphPanel'
import { sessionRuns } from '../lib/sessions'
import { stepTitle } from '../lib/spantree'
import CodeBlock from '../components/CodeBlock'
import { ArcGridView, tryParseArcGrids } from '../components/ArcGrid'
import AftPanel from '../components/AftPanel'
import type { AftReport } from '../lib/aft'
import { FORMAT_LABELS, ROLE_STYLES, fmtDuration, fmtReward, fmtTokens, prettyModel } from '../lib/format'
import { useDatasetStore, useLookups, useRunSteps } from '../lib/dataset'
import {
  anchorFor,
  loadAnnotations,
  saveAnnotations,
  upsertStepLabel,
  type AnnotationDoc,
  type StepAnchor,
  type StepLabel,
} from '../lib/annotations'
import type { HumanLabel, LabelDecision, Mutation, Run, Step } from '../lib/types'

const MUT_STYLES: Record<Mutation['kind'], string> = {
  file: 'bg-sky-500/15 text-sky-300',
  spreadsheet: 'bg-emerald-500/15 text-emerald-300',
  document: 'bg-violet-500/15 text-violet-300',
  git: 'bg-amber-500/15 text-amber-300',
  command: 'bg-zinc-500/15 text-zinc-300',
  answer: 'bg-rose-500/15 text-rose-300',
  other: 'bg-zinc-500/15 text-zinc-300',
}

/** Run-wide artifact-change view: every state-changing step, grouped & jumpable. */
function RunArtifacts({
  run,
  activeStep,
  onJump,
}: {
  run: Run
  activeStep: number
  onJump: (i: number) => void
}) {
  const changeSteps = run.steps.filter((s) => s.mutations && s.mutations.length > 0)
  const total = changeSteps.reduce((n, s) => n + (s.mutations?.length ?? 0), 0)

  if (changeSteps.length === 0) {
    return (
      <p className="rounded-lg border border-dashed border-ink-700 px-3 py-6 text-center text-sm text-zinc-600">
        This run made no detected artifact changes (no file/sheet/doc/git/answer writes).
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-ink-700 bg-ink-950 p-3 text-sm text-zinc-400">
        <span className="text-zinc-200">{total}</span> change{total !== 1 ? 's' : ''} across{' '}
        <span className="text-zinc-200">{changeSteps.length}</span> step{changeSteps.length !== 1 ? 's' : ''}.
      </div>

      {run.artifacts && run.artifacts.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs uppercase tracking-wide text-zinc-500">Artifacts touched</div>
          <div className="space-y-1">
            {run.artifacts.map((a) => (
              <code key={a} className="block truncate rounded bg-ink-800 px-2 py-1 font-mono text-[11px] text-zinc-300">
                {a}
              </code>
            ))}
          </div>
        </div>
      )}

      <div>
        <div className="mb-1.5 text-xs uppercase tracking-wide text-zinc-500">Change timeline</div>
        <div className="space-y-3">
          {changeSteps.map((s) => (
            <div key={s.index}>
              <button
                onClick={() => onJump(s.index)}
                className={clsx(
                  'mb-1.5 flex w-full items-center gap-2 rounded px-1.5 py-1 text-left text-xs transition-colors',
                  s.index === activeStep ? 'text-accent' : 'text-zinc-500 hover:text-zinc-300',
                )}
              >
                <span className="font-medium">step {s.index + 1}</span>
                <span className="h-px flex-1 bg-ink-700" />
                <span>{s.mutations!.length} change{s.mutations!.length !== 1 ? 's' : ''}</span>
              </button>
              <MutationList mutations={s.mutations!} />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}

function MutationList({ mutations }: { mutations: Mutation[] }) {
  return (
    <div className="space-y-2">
      {mutations.map((m, i) => (
        <div key={i} className="overflow-hidden rounded-lg border border-ink-700">
          <div className="flex items-center gap-2 bg-ink-800 px-3 py-2">
            <span className={clsx('chip capitalize', MUT_STYLES[m.kind])}>{m.kind}</span>
            <span className="truncate text-sm text-zinc-200">{m.summary}</span>
            <code className="ml-auto shrink-0 font-mono text-[11px] text-violet-300">{m.tool}</code>
          </div>
          {m.target && (
            <div className="border-t border-ink-800 px-3 py-1.5">
              <code className="font-mono text-[11px] text-zinc-500">{m.target}</code>
            </div>
          )}
          {m.detail && (
            <div className="max-h-72 overflow-auto border-t border-ink-800 bg-ink-950 px-3 py-2">
              {m.kind === 'answer' || m.kind === 'document' ? (
                <Markdown content={m.detail} />
              ) : (
                <pre className="whitespace-pre-wrap text-[12px] text-zinc-400">{m.detail}</pre>
              )}
            </div>
          )}
        </div>
      ))}
    </div>
  )
}

const ROLE_GLYPH: Record<string, string> = {
  user: '👤',
  agent: '✦',
  assistant: '✦',
  system: '⚙',
  tool: '↩',
}

const DECISION_STYLES: Record<LabelDecision, string> = {
  correct: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
  incorrect: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30',
  unsure: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30',
}

export default function TrajectoryViewer() {
  const { taskId, runId } = useParams()
  const { data, error } = useDatasetStore()
  const lk = useLookups(data)

  // Trajectories are externalized to public/runs/<id>.json and lazy-loaded the
  // first time a run opens (inline for uploaded & tour runs).
  const runForSteps = data?.runs.find((x) => x.id === runId)
  const { steps: loadedSteps, verifierLog, agentGraph, error: stepsError } = useRunSteps(runForSteps)

  // Deep-link a step via ?step=N (used by the guided tour and shareable links).
  const [searchParams] = useSearchParams()
  const stepParam = searchParams.get('step')
  const [activeStep, setActiveStep] = useState(() => {
    const n = Number(stepParam)
    return stepParam != null && Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0
  })
  useEffect(() => {
    if (stepParam == null) return
    const n = Number(stepParam)
    if (Number.isFinite(n) && n >= 0) setActiveStep(Math.floor(n))
  }, [stepParam])
  const [panel, setPanel] = useState<'step' | 'artifacts' | 'analysis' | 'aft' | 'labels' | 'inspector'>('step')
  const [aftSteps, setAftSteps] = useState<Set<number>>(new Set())
  const [labels, setLabels] = useState<HumanLabel[]>([])
  const [noteDraft, setNoteDraft] = useState('')
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1) // steps per second
  // The film Transport is now a mode (default off → tree-primary). When on, the
  // playback bar renders above the panes; the span tree stays the navigator.
  const [transportMode, setTransportMode] = useState(false)
  const timelineRef = useRef<ImperativePanelHandle>(null)
  const [timelineCollapsed, setTimelineCollapsed] = useState(false)
  const toggleTimeline = () => {
    const p = timelineRef.current
    if (!p) return
    p.isCollapsed() ? p.expand() : p.collapse()
  }

  const stepLabel = useMemo(() => labels.find((l) => l.stepIndex === activeStep), [labels, activeStep])
  const stepCount = loadedSteps.length

  // --- session-run annotations (backend-persisted; DEC-025/027) -------------
  // Backed by plan 03's /api/sessions/<id>/annotations. The pure doc ops live in
  // annotations.ts (functional core); this component is the imperative shell —
  // it loads on run open, debounces saves, and binds every save to the session
  // id captured at edit time so a queued write for run A never lands on run B.
  const [doc, setDoc] = useState<AnnotationDoc | null>(null)
  const saveTimer = useRef<number | null>(null)
  const pendingFlush = useRef<(() => void) | null>(null)
  const isSessionRun = runForSteps?.sessionId != null

  const scheduleSave = useCallback((sid: string, nextDoc: AnnotationDoc) => {
    if (saveTimer.current != null) clearTimeout(saveTimer.current)
    const flush = () => {
      saveTimer.current = null
      pendingFlush.current = null
      // `sid`/`nextDoc` are bound here at edit time — the debounced write targets
      // the run being edited even if it fires after a run switch (bleed fix).
      saveAnnotations(sid, nextDoc)
        .then((stored) => setDoc((cur) => (cur && cur.sessionId === sid ? stored : cur)))
        .catch(() => {
          /* transient backend failure — keep local edits, don't clobber the UI */
        })
    }
    pendingFlush.current = flush
    saveTimer.current = window.setTimeout(flush, 600)
  }, [])

  // Load a session run's annotations on open; reset immediately on run change so
  // the previous run's labels never bleed into a new run. On switch, flush any
  // pending debounced save first (bound to the OLD session id).
  useEffect(() => {
    setDoc(null)
    let cancelled = false
    if (runId && isSessionRun) {
      loadAnnotations(runId).then((d) => { if (!cancelled) setDoc(d) })
    }
    return () => {
      cancelled = true
      if (saveTimer.current != null) { clearTimeout(saveTimer.current); saveTimer.current = null }
      if (pendingFlush.current) { pendingFlush.current(); pendingFlush.current = null }
    }
  }, [runId, isSessionRun])

  // Reset to the start when a different trajectory opens.
  useEffect(() => {
    setActiveStep(0)
    setPlaying(false)
  }, [runId])

  // Prev/Next session navigation (J/K) over the newest-first session-run order —
  // the same order the Sessions list/threads show. Session runs only; J = older
  // (down the list), K = newer (up). Ignored while typing in a field.
  const navigate = useNavigate()
  const navList = useMemo(() => sessionRuns(data), [data])
  useEffect(() => {
    if (!isSessionRun) return
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'j' && e.key !== 'k') return
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const el = e.target as HTMLElement | null
      if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.isContentEditable)) return
      const idx = navList.findIndex((r) => r.id === runId)
      if (idx < 0) return
      const target = navList[e.key === 'j' ? idx + 1 : idx - 1]
      if (!target) return
      e.preventDefault()
      navigate(`/tasks/${target.taskId}/runs/${target.id}`)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [isSessionRun, navList, runId, navigate])

  const handleAftReport = useCallback((r: AftReport | null) => {
    const s = new Set<number>()
    if (r) {
      if (r.outcome.step_where_lost != null) s.add(r.outcome.step_where_lost)
      for (const m of r.failure_modes) for (const i of m.step_indices ?? []) s.add(i)
    }
    setAftSteps(s)
  }, [])

  // Film playback: advance one step per tick while playing.
  useEffect(() => {
    if (!playing) return
    if (activeStep >= stepCount - 1) {
      setPlaying(false)
      return
    }
    const id = setTimeout(() => setActiveStep((s) => Math.min(s + 1, stepCount - 1)), 1000 / speed)
    return () => clearTimeout(id)
  }, [playing, activeStep, speed, stepCount])

  if (error) return <div className="p-8 text-rose-400">Failed to load dataset: {error}</div>
  if (!data || !lk) return <Loading />
  const task = lk.task(taskId!)
  const run = lk.run(runId!)
  if (!task || !run) return <div className="p-8 text-zinc-400">Run not found.</div>
  const agent = lk.agent(run.agentId)

  // The trajectory for this run is still being fetched from public/runs/<id>.json.
  if (run.stepCount > 0 && loadedSteps.length === 0) {
    if (stepsError)
      return <div className="p-8 text-rose-400">Failed to load trajectory: {stepsError}</div>
    return <Loading />
  }
  // The run object the viewer renders, with its (lazy-loaded) steps populated.
  // agentGraph is merged on EXPLICITLY (G1) — it arrives in the /runs detail
  // (DEC-023), not on the dataset.json run; plan 05's graph panel reads
  // `erun.agentGraph`, so it must ride the run, not stay a useRunSteps sibling.
  const erun: Run = { ...run, steps: loadedSteps, agentGraph }

  // Metric-only runs ship aggregate numbers but no trajectory.
  if (erun.steps.length === 0) {
    return (
      <>
        <PageHeader
          title={agent ? prettyModel(agent.model) : run.agentId}
          subtitle={`${task.title} · ${run.stepCount} steps · reward ${fmtReward(run.reward)}`}
          actions={
            <>
              <Pill>{FORMAT_LABELS[run.format]}</Pill>
              <StatusBadge status={run.status} />
              <Link to={`/tasks/${task.id}`} className="btn-ghost">← Task</Link>
            </>
          }
        />
        <div className="p-8">
          <div className="card p-6 text-sm text-zinc-400">
            <p>
              This run is <span className="text-zinc-200">metrics-only</span> — the source exported
              aggregate results without a step-by-step trajectory.
            </p>
            <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-4">
              <StatCell label="Reward" value={fmtReward(run.reward)} />
              <StatCell label="Steps" value={run.stepCount} />
              <StatCell label="Prompt tok" value={fmtTokens(run.tokens?.prompt)} />
              <StatCell label="Completion tok" value={fmtTokens(run.tokens?.completion)} />
            </div>
          </div>
        </div>
      </>
    )
  }

  const step = erun.steps[Math.min(activeStep, erun.steps.length - 1)]

  // Right-rail matrix by run type: session runs get the Opik Inspector alone —
  // the persisted Feedback tab lives INSIDE it (plan 05), replacing plan 04's
  // transitional Label/Note tab so there is exactly one feedback surface.
  // Benchmark/non-session runs keep the legacy Step/Reward/Changes/AFT/Label rail
  // untouched. DEC-009 (AFT hidden for sessions) holds — AFT stays out of the
  // session tab set.
  const isSession = run.sessionId != null
  const railTabs: [typeof panel, string][] = isSession
    ? [['inspector', 'Inspector']]
    : [
        ['step', 'Step'],
        ['analysis', 'Reward & Verifier log'],
        ['artifacts', `Changes${run.artifacts?.length ? ` (${run.artifacts.length})` : ''}`],
        ['aft', 'AFT'],
        ['labels', 'Label/Note'],
      ]
  // `panel` persists across runs; fall back to the first valid tab when the
  // sticky selection isn't offered for this run type (e.g. 'aft' → session run).
  const activePanel = railTabs.some(([p]) => p === panel) ? panel : railTabs[0][0]

  // Session-run annotation edits: update the doc optimistically + debounce-save,
  // binding to the doc's own sessionId (bleed-safe). The pure core defaults the
  // decision and preserves author/createdAt (G2/G3).
  function applyLabel(anchor: StepAnchor, patch: Partial<StepLabel>) {
    if (!doc) return
    const next = upsertStepLabel(doc, anchor, patch)
    setDoc(next)
    scheduleSave(doc.sessionId, next)
  }
  function applySetTags(tags: string[]) {
    if (!doc) return
    const next = { ...doc, tags }
    setDoc(next)
    scheduleSave(doc.sessionId, next)
  }
  // Span-tree label dot: session runs key by the stable anchor (trajId, stepId);
  // the legacy rail keys by flat step.index (unchanged, ephemeral).
  const labelDot = (s: Step): LabelDecision | undefined => {
    if (isSession) {
      const a = anchorFor(s)
      return doc?.stepLabels.find((l) => l.anchor.trajId === a.trajId && l.anchor.stepId === a.stepId)?.decision
    }
    return labels.find((l) => l.stepIndex === s.index)?.decision
  }
  // Session Prev/Next over the newest-first list (mirrors the J/K keys).
  const navIdx = navList.findIndex((r) => r.id === run.id)
  const goRel = (delta: number) => {
    const t = navList[navIdx + delta]
    if (t) navigate(`/tasks/${t.taskId}/runs/${t.id}`)
  }

  function upsertLabel(patch: Partial<HumanLabel>) {
    setLabels((prev) => {
      const existing = prev.find((l) => l.stepIndex === activeStep)
      const rest = prev.filter((l) => l.stepIndex !== activeStep)
      return [
        ...rest,
        {
          stepIndex: activeStep,
          decision: existing?.decision ?? 'unsure',
          note: existing?.note ?? '',
          author: 'you',
          createdAt: new Date().toISOString(),
          ...patch,
        },
      ]
    })
  }

  return (
    <>
      <PageHeader
        title={`${agent ? prettyModel(agent.model) : run.agentId}`}
        subtitle={`${task.title} · ${erun.steps.length} steps · ${run.turns} turns · ${fmtDuration(run.durationSec)}${run.tokens?.prompt ? ` · ${fmtTokens(run.tokens.prompt)} prompt tok` : ''}`}
        actions={
          <>
            {isSession && (
              <>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => goRel(-1)}
                    disabled={navIdx <= 0}
                    className="btn-ghost px-2 disabled:opacity-30"
                    title="Previous session (K)"
                  >
                    ↑ Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => goRel(1)}
                    disabled={navIdx < 0 || navIdx >= navList.length - 1}
                    className="btn-ghost px-2 disabled:opacity-30"
                    title="Next session (J)"
                  >
                    Next ↓
                  </button>
                </div>
                {run.groupKey && (
                  <Link
                    to={`/sessions?group=${encodeURIComponent(run.groupKey)}`}
                    className="btn-ghost"
                    title="Open this thread in Sessions"
                  >
                    Thread ↗
                  </Link>
                )}
              </>
            )}
            <Pill>{FORMAT_LABELS[run.format]}</Pill>
            <span className="text-sm tabular-nums text-zinc-400">reward {fmtReward(run.reward)}</span>
            <StatusBadge status={run.status} />
            <Link to={`/tasks/${task.id}`} className="btn-ghost">← Task</Link>
          </>
        }
      />

      {/* Film transport — now a toggle-able mode (default off, tree-primary). */}
      {transportMode && (
        <Transport
          active={activeStep}
          count={erun.steps.length}
          playing={playing}
          speed={speed}
          title={stepTitle(step)}
          role={step.role}
          elapsedSec={step.tSec ?? null}
          totalSec={run.durationSec}
          onPlay={() => {
            if (activeStep >= erun.steps.length - 1) setActiveStep(0)
            setPlaying((p) => !p)
          }}
          onPrev={() => { setPlaying(false); setActiveStep((s) => Math.max(0, s - 1)) }}
          onNext={() => { setPlaying(false); setActiveStep((s) => Math.min(erun.steps.length - 1, s + 1)) }}
          onSeek={(i) => { setPlaying(false); setActiveStep(i) }}
          onSpeed={setSpeed}
          stepsCollapsed={timelineCollapsed}
          onToggleSteps={toggleTimeline}
        />
      )}

      <PanelGroup
        direction="horizontal"
        className={transportMode ? 'h-[calc(100%-89px-57px)]' : 'h-[calc(100%-89px)]'}
        autoSaveId="traj-cols"
      >
        <Panel
          ref={timelineRef}
          collapsible
          collapsedSize={0}
          defaultSize={19}
          minSize={12}
          onCollapse={() => setTimelineCollapsed(true)}
          onExpand={() => setTimelineCollapsed(false)}
        >
        {/* Span tree — the primary step navigator (replaces the flat timeline).
            Tree-row selection and Transport playback share `activeStep` (an ARRAY
            POSITION, per the payload-v2 invariant): SpanTree.onSelect gives a
            position, wired straight to setActiveStep; playback advancing it both
            highlights and scrolls the active row (scroll lives in SpanTree). */}
        <div data-tour="timeline" className="flex h-full flex-col">
          <div className="flex shrink-0 items-center gap-2 border-b border-ink-700 px-2 py-1.5">
            <span className="text-xs uppercase tracking-wide text-zinc-500">{erun.steps.length} steps</span>
            <button
              data-tour="transport-toggle"
              onClick={() => setTransportMode((m) => !m)}
              title={transportMode ? 'Hide film transport' : 'Show film transport — play the run like a film'}
              className={clsx(
                'ml-auto flex items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                transportMode ? 'bg-accent text-white' : 'text-zinc-400 hover:text-zinc-200',
              )}
            >
              ▶ <span>Transport</span>
            </button>
          </div>
          <div className="min-h-0 flex-1">
            <SpanTree
              steps={erun.steps}
              activeStep={activeStep}
              onSelect={(pos) => { setPlaying(false); setActiveStep(pos) }}
              aftSteps={aftSteps}
              labelDot={labelDot}
            />
          </div>
          {/* Agent-graph docks bottom-left (Opik parity); reads the MERGED run's
              agentGraph (G1/DEC-023) — never list-level `run`. Renders nothing
              for runs without a spawn DAG (pre-v2/benchmark/single-agent). */}
          <AgentGraphPanel graph={erun.agentGraph} />
        </div>
        </Panel>
        <PanelResizeHandle className="w-1 bg-ink-700 transition-colors hover:bg-accent/50" />

        {/* Environment stage — the "film screen" */}
        <Panel defaultSize={53} minSize={25}>
        <div data-tour="stage" className="h-full min-w-0 overflow-hidden">
          <EnvironmentStage steps={erun.steps} activeStep={activeStep} task={task} />
        </div>
        </Panel>
        <PanelResizeHandle className="w-1 bg-ink-700 transition-colors hover:bg-accent/50" />

        {/* Right rail: Step detail / Artifacts / Analysis / Label */}
        <Panel defaultSize={28} minSize={16}>
        <div className="flex h-full flex-col overflow-hidden border-l border-ink-700">
          <div data-tour="rail-tabs" className="flex border-b border-ink-700">
            {railTabs.map(([p, lbl]) => (
              <button
                key={p}
                data-tour={`tab-${p}`}
                onClick={() => setPanel(p)}
                title={lbl}
                className={clsx(
                  'flex-1 px-1.5 py-2.5 text-center text-[11px] font-medium leading-tight transition-colors',
                  activePanel === p ? 'bg-ink-800 text-white' : 'text-zinc-500 hover:text-zinc-300',
                )}
              >
                {lbl}
              </button>
            ))}
          </div>
          {/* Inspector fills its pane (own header/tabs/scroll); other panels keep the padded scroll box. */}
          <div data-tour="rail-content" className={activePanel === 'inspector' ? 'min-h-0 flex-1' : 'flex-1 overflow-y-auto p-4'}>
            {activePanel === 'inspector' ? (
              <Inspector
                steps={erun.steps}
                activeStep={activeStep}
                run={erun}
                annotations={{
                  doc: doc ?? { version: 1, sessionId: run.id, stepLabels: [], runLabels: [], tags: [] },
                  onUpsertLabel: applyLabel,
                  onSetTags: applySetTags,
                  onJumpToStep: (pos) => { setPlaying(false); setActiveStep(pos) },
                }}
              />
            ) : activePanel === 'step' ? (
              <StepPanel step={step} />
            ) : activePanel === 'analysis' ? (
              <GradePanel grade={run.grade} failureReason={run.failureReason} verifierLog={verifierLog} />
            ) : activePanel === 'aft' ? (
              <AftPanel
                run={erun}
                task={task}
                agent={agent}
                vendor={lk.vendor(run.vendorId)}
                activeStep={activeStep}
                onJumpToStep={(i) => { setPlaying(false); setActiveStep(i) }}
                onReport={handleAftReport}
              />
            ) : activePanel === 'artifacts' ? (
              <RunArtifacts run={erun} activeStep={activeStep} onJump={(i) => { setPlaying(false); setActiveStep(i) }} />
            ) : (
              <div className="space-y-4">
                <div>
                  <div className="mb-1 text-xs uppercase tracking-wide text-zinc-500">Label step #{activeStep + 1}</div>
                  <p className="mb-3 truncate text-sm text-zinc-400">{stepTitle(step)}</p>
                  <div className="grid grid-cols-3 gap-2">
                    {(['correct', 'incorrect', 'unsure'] as const).map((d) => (
                      <button
                        key={d}
                        onClick={() => upsertLabel({ decision: d })}
                        className={clsx(
                          'rounded-lg px-2 py-2 text-xs font-medium capitalize ring-1 transition-colors',
                          stepLabel?.decision === d ? DECISION_STYLES[d] : 'text-zinc-400 ring-ink-700 hover:bg-ink-800',
                        )}
                      >
                        {d}
                      </button>
                    ))}
                  </div>
                </div>
                <div>
                  <div className="mb-1 text-xs uppercase tracking-wide text-zinc-500">Note</div>
                  <textarea
                    value={noteDraft || stepLabel?.note || ''}
                    onChange={(e) => setNoteDraft(e.target.value)}
                    rows={3}
                    placeholder="Why is this step right/wrong?"
                    className="w-full resize-none rounded-lg border border-ink-700 bg-ink-950 p-2 text-sm text-zinc-200 outline-none focus:border-accent"
                  />
                  <button
                    className="btn-primary mt-2 w-full justify-center"
                    onClick={() => { upsertLabel({ note: noteDraft }); setNoteDraft('') }}
                  >
                    Save note
                  </button>
                </div>
                <div>
                  <div className="mb-2 text-xs uppercase tracking-wide text-zinc-500">Labels ({labels.length})</div>
                  <div className="space-y-2">
                    {labels.length === 0 && <p className="text-sm text-zinc-600">No labels yet.</p>}
                    {[...labels].sort((a, b) => a.stepIndex - b.stepIndex).map((l) => (
                      <button
                        key={l.stepIndex}
                        onClick={() => setActiveStep(l.stepIndex)}
                        className="block w-full rounded-lg border border-ink-700 p-2 text-left hover:bg-ink-800/40"
                      >
                        <div className="flex items-center gap-2">
                          <span className={clsx('chip capitalize', DECISION_STYLES[l.decision])}>{l.decision}</span>
                          <span className="text-xs text-zinc-500">step {l.stepIndex + 1}</span>
                        </div>
                        {l.note && <p className="mt-1 text-xs text-zinc-400">{l.note}</p>}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-[11px] text-zinc-600">Labels are client-side only in this demo (not persisted).</p>
              </div>
            )}
          </div>
        </div>
        </Panel>
      </PanelGroup>
    </>
  )
}

function Transport({
  active, count, playing, speed, title, role, elapsedSec, totalSec, stepsCollapsed,
  onPlay, onPrev, onNext, onSeek, onSpeed, onToggleSteps,
}: {
  active: number; count: number; playing: boolean; speed: number; title: string; role: string
  elapsedSec: number | null; totalSec: number | null; stepsCollapsed: boolean
  onPlay: () => void; onPrev: () => void; onNext: () => void
  onSeek: (i: number) => void; onSpeed: (s: number) => void; onToggleSteps: () => void
}) {
  const hasTime = elapsedSec != null && totalSec != null && totalSec > 1
  return (
    <div data-tour="transport" className="flex items-center gap-3 border-b border-ink-700 bg-ink-900/60 px-4 py-2.5">
      <button
        onClick={onToggleSteps}
        className="btn-ghost px-2"
        title={stepsCollapsed ? 'Show steps panel' : 'Hide steps panel'}
      >
        {stepsCollapsed ? '☰' : '⟨'} <span className="text-xs">Steps</span>
      </button>
      <div className="flex items-center gap-1">
        <button onClick={onPrev} disabled={active === 0} className="btn-ghost px-2 disabled:opacity-30" title="Previous step">⏮</button>
        <button onClick={onPlay} className="btn-primary px-3" title={playing ? 'Pause' : 'Play'}>
          {playing ? '⏸ Pause' : '▶ Play'}
        </button>
        <button onClick={onNext} disabled={active >= count - 1} className="btn-ghost px-2 disabled:opacity-30" title="Next step">⏭</button>
      </div>
      <div className="flex items-center gap-2">
        <span className="w-14 shrink-0 text-xs tabular-nums text-zinc-500">
          {active + 1} / {count}
        </span>
        <input
          type="range"
          min={0}
          max={Math.max(0, count - 1)}
          value={active}
          onChange={(e) => onSeek(Number(e.target.value))}
          className="h-1 w-44 cursor-pointer accent-accent"
        />
      </div>
      {hasTime ? (
        <span className="shrink-0 font-mono text-xs tabular-nums text-zinc-400" title="elapsed / total wall-clock time">
          ⏱ {fmtDuration(elapsedSec!)} <span className="text-zinc-600">/ {fmtDuration(totalSec!)}</span>
        </span>
      ) : totalSec && totalSec > 1 ? (
        <span className="shrink-0 font-mono text-xs text-zinc-500" title="total wall-clock time">⏱ {fmtDuration(totalSec)} total</span>
      ) : null}
      <span className={clsx('chip shrink-0 capitalize', ROLE_STYLES[role])}>{role}</span>
      <span className="min-w-0 flex-1 truncate text-sm text-zinc-400">{title}</span>
      <div className="flex shrink-0 items-center gap-1 text-xs text-zinc-500">
        speed
        {[0.5, 1, 2, 4].map((s) => (
          <button
            key={s}
            onClick={() => onSpeed(s)}
            className={clsx('rounded px-1.5 py-0.5', speed === s ? 'bg-accent text-white' : 'hover:text-zinc-200')}
          >
            {s}×
          </button>
        ))}
      </div>
    </div>
  )
}

function StepPanel({ step }: { step: Step }) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={clsx('grid h-6 w-6 place-items-center rounded text-xs', ROLE_STYLES[step.role])}>
          {ROLE_GLYPH[step.role] ?? '•'}
        </span>
        <h2 className="text-sm font-semibold capitalize text-white">{step.role}</h2>
        <span className="text-xs text-zinc-500">step {step.index + 1}</span>
        {step.tokens?.completion != null && (
          <span className="ml-auto text-[11px] text-zinc-500">
            {fmtTokens(step.tokens.prompt)} in · {fmtTokens(step.tokens.completion)} out
          </span>
        )}
      </div>
      {step.reasoning && (
        <Field label="Reasoning" muted><Markdown content={step.reasoning} className="opacity-90" /></Field>
      )}
      {step.text && (
        <Field label={step.role === 'tool' ? 'Tool message' : 'Message'}>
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
        <Field label="Observation" muted><SmartContent text={step.observation} mono /></Field>
      )}
      {step.mutations && step.mutations.length > 0 && (
        <div>
          <div className="mb-1 flex items-center gap-2 text-xs uppercase tracking-wide text-zinc-500">
            Artifact changes
            <span className="chip bg-accent/15 text-accent normal-case">{step.mutations.length}</span>
          </div>
          <MutationList mutations={step.mutations} />
        </div>
      )}
      {!step.text && !step.reasoning && !step.toolCalls?.length && !step.observation && (
        <p className="text-sm text-zinc-600">No content for this step.</p>
      )}
    </div>
  )
}

function Field({ label, children, muted }: { label: string; children: React.ReactNode; muted?: boolean }) {
  return (
    <div>
      <div className="mb-1 text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className={clsx(
        'max-h-96 overflow-auto rounded-lg border border-ink-700 bg-ink-950 p-3',
        muted && 'text-zinc-400',
      )}>
        {children}
      </div>
    </div>
  )
}

/** Render text as a colored ARC grid if it's a 2D number array, else pretty
 *  JSON if it parses, else Markdown. */
function SmartContent({ text, mono }: { text: string; mono?: boolean }) {
  const t = text.trim()
  if (t.startsWith('{') || t.startsWith('[')) {
    const grids = tryParseArcGrids(t)
    if (grids) return <ArcGridView grids={grids} />
  }
  if (mono && (t.startsWith('{') || t.startsWith('['))) {
    try {
      return <CodeBlock content={JSON.stringify(JSON.parse(t), null, 2)} language="json" lineNumbers={false} />
    } catch {
      /* fall through to markdown */
    }
  }
  // Tool observations are often plain logs, not markdown — keep them monospace
  // unless they clearly contain markdown structure.
  const looksMarkdown = /(^|\n)\s*(#{1,6}\s|[-*+]\s|\d+[.)]\s|\|.*\||```)/.test(text) || /\*\*[^*]+\*\*/.test(text)
  if (mono && !looksMarkdown) {
    return (
      <pre className="overflow-auto whitespace-pre-wrap text-[12.5px] leading-relaxed text-zinc-300">
        {text}
      </pre>
    )
  }
  return <Markdown content={text} />
}

function prettyJson(s?: string): string {
  if (!s) return ''
  try {
    return JSON.stringify(JSON.parse(s), null, 2)
  } catch {
    return s
  }
}
