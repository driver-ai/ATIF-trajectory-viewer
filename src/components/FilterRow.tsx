import type { FilterState } from '../lib/traceExplorer'
import type { SyncStatus } from '../lib/theme'

const SYNC_OPTIONS: (SyncStatus | 'all')[] = ['all', 'synced', 'pending', 'missing']

/** Filter row (`research/01` §2.4) — renders on all tabs; narrows the active
 *  table via `filterRows` over `{query, syncStatus, erroredOnly}`. */
export function FilterRow({
  filter,
  onChange,
}: {
  filter: FilterState
  onChange: (next: FilterState) => void
}) {
  return (
    <div className="mx-8 mt-4 flex flex-wrap items-center gap-2">
      <input
        type="text"
        value={filter.query}
        onChange={(e) => onChange({ ...filter, query: e.target.value })}
        placeholder="⌕ Search by anything"
        className="max-w-[280px] flex-1 rounded-lg border border-line bg-ink-900 px-3 py-1.5 text-sm text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:ring-1 focus:ring-accent"
      />
      <select
        value={filter.syncStatus}
        onChange={(e) => onChange({ ...filter, syncStatus: e.target.value as SyncStatus | 'all' })}
        className="rounded-lg border border-line bg-ink-900 px-2 py-1.5 text-sm text-zinc-300"
      >
        {SYNC_OPTIONS.map((s) => (
          <option key={s} value={s}>
            {s === 'all' ? 'All statuses' : s}
          </option>
        ))}
      </select>
      <label className="flex items-center gap-1.5 text-sm text-zinc-400">
        <input
          type="checkbox"
          checked={filter.erroredOnly}
          onChange={(e) => onChange({ ...filter, erroredOnly: e.target.checked })}
          className="h-3.5 w-3.5 accent-accent"
        />
        Errors only
      </label>
    </div>
  )
}

export default FilterRow
