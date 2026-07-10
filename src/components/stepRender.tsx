import { useState } from 'react'
import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import Markdown from './Markdown'
import CodeBlock from './CodeBlock'
import { ArcGridView, tryParseArcGrids } from './ArcGrid'
import type { Step } from '../lib/types'

// ---------------------------------------------------------------------------
// Shared step-render helpers. Two idioms live here so the step-detail surfaces
// (StepPanel in TrajectoryViewer, the Inspector Details tab) and the
// conversation surfaces (SessionTranscript, the Inspector Messages tab) render
// step content identically without copying helpers between components. Purely
// presentational — no fetching; the only state is the local collapse toggles.
// ---------------------------------------------------------------------------

// --- Step-detail field idiom -----------------------------------------------

/** Labeled, scrollable content box used across the step-detail panels. */
export function Field({ label, children, muted }: { label: string; children: React.ReactNode; muted?: boolean }) {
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
 *  JSON if it parses, else Markdown. Tool observations are often plain logs,
 *  not markdown — keep them monospace unless they clearly contain markdown
 *  structure. */
export function SmartContent({ text, mono }: { text: string; mono?: boolean }) {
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

/** Pretty-print a JSON string; return it unchanged when it doesn't parse. */
export function prettyJson(s?: string): string {
  if (!s) return ''
  try {
    return JSON.stringify(JSON.parse(s), null, 2)
  } catch {
    return s
  }
}

// --- Conversation / chat-bubble idiom --------------------------------------

/** Chat-bubble styling per role. Covers every role the conversation surfaces
 *  can render (user / agent / assistant / system / tool); unknown roles fall
 *  back to a neutral bubble at the Bubble call site. */
const ROLE_AVATAR: Record<string, { icon: string; name: string; cls: string; bubble: string; side: 'left' | 'right' }> = {
  user: { icon: '🧑‍💼', name: 'User', cls: 'bg-sky-500/15 ring-sky-500/30', bubble: 'rounded-tl-sm bg-sky-500/10 text-zinc-100', side: 'left' },
  agent: { icon: '🤖', name: 'Agent', cls: 'bg-violet-500/15 ring-violet-500/30', bubble: 'rounded-tr-sm bg-violet-500/10 text-zinc-100', side: 'right' },
  assistant: { icon: '✦', name: 'Assistant', cls: 'bg-violet-500/15 ring-violet-500/30', bubble: 'rounded-tr-sm bg-violet-500/10 text-zinc-100', side: 'right' },
  system: { icon: '⚙', name: 'System', cls: 'bg-amber-500/15 ring-amber-500/30', bubble: 'rounded-tl-sm bg-amber-500/10 text-zinc-200', side: 'left' },
  tool: { icon: '🛠', name: 'Tool result', cls: 'bg-emerald-500/15 ring-emerald-500/30', bubble: 'rounded-tl-sm bg-emerald-500/10 text-zinc-100', side: 'left' },
}

/** Centered section divider; the `warn` tone highlights truncation / anomaly
 *  markers. */
export function Divider({ label, tone = 'default' }: { label: string; tone?: 'default' | 'warn' }) {
  const line = tone === 'warn' ? 'bg-amber-500/40' : 'bg-ink-700'
  return (
    <div className="flex items-center gap-3 py-1">
      <span className={clsx('h-px flex-1', line)} />
      <span className={clsx('min-w-0 shrink text-[11px]', tone === 'warn' ? 'text-amber-400/90' : 'truncate font-mono text-zinc-500')}>
        {label}
      </span>
      <span className={clsx('h-px flex-1', line)} />
    </div>
  )
}

/** Collapsed-by-default block; the CodeBlock child mounts only while open
 *  (observations reach tens of thousands of characters across thousands of
 *  steps — eager mounting is not an option). */
function CollapsedBlock({ label, content, language }: { label: string; content: string; language?: string }) {
  const [open, setOpen] = useState(false)
  const empty = content.length === 0
  return (
    <div className="min-w-0">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        disabled={empty}
        className="flex w-full items-center gap-1.5 rounded-lg border border-ink-700/70 bg-ink-900/60 px-2.5 py-1.5 text-left text-[11px] text-zinc-400 transition-colors hover:text-zinc-200 disabled:cursor-default disabled:hover:text-zinc-400"
      >
        {open ? <ChevronDown size={12} className="shrink-0" /> : <ChevronRight size={12} className="shrink-0" />}
        <span className="truncate font-mono text-violet-300">{label}</span>
        <span className="ml-auto shrink-0 tabular-nums text-zinc-600">
          {empty ? 'empty' : `${content.length.toLocaleString()} chars`}
        </span>
      </button>
      {open && !empty && (
        <CodeBlock content={content} language={language} lineNumbers={false} className="mt-1 max-h-96" />
      )}
    </div>
  )
}

/** Role-styled chat bubble: reasoning, text (markdown), tool calls and the
 *  observation (both collapsed). Unknown roles get a neutral fallback. */
export function Bubble({ step }: { step: Step }) {
  const a = ROLE_AVATAR[step.role] ?? {
    icon: '•',
    name: step.role,
    cls: 'bg-ink-800 ring-ink-700',
    bubble: 'bg-ink-800 text-zinc-200',
    side: 'left' as const,
  }
  const isLeft = a.side === 'left'
  const toolCalls = step.toolCalls ?? []
  const hasText = !!(step.reasoning || step.text)
  const hasBody = hasText || toolCalls.length > 0 || !!step.observation
  return (
    <div className={clsx('flex gap-2', isLeft ? 'flex-row' : 'flex-row-reverse')}>
      <div className={clsx('grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm ring-1', a.cls)}>{a.icon}</div>
      <div className={clsx('min-w-0 max-w-[85%] rounded-2xl px-3 py-2 text-sm', a.bubble)}>
        <div className={clsx('mb-0.5 text-[10px] uppercase tracking-wide text-zinc-500', !isLeft && 'text-right')}>{a.name}</div>
        {step.reasoning && (
          <div className="mb-2 border-l-2 border-ink-600 pl-2.5 text-zinc-400">
            <Markdown content={step.reasoning} />
          </div>
        )}
        {step.text && <Markdown content={step.text} />}
        {toolCalls.length > 0 && (
          <div className={clsx('space-y-1.5', hasText && 'mt-2')}>
            {toolCalls.map((tc, i) => (
              <CollapsedBlock key={i} label={tc.name} content={tc.args ?? ''} language="json" />
            ))}
          </div>
        )}
        {step.observation && (
          <div className={clsx((hasText || toolCalls.length > 0) && 'mt-2')}>
            <CollapsedBlock label="observation" content={step.observation} />
          </div>
        )}
        {!hasBody && <span className="text-zinc-600">…</span>}
      </div>
    </div>
  )
}
