import clsx from 'clsx'
import type { KpiCell } from '../lib/traceExplorer'

/** KPI stat strip (`research/01` §2.2) — one rounded card row, each cell
 *  `flex:1`. Hidden cells (the Threads tab's gated error-rate card) are
 *  omitted from render entirely, not just visually collapsed. */
export function KpiStrip({ cells }: { cells: KpiCell[] }) {
  const visible = cells.filter((c) => !c.hidden)
  return (
    <div className="card mx-8 mt-4 flex divide-x divide-line overflow-hidden">
      {visible.map((c) => (
        <div key={c.label} className="flex-1 px-4 py-3">
          <div className="text-[11px] uppercase tracking-wide text-zinc-500">{c.label}</div>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="text-lg font-semibold text-white">{c.value}</span>
            {c.delta != null && (
              <span
                className={clsx(
                  'text-xs font-medium',
                  c.tone === 'good' ? 'text-emerald-400' : c.tone === 'bad' ? 'text-rose-400' : 'text-zinc-500',
                )}
              >
                {c.delta}
              </span>
            )}
          </div>
        </div>
      ))}
    </div>
  )
}

export default KpiStrip
