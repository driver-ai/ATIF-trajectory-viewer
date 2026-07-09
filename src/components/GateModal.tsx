import { useEffect, useMemo, useState } from 'react'
import clsx from 'clsx'
import { UploadCloud } from 'lucide-react'
import { ApiError, fetchScan, postSync, type SyncResult } from '../lib/api'
import { canConfirm, gateSummary } from '../lib/sessions'
import type { Run } from '../lib/types'
import { SCAN_CAVEAT } from './ScanPanel'

type ScanEntry =
  | { kind: 'loading' }
  | { kind: 'ok'; byType: Record<string, number> }
  | { kind: 'failed' }

type FailReason = 'rejected' | 'busy' | 'sso' | 'network'

type Phase =
  | { kind: 'gate' }
  | { kind: 'uploading' }
  | { kind: 'done'; results: SyncResult[] }
  | { kind: 'failed'; reason: FailReason; message: string }

const NETWORK_MESSAGE =
  'backend unreachable — upload state unknown; the sessions list refreshes on close'

function sum(byType: Record<string, number>): number {
  return Object.values(byType).reduce((a, b) => a + b, 0)
}

/** Confirmation gate for uploading captured sessions to S3.
 *
 *  Every selected session is scanned on open; confirm stays disabled until
 *  each one has scan counts — a failed scan blocks the upload (never egress
 *  unscanned data). The confirm button is the only caller of `postSync`,
 *  pinned structurally by `src/lib/egress-governance.test.ts`. */
