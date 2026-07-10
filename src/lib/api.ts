/** Same-origin client for the local capture backend (`/api/*`). */

import type { Aggregation, SpansPage } from './types'

export interface ScanCounts {
  session_id: string
  by_type: Record<string, number>
}

export interface SyncResult {
  session_id: string
  ok: boolean
  s3_key?: string
  etag?: string
  error?: string
}

/** The annotations-sync route (`POST /api/sessions/<id>/annotations/sync`) returns
 *  a FLAT single object — not the batch `{results}` of `/api/sync` — because it is
 *  single-session (capture-viewer DEC-032). An unchanged sha rides back
 *  `{ok:true, noop:true}`; an upload/KMS failure `{ok:false, error}` at 200
 *  (continue-on-error), so only guard/transport failures (404/409/503) throw. */
export interface AnnotationsSyncResult {
  ok: boolean
  s3_key?: string
  etag?: string
  noop?: boolean
  error?: string
}

/** Thrown on any non-OK API response: `status` is structured (callers branch
 *  on 404/409/503 without parsing text) and the message carries the status
 *  plus a slice of the response body. Network-level failures (dead backend)
 *  are NOT wrapped — fetch's rejection propagates unchanged. */
export class ApiError extends Error {
  status: number

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
  }
}

export async function parseOk<T>(res: Response, label: string): Promise<T> {
  if (!res.ok) {
    throw new ApiError(res.status, `${label} ${res.status}: ${(await res.text()).slice(0, 300)}`)
  }
  return (await res.json()) as T
}

export async function fetchScan(sessionId: string): Promise<ScanCounts> {
  const res = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}/scan`)
  return parseOk<ScanCounts>(res, 'scan')
}

export async function postSync(sessionIds: string[]): Promise<{ results: SyncResult[] }> {
  const res = await fetch('/api/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ session_ids: sessionIds, confirm: true }),
  })
  return parseOk<{ results: SyncResult[] }>(res, 'sync')
}

/** Contract B (plan 02, plugin-side) — index-only + ledger aggregation across
 *  all three tabs (Threads/Traces/Spans) in one payload; `cache: 'no-store'`
 *  so a stale browser cache never masks a post-sync refresh. */
export async function fetchAggregation(): Promise<Aggregation> {
  return parseOk<Aggregation>(await fetch('/api/aggregation', { cache: 'no-store' }), 'aggregation')
}

/** Contract C (plan 07, plugin-side) — paginated spans list for the Spans tab.
 *  `type`/`q` are intentionally absent from the query: the server ignores them
 *  entirely (DEC-010) — those filters are applied client-side (see
 *  filterSpansClientSide). `session` is the one server-side fast path, carried
 *  only when a caller drills into a single session's spans. */
export async function fetchSpans(
  offset: number,
  limit: number,
  filters?: { session?: string },
): Promise<SpansPage> {
  const q = new URLSearchParams({ offset: String(offset), limit: String(limit) })
  if (filters?.session) q.set('session', filters.session)
  const res = await fetch(`/api/spans?${q}`, { cache: 'no-store' })
  return parseOk<SpansPage>(res, 'spans')
}
