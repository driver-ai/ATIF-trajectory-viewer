/** Multi-select gated-sync bar (`research/01` §2.6, Traces only, when
 *  `selCount > 0`). Only raises `onUpload` up to the parent (`TraceExplorer`),
 *  which opens the existing `<GateModal>` — this component never calls the
 *  egress primitive itself (egress-governance guardrail). Copy mirrors
 *  `/drvr:capture-sync`'s reassurance language. */
export function SyncBar({
  selCount,
  total,
  onUpload,
}: {
  selCount: number
  total: number
  onUpload: () => void
}) {
  if (selCount === 0) return null
  return (
    <div className="mx-8 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-accent/30 bg-accent/10 px-4 py-2.5">
      <div className="flex flex-wrap items-center gap-3">
        <span className="text-sm font-semibold text-[#c3caff]">
          {selCount} of {total} selected
        </span>
        <span className="text-xs text-zinc-400">
          PII scan runs before egress · aggregate counts only · single-flight, idempotent
        </span>
      </div>
      <button type="button" className="btn-primary" onClick={onUpload}>
        Sync {selCount} to S3
      </button>
    </div>
  )
}

export default SyncBar