export default function GateModal({ runs, onClose }: { runs: Run[]; onClose: () => void }) {
  const ids = useMemo(() => runs.map((r) => r.id), [runs])
  const [scans, setScans] = useState<Record<string, ScanEntry>>(() => {
    const init: Record<string, ScanEntry> = {}
    for (const r of runs) init[r.id] = { kind: 'loading' }
    return init
  })
  const [phase, setPhase] = useState<Phase>({ kind: 'gate' })

  useEffect(() => {
    let alive = true
    Promise.allSettled(ids.map((id) => fetchScan(id))).then((settled) => {
      if (!alive) return
      const next: Record<string, ScanEntry> = {}
      settled.forEach((res, i) => {
        next[ids[i]] =
          res.status === 'fulfilled' ? { kind: 'ok', byType: res.value.by_type } : { kind: 'failed' }
      })
      setScans(next)
    })
    return () => { alive = false }
  }, [ids])

  // canConfirm's model: a null entry (still loading, or failed) blocks confirm.
  const scanGate = useMemo(() => {
    const m: Record<string, Record<string, number> | null> = {}
    for (const id of ids) {
      const e = scans[id]
      m[id] = e?.kind === 'ok' ? e.byType : null
    }
    return m
  }, [ids, scans])

  const summary = useMemo(() => {
    const ok: Record<string, Record<string, number>> = {}
    for (const [id, counts] of Object.entries(scanGate)) if (counts) ok[id] = counts
    return gateSummary(ok)
  }, [scanGate])

  const loadingCount = ids.filter((id) => scans[id]?.kind === 'loading').length
  const failedCount = ids.filter((id) => scans[id]?.kind === 'failed').length

  const inFlight = phase.kind === 'uploading'
  const retryable = phase.kind === 'failed' && (phase.reason === 'busy' || phase.reason === 'sso')
  const showConfirm = phase.kind === 'gate' || inFlight || retryable
  const confirmEnabled = !inFlight && canConfirm(scanGate)
  const plural = ids.length === 1 ? 'session' : 'sessions'

  const confirm = () => {
    setPhase({ kind: 'uploading' })
    postSync(ids)
      .then((body) => setPhase({ kind: 'done', results: body.results }))
      .catch((e: unknown) => {
        if (e instanceof ApiError) {
          if (e.status === 409) setPhase({ kind: 'failed', reason: 'busy', message: e.message })
          else if (e.status === 503) setPhase({ kind: 'failed', reason: 'sso', message: e.message })
          else setPhase({ kind: 'failed', reason: 'rejected', message: e.message })
        } else {
          setPhase({ kind: 'failed', reason: 'network', message: NETWORK_MESSAGE })
        }
      })
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6"
      onClick={() => { if (!inFlight) onClose() }}
    >
      <div
        className="card flex max-h-[85vh] w-full max-w-2xl flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-ink-700 px-5 py-3">
          <h2 className="flex items-center gap-2 font-semibold text-white">
            <UploadCloud className="h-4 w-4 text-accent" /> Upload sessions to S3
          </h2>
          <button
            onClick={onClose}
            disabled={inFlight}
            title={inFlight ? 'Upload in progress' : 'Close'}
            className="text-zinc-500 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
          >
            ✕
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-5 text-sm">
          {phase.kind === 'done' ? (
            <Results ids={ids} runs={runs} results={phase.results} />
          ) : (
            <>
              {phase.kind === 'failed' && <FailBanner reason={phase.reason} message={phase.message} />}

              {failedCount > 0 && (
                <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-2.5 text-rose-200">
                  {failedCount} scan{failedCount === 1 ? '' : 's'} unavailable — upload is blocked
                  until every selected session has scan results.
                </p>
              )}

              <section>
                <h3 className="mb-2 text-[10px] uppercase tracking-wide text-zinc-500">
                  Scan findings across selection
                </h3>
                {loadingCount > 0 ? (
                  <div className="flex items-center gap-2 text-xs text-zinc-500">
                    <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-accent" />
                    Scanning {loadingCount} {loadingCount === 1 ? 'session' : 'sessions'}…
                  </div>
                ) : summary.rows.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-ink-700 px-3 py-3 text-center text-xs text-zinc-500">
                    no findings — caveats still apply
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {summary.rows.map((r) => (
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
                )}
              </section>

              <section>
                <h3 className="mb-2 text-[10px] uppercase tracking-wide text-zinc-500">
                  Selected {plural}
                </h3>
                <ul className="divide-y divide-ink-800 rounded-lg border border-ink-800">
                  {runs.map((r) => {
                    const entry = scans[r.id]
                    return (
                      <li key={r.id} className="flex items-center gap-3 px-3 py-2" title={r.id}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-xs font-medium text-zinc-200">
                            {r.codebase ?? '—'}
                          </span>
                          <span className="block truncate font-mono text-[11px] text-zinc-500">
                            {r.branch ?? '—'}
                          </span>
                        </span>
                        {entry?.kind === 'loading' && (
                          <span className="flex shrink-0 items-center gap-1.5 text-[11px] text-zinc-500">
                            <span className="h-2 w-2 animate-pulse rounded-full bg-accent" /> scanning…
                          </span>
                        )}
                        {entry?.kind === 'failed' && (
                          <span className="chip shrink-0 bg-rose-500/15 text-rose-300">scan unavailable</span>
                        )}
                        {entry?.kind === 'ok' && (
                          <span
                            className={clsx(
                              'chip shrink-0',
                              sum(entry.byType) > 0
                                ? 'bg-amber-500/15 text-amber-300'
                                : 'bg-emerald-500/15 text-emerald-300',
                            )}
                          >
                            {sum(entry.byType)} finding{sum(entry.byType) === 1 ? '' : 's'}
                          </span>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </section>

              <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-xs leading-relaxed text-amber-200">
                {SCAN_CAVEAT}
              </p>
            </>
          )}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-ink-700 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            disabled={inFlight}
            className="btn-ghost disabled:cursor-not-allowed disabled:opacity-40"
          >
            {phase.kind === 'gate' ? 'Cancel' : 'Close'}
          </button>
          {showConfirm && (
            <button
              type="button"
              onClick={confirm}
              disabled={!confirmEnabled}
              className="btn-primary disabled:cursor-not-allowed disabled:opacity-40"
            >
              {inFlight ? (
                <>
                  <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-white/80" />
                  Uploading {ids.length} {plural}…
                </>
              ) : phase.kind === 'failed' && phase.reason === 'busy' ? (
                'Retry upload'
              ) : (
                `Upload ${ids.length} ${plural} to S3`
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

function FailBanner({ reason, message }: { reason: FailReason; message: string }) {
  const rose = reason === 'rejected' || reason === 'network'
  const title =
    reason === 'rejected' ? 'Upload rejected — nothing was uploaded'
    : reason === 'busy' ? 'Sync already in progress'
    : reason === 'sso' ? 'AWS SSO preflight failed'
    : 'Backend unreachable'
  return (
    <div
      className={clsx(
        'space-y-1.5 rounded-lg border p-2.5',
        rose ? 'border-rose-500/30 bg-rose-500/10 text-rose-200' : 'border-amber-500/30 bg-amber-500/10 text-amber-200',
      )}
    >
      <p className="text-xs font-semibold">{title}</p>
      <p className="max-h-24 overflow-y-auto whitespace-pre-wrap break-all font-mono text-[11px]">
        {message}
      </p>
      {reason === 'busy' && (
        <p className="text-[11px]">Another upload batch is running — retry once it finishes.</p>
      )}
      {reason === 'sso' && (
        <p className="text-[11px]">
          Run <code className="rounded bg-ink-800 px-1 font-mono">aws sso login</code>, then confirm again.
        </p>
      )}
    </div>
  )
}

function Results({ ids, runs, results }: { ids: string[]; runs: Run[]; results: SyncResult[] }) {
  const runById = new Map(runs.map((r) => [r.id, r]))
  const okCount = ids.filter((id) => results.find((r) => r.session_id === id)?.ok).length
  return (
    <section>
      <p
        className={clsx(
          'mb-3 rounded-lg border p-2.5 text-xs',
          okCount === ids.length
            ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
            : 'border-amber-500/30 bg-amber-500/10 text-amber-200',
        )}
      >
        {okCount} of {ids.length} {ids.length === 1 ? 'session' : 'sessions'} uploaded.
      </p>
      <ul className="divide-y divide-ink-800 rounded-lg border border-ink-800">
        {ids.map((id) => {
          const run = runById.get(id)
          const res = results.find((r) => r.session_id === id)
          return (
            <li key={id} className="flex items-start gap-3 px-3 py-2" title={id}>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-xs font-medium text-zinc-200">
                  {run?.codebase ?? id}
                </span>
                <span className="block truncate font-mono text-[11px] text-zinc-500">
                  {run?.branch ?? '—'}
                </span>
              </span>
              {res == null ? (
                <span className="chip shrink-0 bg-rose-500/15 text-rose-300">no result returned</span>
              ) : res.ok ? (
                <span className="flex min-w-0 shrink-0 items-center gap-1.5">
                  <span className="chip bg-emerald-500/15 text-emerald-300">uploaded</span>
                  <span
                    className="max-w-[10rem] truncate font-mono text-[11px] text-zinc-500"
                    title={res.s3_key ? `${res.s3_key} · etag ${res.etag ?? '—'}` : res.etag}
                  >
                    {res.etag ?? '—'}
                  </span>
                </span>
              ) : (
                <span className="flex min-w-0 max-w-[60%] shrink-0 flex-col items-end gap-1">
                  <span className="chip bg-rose-500/15 text-rose-300">failed</span>
                  <span className="max-h-16 w-full overflow-y-auto whitespace-pre-wrap break-all rounded bg-ink-800/60 p-1.5 font-mono text-[11px] text-rose-200">
                    {res.error ?? 'unknown error'}
                  </span>
                </span>
              )}
            </li>
          )
        })}
      </ul>
    </section>
  )
}
