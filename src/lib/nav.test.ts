import { describe, it, expect } from 'vitest'
import { NAV_ITEMS, resolveLanding } from './nav'

// jsdom-free: assert the pure nav.ts exports. App.tsx's <Navigate> redirects
// mirror resolveLanding (index -> /capture, /sessions -> /capture; /sessions/:id
// and /overview pass through) but the JSX <Routes> can't be introspected without
// a component harness, so resolveLanding is the assertable source of truth.

describe('NAV_ITEMS', () => {
  it('has 4 rail destinations (DEC-007; guided tour stays a footer button)', () => {
    expect(NAV_ITEMS.length).toBe(4)
  })
})

describe('resolveLanding', () => {
  it("lands / on /capture", () => {
    expect(resolveLanding('/')).toBe('/capture')
  })

  it("redirects the legacy /sessions list to /capture", () => {
    expect(resolveLanding('/sessions')).toBe('/capture')
  })

  it('leaves a session detail path unchanged', () => {
    expect(resolveLanding('/sessions/abc')).toBe('/sessions/abc')
  })

  it('is identity for other paths', () => {
    expect(resolveLanding('/overview')).toBe('/overview')
  })
})
