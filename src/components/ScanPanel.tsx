import { useEffect, useState } from 'react'
import clsx from 'clsx'
import { ScanSearch } from 'lucide-react'
import { ApiError, fetchScan } from '../lib/api'
import { gateSummary, type GateRow } from '../lib/sessions'

/** Normative caveat copy — the gate modal must render this same text. */
export const SCAN_CAVEAT =
  'Names/usernames and home-directory paths are NOT detected by the scan.'

type ScanState =
  | { kind: 'loading' }
  | { kind: 'loaded'; rows: GateRow[]; total: number }
  /** 404 — artifact missing/unreadable; the server never returns empty counts for these. */
  | { kind: 'unscanned' }
  | { kind: 'error'; message: string }

/** Per-session PII scan card: by-type counts only — never snippets or locations.
 *  Fetches fresh on every mount (no caching — the gate modal fetches its own). */
export default function ScanPanel({ sessionId }: { sessionId: string }) {
  const [state, setState] = useState<ScanState>({ kind: 'loading' })

  useEffect(() => {
    let alive = true
    setState({ kind: 'loading' })
    fetchScan(sessionId)
      .then((scan) => {
        if (!alive) return
        const { rows, highSignalTotal, lowSignalTotal } = gateSummary({ [sessionId]: scan.by_type })
        setState({ kind: 'loaded', rows, total: highSignalTotal + lowSignalTotal })
      })
      .catch((e: unknown) => {
        if (!alive) return
        if (e instanceof ApiError && e.status === 404) setState({ kind: 'unscanned' })
        else setState({ kind: 'error', message: e instanceof Error ? e.message : String(e) })
      })
    return () => { alive = false }
  }, [sessionId])

  return (
    <div className="card p-4 text-xs">
      <div className="mb-3 flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-[10px] uppercase tracking-wide text-zinc-500">
          <ScanSearch className="h-3.5 w-3.5" /> PII scan
        </span>
        {state.kind === 'loaded' && (
          <span className={clsx('chip', state.total > 0 ? 'bg-amber-500/15 text-amber-300' : 'bg-emerald-500/15 text-emerald-300')}>
            {state.total} finding{state.total === 1 ? '' : 's'}
          </span>
        )}
      </div>

      {state.kind === 'loading' && (
        <div className="flex items-center gap-2 text-zinc-500">
          <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent" />
          Scanning…
        </div>
      )}

      {state.kind === 'unscanned' && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-amber-200">
          artifact unreadable — not scanned
        </p>
      )}

      {state.kind === 'error' && (
        <p className="overflow-x-auto rounded-lg border border-rose-500/30 bg-rose-500/10 p-2 text-rose-200">
          Scan failed: {state.message}
        </p>
      )}

      {state.kind === 'loaded' && (
        state.rows.length === 0 ? (
          <p className="rounded-lg border border-dashed border-ink-700 px-3 py-4 text-center text-zinc-500">
            no findings — caveats still apply
          </p>
        ) : (
          <ul className="space-y-1.5">
            {state.rows.map((r) => (
              <li
                key={r.type}
                className={clsx(
                  'flex items-center justify-between gap-2',
                  r.lowSignal ? 'text-zinc-500' : 'text-zinc-200',
                )}
              >
                <span className="min-w-0 truncate" title={r.type}>{r.type}</span>
                <span className="flex shrink-0 items-center gap-1.5">
                  {r.lowSignal && <span className="chip bg-ink-800 text-zinc-500">low signal</span>}
                  <span className="font-mono tabular-nums">{r.count}</span>
                </span>
              </li>
            ))}
          </ul>
        )
      )}

      <p className="mt-3 border-t border-ink-800 pt-2.5 text-[11px] leading-relaxed text-zinc-500">
        {SCAN_CAVEAT}
      </p>
    </div>
  )
}
