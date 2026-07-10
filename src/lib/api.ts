/** Same-origin client for the local capture backend (`/api/*`). */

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
