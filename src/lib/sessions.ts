import type { Dataset, Run } from './types'
import type { SyncStatus } from './theme'

// DEC-016 — declared once in theme.ts; re-exported here so existing imports
// (`import { type SyncStatus } from './sessions'`) keep working unchanged.
export type { SyncStatus }

/** Scan finding types marked low-signal in the honest gate. */
export const LOW_SIGNAL_TYPES: ReadonlySet<string> = new Set([
  'High-entropy string',
  'Secret-ish assignment',
])

/** Sync chip classes, following STATUS_STYLES' shape (format.ts). */
export const SYNC_STYLES: Record<SyncStatus, string> = {
  synced: 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30',
  pending: 'bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30',
  missing: 'bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30',
}

export interface GateRow {
  type: string
  count: number
  lowSignal: boolean
}

export interface GateSummary {
  /** Sorted high-signal first, then by count desc. */
  rows: GateRow[]
  highSignalTotal: number
  lowSignalTotal: number
  sessionCount: number
}

/** Capture-session runs from the dataset, newest `lastSeen` first (missing last). */
export function sessionRuns(d: Dataset | null): Run[] {
  if (!d) return []
  return d.runs
    .filter((r) => r.sessionId != null)
    .sort((a, b) => {
      const ta = a.lastSeen ? Date.parse(a.lastSeen) : NaN
      const tb = b.lastSeen ? Date.parse(b.lastSeen) : NaN
      const aValid = Number.isFinite(ta)
      const bValid = Number.isFinite(tb)
      if (aValid && bValid) return tb - ta
      if (aValid) return -1
      if (bValid) return 1
      return 0
    })
}

/** A thread of session runs sharing one `groupKey` (branch-derived), for the
 *  Sessions list's group headers. */
export interface ThreadGroup {
  groupKey: string | null
  /** Branch-derived label shown on the header; ungrouped → "Ungrouped". */
  label: string
  runs: Run[]
}

/** Cluster session runs into threads by `groupKey`, preserving the input's
 *  newest-first order both within each group and across groups (ordered by first
 *  appearance). Runs with no `groupKey` (null or absent) collapse into a single
 *  "Ungrouped" bucket. Pure — the caller keeps operating selection/gate over the
 *  flat run set; this only supplies display grouping. */
export function groupByThread(runs: Run[]): ThreadGroup[] {
  const groups = new Map<string | null, ThreadGroup>()
  for (const r of runs) {
    const gk = r.groupKey ?? null
    let g = groups.get(gk)
    if (!g) {
      g = { groupKey: gk, label: gk == null ? 'Ungrouped' : (r.branch ?? gk), runs: [] }
      groups.set(gk, g)
    }
    g.runs.push(r)
  }
  return [...groups.values()]
}

/** Aggregate per-session `by_type` scan maps into the gate table model. */
export function gateSummary(scans: Record<string, Record<string, number>>): GateSummary {
  const totals = new Map<string, number>()
  for (const byType of Object.values(scans)) {
    for (const [type, count] of Object.entries(byType)) {
      totals.set(type, (totals.get(type) ?? 0) + count)
    }
  }
  const rows: GateRow[] = [...totals.entries()].map(([type, count]) => ({
    type,
    count,
    lowSignal: LOW_SIGNAL_TYPES.has(type),
  }))
  rows.sort((a, b) => {
    if (a.lowSignal !== b.lowSignal) return a.lowSignal ? 1 : -1
    if (b.count !== a.count) return b.count - a.count
    return a.type.localeCompare(b.type)
  })
  let highSignalTotal = 0
  let lowSignalTotal = 0
  for (const row of rows) {
    if (row.lowSignal) lowSignalTotal += row.count
    else highSignalTotal += row.count
  }
  return { rows, highSignalTotal, lowSignalTotal, sessionCount: Object.keys(scans).length }
}

/** Add `id` to the selection if absent, remove it if present. Returns a new Set. */
export function toggleId(sel: ReadonlySet<string>, id: string): Set<string> {
  const next = new Set(sel)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  return next
}

/** Tri-state select-all over the uploadable subset: none/some selected →
 *  select all uploadable; all selected → clear. Returns a new Set. */
export function toggleAll(sel: ReadonlySet<string>, uploadableIds: string[]): Set<string> {
  const allSelected = uploadableIds.length > 0 && uploadableIds.every((id) => sel.has(id))
  return allSelected ? new Set() : new Set(uploadableIds)
}

/** Intersect the selection with the fresh uploadable ids. Returns a new Set. */
export function pruneSelection(sel: ReadonlySet<string>, uploadableIds: string[]): Set<string> {
  return new Set(uploadableIds.filter((id) => sel.has(id)))
}

/** Compact relative age ("5m" / "3h" / "2d"); null or unparsable → "—";
 *  under a minute and future timestamps clamp to "now". */
export function relAge(iso: string | null): string {
  if (!iso) return '—'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return '—'
  const mins = Math.floor((Date.now() - t) / 60_000)
  if (mins < 1) return 'now'
  if (mins < 60) return `${mins}m`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours}h`
  return `${Math.floor(hours / 24)}d`
}

/** True iff every selected id has scan counts — a null entry (scan still
 *  loading, or failed) blocks confirmation. */
export function canConfirm(scans: Record<string, Record<string, number> | null>): boolean {
  return Object.values(scans).every((counts) => counts !== null)
}

/** Why a run isn't selectable for upload; null when it is uploadable. */
export function uploadBlockReason(r: Run): string | null {
  if (r.uploadable) return null
  if (r.syncStatus === 'synced') return 'already synced'
  if (r.branch == null) return 'not branch-grouped'
  if (r.syncStatus === 'missing') return 'artifact missing'
  return 'not uploadable'
}
