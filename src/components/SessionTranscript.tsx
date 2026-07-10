import { useState } from 'react'
import clsx from 'clsx'
import { ChevronDown, ChevronRight } from 'lucide-react'
import Markdown from './Markdown'
import CodeBlock from './CodeBlock'
import type { Step } from '../lib/types'

// ---------------------------------------------------------------------------
// Claude-Code-style session transcript. Pure presentational: no fetching.
// Full-content markdown bubbles per role; tool calls & observations as
// collapsed-by-default blocks whose CodeBlock children are mounted only while
// expanded (observations reach tens of thousands of characters across
// thousands of steps — eager mounting is not an option); subagent-boundary
// 'system' steps render as centered section dividers.
// ---------------------------------------------------------------------------

/** Prefix of a subagent-boundary system step. Full format:
 *  "↳ subagent <type> (depth N[, unlinked])" — detect by prefix only. Exported
 *  so SpanTree's pre-v2 fallback path renders the same markers as dividers. */
export const SUBAGENT_PREFIX = '↳ subagent'

/** Chat-bubble styling per role, following InteractionFlow's ROLE_AVATAR
 *  (EnvironmentStage). Transcript roles are user | agent | tool | system;
 *  system steps never reach the bubble path. */
const ROLE_AVATAR: Record<string, { icon: string; name: string; cls: string; bubble: string; side: 'left' | 'right' }> = {
  user: { icon: '🧑‍💼', name: 'User', cls: 'bg-sky-500/15 ring-sky-500/30', bubble: 'rounded-tl-sm bg-sky-500/10 text-zinc-100', side: 'left' },
  agent: { icon: '🤖', name: 'Agent', cls: 'bg-violet-500/15 ring-violet-500/30', bubble: 'rounded-tr-sm bg-violet-500/10 text-zinc-100', side: 'right' },
  tool: { icon: '🛠', name: 'Tool result', cls: 'bg-emerald-500/15 ring-emerald-500/30', bubble: 'rounded-tl-sm bg-emerald-500/10 text-zinc-100', side: 'left' },
}

function Divider({ label, tone = 'default' }: { label: string; tone?: 'default' | 'warn' }) {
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

/** Collapsed-by-default block; the CodeBlock child mounts only while open. */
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

function Bubble({ step }: { step: Step }) {
  const a = ROLE_AVATAR[step.role] ?? { icon: '•', name: step.role, cls: 'bg-ink-800 ring-ink-700', bubble: 'bg-ink-800 text-zinc-200', side: 'left' as const }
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

export default function SessionTranscript(
  { steps, truncated }: { steps: Step[]; truncated?: boolean },
): JSX.Element {
  if (steps.length === 0) return <p className="text-xs text-zinc-600">No conversation messages.</p>
  return (
    <div className="space-y-3">
      {steps.map((s) => {
        if (s.role === 'system') {
          const text = s.text ?? ''
          return text.startsWith(SUBAGENT_PREFIX) ? (
            <Divider key={s.index} label={text} />
          ) : (
            <div key={s.index} className="whitespace-pre-wrap py-1 text-center text-xs text-zinc-500">
              {text || 'system'}
            </div>
          )
        }
        return <Bubble key={s.index} step={s} />
      })}
      {truncated && <Divider label="transcript truncated (MAX_STEPS cap)" tone="warn" />}
    </div>
  )
}
