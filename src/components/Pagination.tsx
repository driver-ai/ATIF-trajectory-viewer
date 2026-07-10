/** Shared pagination footer (DEC-021) — plan 06 uses it in CLIENT mode
 *  (Threads/Traces slice an already-loaded in-memory list via `paginate`);
 *  plan 07 reuses this same component in SERVER mode (offset/limit/total over
 *  `/api/spans`). `page` is 0-indexed; the footer displays it 1-indexed. */
export function Pagination({
  page,
  pageCount,
  onPage,
}: {
  page: number
  pageCount: number
  onPage: (page: number) => void
}) {
  return (
    <div className="flex items-center justify-end gap-3 border-t border-line bg-ink-900/60 px-8 py-2.5 text-xs text-zinc-400">
      <button
        type="button"
        className="btn-ghost px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40"
        onClick={() => onPage(page - 1)}
        disabled={page <= 0}
      >
        ← Prev
      </button>
      <span className="tabular-nums">
        Page {page + 1} of {pageCount}
      </span>
      <button
        type="button"
        className="btn-ghost px-2 py-1 text-xs disabled:cursor-not-allowed disabled:opacity-40"
        onClick={() => onPage(page + 1)}
        disabled={page >= pageCount - 1}
      >
        Next →
      </button>
    </div>
  )
}

export default Pagination
