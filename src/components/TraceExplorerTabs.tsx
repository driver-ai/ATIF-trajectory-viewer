import clsx from 'clsx'
import type { Tab } from '../lib/traceExplorer'

const TAB_LABELS: Record<Tab, string> = {
  threads: 'Threads',
  traces: 'Traces',
  spans: 'Spans',
}

const ORDER: Tab[] = ['threads', 'traces', 'spans']

/** Threads/Traces/Spans tab strip (`research/01` §2.1). Switching swaps stat
 *  contents, histogram series, and which table renders — all against the
 *  already-fetched `Aggregation` (no per-tab refetch, gap 7). */
export function TraceExplorerTabs({
  tab,
  onTab,
  cardCount,
}: {
  tab: Tab
  onTab: (tab: Tab) => void
  cardCount: Record<Tab, number>
}) {
  return (
    <div className="flex items-center gap-1 border-b border-line px-8 pt-4">
      {ORDER.map((t) => (
        <button
          key={t}
          type="button"
          onClick={() => onTab(t)}
          className={clsx(
            'rounded-t-lg px-3 py-2 text-sm font-medium transition-colors',
            tab === t ? 'bg-accent/15 text-[#c3caff]' : 'text-zinc-400 hover:text-zinc-200',
          )}
        >
          {TAB_LABELS[t]}
          <span className="ml-1.5 text-xs text-zinc-500">{cardCount[t]}</span>
        </button>
      ))}
    </div>
  )
}

export default TraceExplorerTabs
