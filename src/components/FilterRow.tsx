import type { FilterState, Tab } from '../lib/traceExplorer'
import { SPAN_TYPE_STYLES, type SyncStatus } from '../lib/theme'
import type { SpanType } from '../lib/types'

const SYNC_OPTIONS: (SyncStatus | 'all')[] = ['all', 'synced', 'pending', 'missing']
const SPAN_TYPE_OPTIONS: (SpanType | 'all')[] = ['all', 'llm_call', 'tool', 'subagent', 'general']

/** Filter row (`research/01` §2.4) — renders on all tabs; narrows the active
 *  table via `filterRows` over `{query, syncStatus, erroredOnly}`. Plan 07,
 *  Task 6 adds a 4th control, the span-type `<select>`, gated on `activeTab
 *  === 'spans'` — Threads/Traces render the original three controls
 *  unchanged and never touch `filter.type`. */
export function FilterRow({
  filter,
  onChange,
  activeTab,
}: {
  filter: FilterState
  onChange: (next: FilterState) => void
  activeTab: Tab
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
      {activeTab === 'spans' && (
        <select
          value={filter.type ?? 'all'}
          onChange={(e) => onChange({ ...filter, type: e.target.value as SpanType | 'all' })}
          className="rounded-lg border border-line bg-ink-900 px-2 py-1.5 text-sm text-zinc-300"
        >
          {SPAN_TYPE_OPTIONS.map((t) => (
            <option key={t} value={t}>
              {t === 'all' ? 'All types' : SPAN_TYPE_STYLES[t].label}
            </option>
          ))}
        </select>
      )}
    </div>
  )
}

export default FilterRow
