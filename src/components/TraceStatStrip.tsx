import clsx from 'clsx'
import { fmtCost, fmtDuration, fmtReward, fmtTokens } from '../lib/format'
import { prettyModel } from '../lib/format'
import type { TraceStats } from '../lib/traceStats'

// ---------------------------------------------------------------------------
// Trace-level stat strip (plan 05, `research/01` §3.2) — a thin renderer over
// `traceStats(run, steps)` (Task 2). Mounts below `PageHeader` in the
// steps-present render branch of TrajectoryViewer (Task 4), replacing the
// header-subtitle metrics + reward action chip it duplicates. Absent-value
// rules: `steps`/`turns`/`duration`/`cost`/`errors`/`reward` are scalars that
// show an inline "—" when null; `model`/`tokens` are optional chips omitted
// entirely (no placeholder) when null.
// ---------------------------------------------------------------------------

function Chip({
  children,
  className,
  title,
}: {
  children: React.ReactNode
  className?: string
  title?: string
}) {
  return (
    <span
      title={title}
      className={clsx(
        'chip rounded-md border border-ink-700 bg-ink-900 px-2 py-1 text-[11.5px] tabular-nums text-zinc-400',
        className,
      )}
    >
      {children}
    </span>
  )
}

export function TraceStatStrip({ stats }: { stats: TraceStats }): JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-ink-700 px-8 py-2.5">
      <Chip>≡ {stats.steps} steps</Chip>
      <Chip>⇄ {stats.turns} turns</Chip>
      <Chip title="derived duration">◷ {fmtDuration(stats.durationSec)}</Chip>
      {stats.tokensTotal != null && (
        <Chip title="prompt + completion tokens">
          # {fmtTokens(stats.tokensTotal)} tok
          {stats.tokensCached != null && (
            <span className="text-zinc-500"> ⚡{fmtTokens(stats.tokensCached)} cached</span>
          )}
        </Chip>
      )}
      <Chip className="bg-emerald-500/10 text-emerald-300" title="run total cost">
        ＄ {fmtCost(stats.costUsd)}
      </Chip>
      {stats.model != null && (
        <Chip className="bg-violet-500/15 text-violet-300" title={stats.model}>
          ◆ {prettyModel(stats.model)}
        </Chip>
      )}
      <Chip
        className={
          stats.errors === 0 ? 'bg-emerald-500/10 text-emerald-300' : 'bg-rose-500/15 text-rose-300'
        }
      >
        ⚠ {stats.errors} errors
      </Chip>
      <span className="ml-auto text-[11.5px] tabular-nums text-zinc-500">
        reward {fmtReward(stats.reward)}
      </span>
    </div>
  )
}

export default TraceStatStrip
