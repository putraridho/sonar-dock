// When the context will fill: how fast its percent grows from turn to turn, and how many turns
// are left before compaction. The pattern of the usage forecast, counted in turns, not minutes.

/** Where compaction is expected where the session does not say. */
export const CONTEXT_TARGET = 95
/** A drop in the percent this big, from one turn to the next, is a compaction. */
export const COMPACTION_DROP = 10
/** The growth is read over this many turns, the most recent. */
export const FORECAST_TURNS = 5
/** Growth under this much a turn is not growth: the context is holding still. */
export const MIN_GROWTH = 0.5
/** This many turns left or fewer is worth a toast. */
export const SOON_TURNS = 2
/** More turns than this left (after a warning) rearms it. */
export const REARM_TURNS = 4
/** The gauge says nothing of compaction while it is further off than this. */
export const SHOWN_TURNS = 20

// Whether `percent` after `points` is a compaction: a drop of COMPACTION_DROP or more.
export function isCompaction(points: readonly number[], percent: number): boolean {
  const last = points[points.length - 1]
  return last !== undefined && last - percent >= COMPACTION_DROP
}

// The percent at the end of each recent turn, with `percent` as the latest. A compaction starts
// it over.
export function nextPoints(points: readonly number[], percent: number): number[] {
  if (isCompaction(points, percent)) return [percent]
  return [...points, percent].slice(-(FORECAST_TURNS + 1))
}

// How many percentage points the context grows a turn, on average over the recent turns (a turn
// that shrank it counts as none); null with under two readings or when it is not growing.
export function growthPerTurn(points: readonly number[]): number | null {
  if (points.length < 2) return null
  let sum = 0
  for (let i = 1; i < points.length; i++) sum += Math.max(0, points[i]! - points[i - 1]!)
  const growth = sum / (points.length - 1)
  return growth >= MIN_GROWTH ? growth : null
}

// The percent at which compaction runs: the session's threshold over its window when both are
// known, kept between half the window and the whole of it, else CONTEXT_TARGET.
export function targetOf(thresholdTokens: number | undefined, windowTokens: number | undefined): number {
  if (thresholdTokens === undefined || windowTokens === undefined || !(thresholdTokens > 0) || !(windowTokens > 0)) return CONTEXT_TARGET
  return Math.max(50, Math.min(100, (thresholdTokens / windowTokens) * 100))
}

// Turns until `percent` reaches `target` at `growth` a turn: 0 once there, null with no growth.
export function turnsLeft(percent: number, growth: number | null, target: number): number | null {
  if (percent >= target) return 0
  return growth === null ? null : Math.ceil((target - percent) / growth)
}

// "compact ~4 turns": the gauge's note, empty while compaction is far off or unknown.
export function compactNote(turns: number | null): string {
  if (turns === null || turns > SHOWN_TURNS) return ''
  return turns === 0 ? 'compact now' : `compact ~${turns} ${turns === 1 ? 'turn' : 'turns'}`
}

// "Context ~2 turns from compaction": the toast.
export function compactToast(turns: number): string {
  return turns === 0 ? 'Context at the compaction line' : `Context ~${turns} ${turns === 1 ? 'turn' : 'turns'} from compaction`
}
