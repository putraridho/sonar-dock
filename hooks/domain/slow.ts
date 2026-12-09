// The slowest calls of the session: the few that took longest, kept past the activity log's reach.

import type { Mark, Stats } from '../../types'

export type Slow = NonNullable<Stats['slow']>

/** How many calls are kept: the quickest go first. */
export const SLOW_LIMIT = 10
/** A call under this is never slow, so a short session lists none rather than its quickest few. */
export const SLOW_FLOOR_MS = 1000

// The list with `call` in its place by duration, longest first; past SLOW_LIMIT the shortest drops.
// A tie keeps the earlier call ahead. Calls under SLOW_FLOOR_MS leave the list as it was.
export function slowed(slow: Slow, call: Mark & { ms: number }): Slow {
  if (call.ms < SLOW_FLOOR_MS) return slow
  const at = slow.findIndex(m => (m.ms ?? 0) < call.ms)
  const next = at === -1 ? [...slow, call] : [...slow.slice(0, at), call, ...slow.slice(at)]
  return next.slice(0, SLOW_LIMIT)
}
