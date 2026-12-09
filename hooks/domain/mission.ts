// The mission report: the session as a rating, a verdict and the medals it earned. Pure: the
// session's stats in, words out. The rating is a plain sum, not a secret formula: it starts at 100,
// loses points for errors, a high threat and failing test suites, and gains none.

import type { Stats } from '../../types'

export type Rating = 'S' | 'A' | 'B' | 'C'

export type Mission = { rating: Rating; score: number; verdict: string; medals: string[] }

/** The points each thing costs. */
const ERROR_COST = 6
const HIGH_THREAT_COST = 12
const CRITICAL_THREAT_COST = 10
const FAILED_SUITE_COST = 4
const MAX_ERRORS_COST = 40

// The score: 100 less what went wrong, kept between 0 and 100.
export function scoreOf(s: Stats): number {
  const failedSuites = (s.tests?.runs ?? 0) - (s.tests?.passed ?? 0)
  const lost = Math.min(MAX_ERRORS_COST, s.errors * ERROR_COST) + ((s.peak ?? 0) >= 3 ? HIGH_THREAT_COST : 0) + ((s.peak ?? 0) >= 4 ? CRITICAL_THREAT_COST : 0) + failedSuites * FAILED_SUITE_COST
  return Math.max(0, Math.min(100, 100 - lost))
}

export function ratingOf(score: number): Rating {
  return score >= 95 ? 'S' : score >= 85 ? 'A' : score >= 70 ? 'B' : 'C'
}

const VERDICTS: Readonly<Record<Rating, string>> = {
  S: 'Flawless. Nothing went wrong and nothing was wasted.',
  A: 'Clean work. A few bumps, none that mattered.',
  B: 'Mission complete, with some rough water on the way.',
  C: 'Rough watch. Worth a look at what failed and why.',
}

// The medals a session earned, each for something that can be counted.
export function medalsOf(s: Stats, costUsd: number | null, budgetUsd: number | null): string[] {
  const medals: string[] = []
  if (s.errors === 0 && s.ops >= 5) medals.push('CLEAN SWEEP')
  if (budgetUsd !== null && costUsd !== null && costUsd < budgetUsd) medals.push('UNDER BUDGET')
  if ((s.peak ?? 0) < 3 && s.ops >= 10) medals.push('STEADY HAND')
  if ((s.tests?.runs ?? 0) >= 3 && s.tests?.runs === s.tests?.passed) medals.push('GREEN BOARD')
  if ((s.saved?.calls ?? 0) >= 3) medals.push('FRUGAL')
  return medals
}

export function missionOf(s: Stats, costUsd: number | null, budgetUsd: number | null): Mission {
  const score = scoreOf(s)
  const rating = ratingOf(score)
  return { rating, score, verdict: VERDICTS[rating], medals: medalsOf(s, costUsd, budgetUsd) }
}
