/** Nav rail data + landing-route resolver (plan 04, DEC-007).
 *
 *  DEC-007 collapses the sidebar down to 4 rail destinations — Sessions,
 *  Showcase, and Tasks drop out of the nav rail (they stay URL-reachable,
 *  DEC-003 — nothing is deleted). Guided tour remains the existing footer
 *  button, not a `NAV_ITEMS` entry, bringing the total to 5 nav
 *  destinations.
 *
 *  Kept dependency-free (no react-router import) so it can be asserted by
 *  `nav.test.ts` without a jsdom/component harness.
 */

import { ListTree, BarChart3, Upload as UploadIcon, Rocket, type LucideIcon } from 'lucide-react'

export const NAV_ITEMS: { to: string; label: string; Icon: LucideIcon; end?: boolean }[] = [
  { to: '/capture', label: 'Capture logs', Icon: ListTree },
  { to: '/insights', label: 'AFT insights', Icon: BarChart3 },
  { to: '/upload', label: 'Upload', Icon: UploadIcon },
  { to: '/quickstart', label: 'Quick start', Icon: Rocket },
]

/** Resolve the app's landing route. `/` and the legacy `/sessions` path both
 *  land on the new `/capture` rail item; every other path passes through
 *  unchanged. */
export function resolveLanding(path: string): string {
  return path === '/' || path === '/sessions' ? '/capture' : path
}
