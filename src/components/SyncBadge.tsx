import { syncBadgeState, SYNC_BADGE_STYLES, type SyncStatus } from '../lib/theme'

/** 3-state sync badge (Contract E, plan 04) — `annotationsSynced` dominates
 *  a plain `syncStatus` match; see `syncBadgeState` in `lib/theme.ts`. */
export function SyncBadge({
  syncStatus,
  annotationsSynced,
}: {
  syncStatus?: SyncStatus
  annotationsSynced?: boolean
}) {
  const s = SYNC_BADGE_STYLES[syncBadgeState(syncStatus, annotationsSynced)]
  return (
    <span className={`chip ${s.cls}`} title={s.label}>
      {s.glyph} {s.label}
    </span>
  )
}
