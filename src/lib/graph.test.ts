import { describe, it, expect } from 'vitest'
import type { AgentGraph } from './types'
import { layoutGraph, safeAgentGraph } from './graph'

describe('layoutGraph', () => {
  const graph: AgentGraph = {
    nodes: [
      { id: 'root', label: 'session', kind: 'root' },
      { id: 'a', label: 'subagent a', kind: 'subagent', trajId: 'a' },
      { id: 'b', label: 'subagent b', kind: 'subagent', trajId: 'b' },
    ],
    edges: [
      { from: 'root', to: 'a' },
      { from: 'root', to: 'b' },
    ],
  }

  it('layoutGraph_deterministic', () => {
    const l1 = layoutGraph(graph)
    const l2 = layoutGraph(graph)
    // Determinism: two in-process calls produce byte-identical positioned output
    // (never assert hardcoded pixel coords — they shift across dagre versions).
    expect(l1).toEqual(l2)

    // Structural invariants.
    expect(l1.nodes).toHaveLength(3)
    expect(l1.edges).toHaveLength(2)
    expect(l1.nodes.map((n) => n.id).sort()).toEqual(['a', 'b', 'root'])
    for (const n of l1.nodes) {
      expect(n.width).toBeGreaterThan(0)
      expect(n.height).toBeGreaterThan(0)
      expect(Number.isFinite(n.x)).toBe(true)
      expect(Number.isFinite(n.y)).toBe(true)
    }
    // Node identity (label/kind/trajId) preserved through the layout.
    const a = l1.nodes.find((n) => n.id === 'a')!
    expect(a.label).toBe('subagent a')
    expect(a.kind).toBe('subagent')
    expect(a.trajId).toBe('a')
    // Edges carry poly-line points.
    for (const e of l1.edges) expect(e.points.length).toBeGreaterThan(0)
    // rankdir TB → the root ranks above its children (smaller y is higher).
    const root = l1.nodes.find((n) => n.id === 'root')!
    for (const cy of l1.nodes.filter((n) => n.id !== 'root').map((n) => n.y)) {
      expect(root.y).toBeLessThan(cy)
    }
    // Overall bounds are positive.
    expect(l1.width).toBeGreaterThan(0)
    expect(l1.height).toBeGreaterThan(0)
  })

  it('empty and malformed graphs degrade to an empty layout', () => {
    const empty = { nodes: [], edges: [], width: 0, height: 0 }
    expect(layoutGraph(null)).toEqual(empty)
    expect(layoutGraph(undefined)).toEqual(empty)
    expect(layoutGraph({ nodes: [], edges: [] })).toEqual(empty)

    // Edges referencing missing nodes are dropped, never thrown.
    const g = layoutGraph({
      nodes: [{ id: 'only', label: 'only', kind: 'root' }],
      edges: [{ from: 'only', to: 'ghost' }],
    })
    expect(g.nodes).toHaveLength(1)
    expect(g.edges).toHaveLength(0)
  })
})

describe('safeAgentGraph', () => {
  const validGraph: AgentGraph = {
    nodes: [
      { id: 'root', label: 'session', kind: 'root' },
      { id: 'a', label: 'subagent a', kind: 'subagent', trajId: 'a' },
    ],
    edges: [{ from: 'root', to: 'a' }],
  }

  it('passes a valid graph through unchanged', () => {
    expect(safeAgentGraph(validGraph)).toEqual(validGraph)
  })

  // Shape guard only — these are exactly the malformed shapes that make
  // layoutGraph throw (missing/non-array nodes, non-object input). Cycles
  // are NOT checked here; see the dedicated test below.
  it.each<[string, unknown]>([
    ['empty object', {}],
    ['nodes: null', { nodes: null, edges: [] }],
    ['edges: null', { nodes: [{ id: 'a', label: 'a', kind: 'root' }], edges: null }],
    ['nodes: non-array object', { nodes: {}, edges: [] }],
    ['null', null],
    ['undefined', undefined],
    ['a string', 'not a graph'],
    ['a number', 42],
    ['a boolean', true],
    ['an array', []],
  ])('returns null for invalid shape: %s', (_label, raw) => {
    expect(safeAgentGraph(raw)).toBeNull()
  })

  // Cyclic input is a PASS, not a null — dagre handles cycles fine, so the
  // guard must not reject them. safeAgentGraph is a shape check only.
  it('passes cyclic / self-loop / duplicate-id graphs through, and layoutGraph lays them out without throwing', () => {
    const twoCycle: AgentGraph = {
      nodes: [
        { id: 'a', label: 'a', kind: 'subagent' },
        { id: 'b', label: 'b', kind: 'subagent' },
      ],
      edges: [
        { from: 'a', to: 'b' },
        { from: 'b', to: 'a' },
      ],
    }
    const selfLoop: AgentGraph = {
      nodes: [{ id: 'a', label: 'a', kind: 'subagent' }],
      edges: [{ from: 'a', to: 'a' }],
    }
    const dupId: AgentGraph = {
      nodes: [
        { id: 'x', label: 'first', kind: 'subagent' },
        { id: 'x', label: 'second', kind: 'subagent' },
      ],
      edges: [],
    }

    for (const g of [twoCycle, selfLoop, dupId]) {
      const safe = safeAgentGraph(g)
      expect(safe).toEqual(g)
      expect(() => layoutGraph(safe)).not.toThrow()
    }
  })
})
