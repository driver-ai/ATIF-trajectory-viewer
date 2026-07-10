import { useMemo } from 'react'
import clsx from 'clsx'
import { layoutGraph } from '../lib/graph'
import type { AgentGraph } from '../lib/types'

// ---------------------------------------------------------------------------
// Agent-graph panel — renders the synthesized subagent-spawn DAG (plan 03's
// agentGraph, dagre-laid-out by lib/graph.ts) as SVG in the fork's dark style.
// Docks beneath the span tree (wired in Task 9). Hidden when there's no spawn
// DAG — pre-v2 / benchmark / single-agent runs pass an empty graph and render
// nothing (graceful degradation, no crash).
// ---------------------------------------------------------------------------

const PAD = 10

/** Node box fill/stroke by kind; unknown kinds fall back to a neutral chip. */
const KIND_STYLES: Record<string, string> = {
  root: 'fill-violet-500/15 stroke-violet-400/50',
  subagent: 'fill-sky-500/15 stroke-sky-400/40',
  agent: 'fill-sky-500/15 stroke-sky-400/40',
}
const KIND_FALLBACK = 'fill-ink-800 stroke-ink-600'

function truncate(label: string, max = 22): string {
  return label.length > max ? `${label.slice(0, max - 1)}…` : label
}

export default function AgentGraphPanel({ graph }: { graph?: AgentGraph }): JSX.Element | null {
  const layout = useMemo(() => layoutGraph(graph), [graph])

  // No spawn DAG to show → render nothing (contract: agentGraph is
  // {nodes:[],edges:[]} for runs without subagents; also guards single-node graphs).
  if (layout.nodes.length === 0 || layout.edges.length === 0) return null

  return (
    <div className="border-t border-ink-700 bg-ink-950/60">
      <div className="px-3 py-1.5 text-xs uppercase tracking-wide text-zinc-500">Agent graph</div>
      <div className="max-h-64 overflow-auto p-2">
        <svg
          width={layout.width + PAD * 2}
          height={layout.height + PAD * 2}
          role="img"
          aria-label="Subagent spawn graph"
          className="max-w-full"
        >
          <defs>
            <marker
              id="agentgraph-arrow"
              viewBox="0 0 10 10"
              refX={9}
              refY={5}
              markerWidth={6}
              markerHeight={6}
              orient="auto-start-reverse"
            >
              <path d="M0,0 L10,5 L0,10 z" className="fill-ink-500" />
            </marker>
          </defs>
          <g transform={`translate(${PAD},${PAD})`}>
            {layout.edges.map((e, i) => (
              <polyline
                key={`${e.from}-${e.to}-${i}`}
                points={e.points.map((p) => `${p.x},${p.y}`).join(' ')}
                fill="none"
                strokeWidth={1.5}
                className="stroke-ink-500"
                markerEnd="url(#agentgraph-arrow)"
              />
            ))}
            {layout.nodes.map((n) => (
              <g key={n.id} transform={`translate(${n.x - n.width / 2},${n.y - n.height / 2})`}>
                <rect
                  width={n.width}
                  height={n.height}
                  rx={8}
                  strokeWidth={1}
                  className={clsx(KIND_STYLES[n.kind] ?? KIND_FALLBACK)}
                />
                <text
                  x={n.width / 2}
                  y={n.height / 2}
                  textAnchor="middle"
                  dominantBaseline="central"
                  className="fill-zinc-200 text-[11px]"
                >
                  {truncate(n.label)}
                </text>
              </g>
            ))}
          </g>
        </svg>
      </div>
    </div>
  )
}
