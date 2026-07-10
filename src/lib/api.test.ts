import { describe, it, expect, vi, afterEach } from 'vitest'
import { ApiError, fetchAggregation, fetchScan, postSync } from './api'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('api client', () => {
  it('postSync_and_fetchScan_error_paths', async () => {
    // fetchScan happy path: parses the ScanCounts DTO from a same-origin path.
    const scanBody = { session_id: 'abc', by_type: { 'Email address': 2 } }
    const scanOk = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response(JSON.stringify(scanBody), { status: 200 })
    })
    vi.stubGlobal('fetch', scanOk)
    await expect(fetchScan('abc')).resolves.toEqual(scanBody)
    expect(scanOk).toHaveBeenCalledTimes(1)
    expect(scanOk.mock.calls[0][0]).toBe('/api/sessions/abc/scan')

    // postSync happy path: parses results, POSTs the contract body with an
    // explicit JSON Content-Type (asserted on the captured mock call).
    const syncBody = { results: [{ session_id: 'abc', ok: true, s3_key: 'k', etag: 'e' }] }
    const syncOk = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response(JSON.stringify(syncBody), { status: 200 })
    })
    vi.stubGlobal('fetch', syncOk)
    await expect(postSync(['abc', 'def'])).resolves.toEqual(syncBody)
    expect(syncOk).toHaveBeenCalledTimes(1)
    const [syncUrl, syncInit] = syncOk.mock.calls[0]
    expect(syncUrl).toBe('/api/sync')
    expect(syncInit?.method).toBe('POST')
    expect((syncInit?.headers as Record<string, string>)['Content-Type']).toBe(
      'application/json',
    )
    expect(JSON.parse(String(syncInit?.body))).toEqual({
      session_ids: ['abc', 'def'],
      confirm: true,
    })

    // Non-OK response -> ApiError with structured .status + body slice in message.
    const notFound = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response('artifact missing', { status: 404 })
    })
    vi.stubGlobal('fetch', notFound)
    const err404 = await fetchScan('abc').catch((e: unknown) => e)
    expect(err404).toBeInstanceOf(ApiError)
    expect((err404 as ApiError).status).toBe(404)
    expect((err404 as ApiError).message).toContain('404')
    expect((err404 as ApiError).message).toContain('artifact missing')

    const conflict = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response('sync already in progress', { status: 409 })
    })
    vi.stubGlobal('fetch', conflict)
    const err409 = await postSync(['abc']).catch((e: unknown) => e)
    expect(err409).toBeInstanceOf(ApiError)
    expect((err409 as ApiError).status).toBe(409)
    expect((err409 as ApiError).message).toContain('409')
    expect((err409 as ApiError).message).toContain('sync already in progress')

    // Rejected fetch (network TypeError — dead backend) propagates as a
    // NON-ApiError with a distinguishable message.
    const dead = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      throw new TypeError('fetch failed')
    })
    vi.stubGlobal('fetch', dead)
    const netErr = await fetchScan('abc').catch((e: unknown) => e)
    expect(netErr).toBeInstanceOf(TypeError)
    expect(netErr).not.toBeInstanceOf(ApiError)
    expect((netErr as Error).message).toBe('fetch failed')

    const netErrSync = await postSync(['abc']).catch((e: unknown) => e)
    expect(netErrSync).toBeInstanceOf(TypeError)
    expect(netErrSync).not.toBeInstanceOf(ApiError)
  })

  it('fetchAggregation_parses_contract_b_and_error_paths', async () => {
    // Happy path: parses the Contract B Aggregation payload from a
    // same-origin, cache-busted GET — mirrors fetchScan's relative-URL
    // assertion style (no BASE_URL concept in this codebase).
    const aggBody = {
      generatedAt: '2026-07-10T00:00:00Z',
      windowDays: 30,
      tabs: {
        threads: {
          count: 8,
          countDeltaWeek: 2,
          errorRate: null,
          avgDurationSec: 6098,
          totalCostUsd: 154.17,
          histogram: { buckets: [{ date: '2026-06-11', count: 1 }], max: 3 },
        },
        traces: {
          count: 18,
          countDeltaWeek: 5,
          errorRate: 0.0,
          errorRateDeltaPp: 0.0,
          avgDurationSec: 3098,
          totalCostUsd: 154.17,
          histogram: { buckets: [{ date: '2026-06-11', count: 1 }], max: 906 },
        },
        spans: {
          count: 2431,
          countDeltaWeek: 40,
          errorRate: 0.004,
          errorRateDeltaPp: 0.1,
          avgDurationSec: 28,
          totalCostUsd: 154.17,
          histogram: { buckets: [{ date: '2026-06-11', count: 1 }], max: 906 },
        },
      },
      threadRollups: [
        {
          threadKey: 'branch:owner/main',
          codebase: 'driver',
          branch: 'main',
          sessionCount: 3,
          stepCount: 314,
          durationSec: 6098,
          tokensTotal: 267800,
          costUsd: 18.85,
          lastActiveAt: '2026-07-10T00:00:00Z',
          syncStatus: 'synced',
          annotationsSynced: true,
        },
      ],
    }
    const aggOk = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response(JSON.stringify(aggBody), { status: 200 })
    })
    vi.stubGlobal('fetch', aggOk)
    await expect(fetchAggregation()).resolves.toEqual(aggBody)
    expect(aggOk).toHaveBeenCalledTimes(1)
    // Exact relative URL — no BASE_URL, no absolute origin.
    expect(aggOk.mock.calls[0][0]).toBe('/api/aggregation')

    // Non-OK response (e.g. 404 in a static build w/ no backend) -> ApiError.
    const notFound = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      return new Response('not found', { status: 404 })
    })
    vi.stubGlobal('fetch', notFound)
    const err404 = await fetchAggregation().catch((e: unknown) => e)
    expect(err404).toBeInstanceOf(ApiError)
    expect((err404 as ApiError).status).toBe(404)
    expect((err404 as ApiError).message).toContain('404')

    // Rejected fetch (network TypeError — dead backend) propagates as a
    // NON-ApiError, same as fetchScan/postSync's network-failure path.
    const dead = vi.fn(async (_input: unknown, _init?: RequestInit) => {
      throw new TypeError('fetch failed')
    })
    vi.stubGlobal('fetch', dead)
    const netErr = await fetchAggregation().catch((e: unknown) => e)
    expect(netErr).toBeInstanceOf(TypeError)
    expect(netErr).not.toBeInstanceOf(ApiError)
    expect((netErr as Error).message).toBe('fetch failed')
  })
})
