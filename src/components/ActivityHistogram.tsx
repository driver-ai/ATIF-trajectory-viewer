import type { HistBar } from '../lib/traceExplorer'

/** 30-day activity histogram (`research/01` §2.3) — a thin renderer over
 *  `histogramBars` (already 30 bars, already floor-guarded/densified). Y-labels
 *  `max`/`0`; every-other bar carries an x-tick (index parity, never
 *  calendar day-of-month — stays even across a month boundary). */
export function ActivityHistogram({ bars, max }: { bars: HistBar[]; max: number }) {
  return (
    <div className="card mx-8 mt-4 p-4">
      <div className="flex h-[88px] items-end gap-[3px]">
        {bars.map((b, i) => (
          <div
            key={i}
            title={`${b.label}`}
            className="min-w-0 flex-1 rounded-t-sm bg-accent/70"
            style={{ height: `${b.pct}%` }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex items-center justify-between text-[10px] text-zinc-600">
        <span>0</span>
        <span>{max}</span>
      </div>
      <div className="mt-0.5 flex gap-[3px]">
        {bars.map((b, i) => (
          <span key={i} className="min-w-0 flex-1 text-center text-[9px] text-zinc-600">
            {b.xTick ?? ''}
          </span>
        ))}
      </div>
    </div>
  )
}

export default ActivityHistogram
