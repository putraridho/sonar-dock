// The costliest turns of the session: the few that spent most, kept for the pane and the debrief.

import type { Stats } from '../../types'
import { PROMPT_KIND } from './calls'

export type Costly = NonNullable<Stats['costly']>

/** How many turns are kept: the cheapest go first. */
export const COSTLY_LIMIT = 5
/** A turn under this is not costly: half a cent is what the totals can still show as a cent. */
export const COSTLY_FLOOR_USD = 0.005
/** A prompt is kept to this many characters. */
export const PROMPT_KEPT = 80

// What a turn cost: the spend now less the spend when it began; null when either is unknown, or
// next to nothing was spent.
export function turnCost(usdNow: number | null, usdAtStart: number | null): number | null {
  if (usdNow === null || usdAtStart === null) return null
  const usd = usdNow - usdAtStart
  // The tolerance is for sums that land a hair under (1.005 - 1).
  return usd + 1e-9 >= COSTLY_FLOOR_USD ? usd : null
}

// The list with `turn` in its place by cost, costliest first; past COSTLY_LIMIT the cheapest drops.
// A tie keeps the earlier turn ahead, and a turn already there (the same start) is replaced.
export function costed(list: Costly, turn: Costly[number]): Costly {
  const rest = list.filter(t => t.at !== turn.at)
  const at = rest.findIndex(t => t.usd < turn.usd)
  const next = at === -1 ? [...rest, turn] : [...rest.slice(0, at), turn, ...rest.slice(at)]
  return next.slice(0, COSTLY_LIMIT)
}

// What the person asked in the turn that began at `at`: its prompt line in the log, cut short;
// empty when the log no longer holds it (or the turn began with no prompt of theirs).
export function promptOf(lines: readonly { kind?: string; at: number; detail: string }[], at: number): string {
  const line = lines.find(l => l.kind === PROMPT_KIND && l.at === at)
  return line === undefined ? '' : clip(line.detail, PROMPT_KEPT)
}

// Text cut to `width` characters, with an ellipsis where it was.
export function clip(text: string, width: number): string {
  return text.length <= width ? text : `${text.slice(0, Math.max(1, width - 1))}…`
}
