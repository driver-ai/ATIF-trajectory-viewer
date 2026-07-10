import { Bubble, Divider } from './stepRender'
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
