import * as dagre from '@dagrejs/dagre'
import type { AgentGraph, GraphEdge, GraphNode } from './types'

// Fixed node box — width/height MUST be set before dagre.layout so ranks/spacing
// are computed against the rendered size. Kept in one place so the adapter and
// the SVG renderer agree.
const NODE_W = 156
const NODE_H = 42

export interface PositionedNode extends GraphNode {
  /** dagre returns x/y as node CENTERS — kept as centers here. */
  x: number
  y: number
  width: number
  height: number
}

export interface PositionedEdge extends GraphEdge {
  points: { x: number; y: number }[]
}

export interface GraphLayout {
  nodes: PositionedNode[]
  edges: PositionedEdge[]
  /** Overall layout bounds (dagre-computed), for the SVG viewport. */
  width: number
  height: number
}

const EMPTY: GraphLayout = { nodes: [], edges: [], width: 0, height: 0 }

/** Pure, deterministic dagre adapter: `AgentGraph` → positioned nodes/edges.
 *  No clock/random — two calls on the same input return identical output. Sets
 *  node width/height before layout; dagre's x/y are node centers (kept as such).
 *  Empty/absent graph → empty layout; edges referencing missing nodes are
 *  dropped so a malformed graph never throws. */
export function layoutGraph(graph: AgentGraph | null | undefined): GraphLayout {
  if (!graph || graph.nodes.length === 0) return EMPTY

  // Typed graph so g.node()/g.edge() return dagre's labels (not `any`) — keeps
  // the point mapping below strongly typed under noImplicitAny.
  const g = new dagre.graphlib.Graph<dagre.GraphLabel, dagre.NodeLabel, dagre.EdgeLabel>()
  g.setGraph({ rankdir: 'TB', nodesep: 36, ranksep: 52, marginx: 12, marginy: 12 })
  g.setDefaultEdgeLabel(() => ({}))

  for (const n of graph.nodes) g.setNode(n.id, { width: NODE_W, height: NODE_H })

  const ids = new Set(graph.nodes.map((n) => n.id))
  const edges = graph.edges.filter((e) => ids.has(e.from) && ids.has(e.to))
  for (const e of edges) g.setEdge(e.from, e.to)

  dagre.layout(g)

  const nodes: PositionedNode[] = graph.nodes.map((n) => {
    const p = g.node(n.id)
    return {
      ...n,
      x: p?.x ?? 0,
      y: p?.y ?? 0,
      width: p?.width ?? NODE_W,
      height: p?.height ?? NODE_H,
    }
  })

  const positionedEdges: PositionedEdge[] = edges.map((e) => {
    const el = g.edge(e.from, e.to)
    return { ...e, points: (el?.points ?? []).map((pt) => ({ x: pt.x, y: pt.y })) }
  })

  const gl = g.graph()
  return { nodes, edges: positionedEdges, width: gl?.width ?? 0, height: gl?.height ?? 0 }
}

/** SHAPE guard for an untrusted `agentGraph` payload field (GRAPH-001). Returns
 *  the graph only when it has array `nodes`/`edges`; otherwise `null`. This is
 *  NOT a cycle check — dagre lays out cycles/self-loops/dup-ids fine (layoutGraph
 *  handles those). Its sole job is to keep a malformed payload (`{}`,
 *  `{nodes:null}`, a string, …) from reaching `layoutGraph`, whose `nodes.length`
 *  read would throw. Wire it at the parse seam in `dataset.tsx`. */
export function safeAgentGraph(raw: unknown): AgentGraph | null {
  if (!raw || typeof raw !== 'object') return null
  const g = raw as { nodes?: unknown; edges?: unknown }
  if (!Array.isArray(g.nodes) || !Array.isArray(g.edges)) return null
  return { nodes: g.nodes as GraphNode[], edges: g.edges as GraphEdge[] }
}
