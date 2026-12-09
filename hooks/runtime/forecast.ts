// How fast the context fills: its percent at the end of each recent turn, and the turns left
// before compaction (warned once, until a compaction or a long way off again).

import { CONTEXT_TARGET, REARM_TURNS, SOON_TURNS, growthPerTurn, isCompaction, nextPoints, targetOf, turnsLeft } from '../domain/forecast'

export class ContextForecast {
  private points: number[] = []
  private target = CONTEXT_TARGET
  private isTargetKnown = false
  private isWarned = false

  /** Whether the compaction line has been read from the session (or given up on). */
  get hasTarget(): boolean {
    return this.isTargetKnown
  }

  // Reads the line compaction runs at, from the session's threshold and window in tokens.
  setTarget(thresholdTokens: number | undefined, windowTokens: number | undefined): void {
    this.target = targetOf(thresholdTokens, windowTokens)
    this.isTargetKnown = true
  }

  // A turn ended with the context at `percent`; a big drop is a compaction, which starts it over.
  note(percent: number | null): void {
    if (percent === null) return
    if (isCompaction(this.points, percent)) this.isWarned = false
    this.points = nextPoints(this.points, percent)
  }

  // The conversation was compacted: what was learned of its growth no longer holds.
  reset(): void {
    this.points = []
    this.isWarned = false
  }

  // Turns until compaction at the recent pace, or null while there is no pace to go by.
  turnsLeft(percent: number | null): number | null {
    return percent === null ? null : turnsLeft(percent, growthPerTurn(this.points), this.target)
  }

  // The turns left, once, as they come to SOON_TURNS or fewer; null otherwise.
  soon(percent: number | null): number | null {
    const left = this.turnsLeft(percent)
    if (left === null) return null
    if (left > REARM_TURNS) this.isWarned = false
    if (left > SOON_TURNS || this.isWarned) return null
    this.isWarned = true
    return left
  }
}
