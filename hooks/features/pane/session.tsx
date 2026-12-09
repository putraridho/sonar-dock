// The Session tab: the mission report, counting up, then every list the totals open, one under
// another for what the session has.

import type { Stats } from '../../../types'
import { usd } from '../../domain/budget'
import { churnText } from '../../domain/churn'
import { missionOf } from '../../domain/mission'
import type { Rating } from '../../domain/mission'
import { spendRows } from '../../domain/spend'
import { ease } from '../../lib/math'
import { typed } from '../../motion/effects'
import type { Motion } from '../../motion/motion'
import { duration } from '../../text/format'
import type { Swatch } from '../../theme/palette'
import type { PaneUi, ScreenText } from './kit'
import { INSPECT_ROWS, Inspector } from './sections'

type Section = { ui: PaneUi; C: Swatch; T: ScreenText }

const RATING_WORD: Readonly<Record<Rating, string>> = { S: 'S', A: 'A', B: 'B', C: 'C' }

// The color a rating is drawn in: good in the accent, middling amber, poor red.
function ratingColor(C: Swatch, rating: Rating): string {
  return rating === 'S' || rating === 'A' ? C.accent : rating === 'B' ? C.amber : C.red
}

// The session as a mission report: figures counting up from zero, then the rating, the verdict and
// the medals. `rev` changes each time it is asked for, so it counts up again.
export function MissionReport({ ui, C, T, stats, costUsd, budget, width, motion, rev }: Section & { stats: Stats; costUsd: number | null; budget: number | null; width: number; motion: Motion; rev: number }) {
  const { Box } = ui
  const mission = missionOf(stats, costUsd, budget)
  const p = motion.entrance(`mission:${rev}`, 1800)
  const k = ease(p)
  const count = (n: number) => String(Math.round(n * k))
  const figures: { word: string; value: string; isAlarm?: boolean }[] = [
    { word: 'turns', value: count(stats.turns) },
    { word: 'actions', value: count(stats.ops) },
    { word: 'edits', value: count(stats.edits) },
    { word: 'files', value: count(stats.files.length) },
    { word: 'errors', value: count(stats.errors), isAlarm: stats.errors > 0 },
  ]
  const lines = churnText(stats.churn?.a ?? 0, stats.churn?.d ?? 0)
  const isRevealed = p >= 1
  return (
    <Box flexDirection="column" width={width}>
      <T color={C.mute} bold>Mission report</T>
      <Box flexDirection="row" flexWrap="wrap">
        {figures.map(f => (
          <Box marginRight={3}>
            <T color={f.isAlarm ? C.red : C.ink} bold>{f.value}</T>
            <T color={C.mute}>{` ${f.word}`}</T>
          </Box>
        ))}
        {lines !== '' && <T color={C.mute}>{`${lines} lines`}</T>}
      </Box>
      <Box flexDirection="row" width={width}>
        <T color={C.mute}>{`cost ${costUsd === null ? '—' : usd(costUsd * k)}`}</T>
        {stats.slow?.[0]?.ms ? <T color={C.mute}>{`   longest ${duration((stats.slow[0].ms ?? 0) * k)}`}</T> : null}
      </Box>
      <T> </T>
      <Box flexDirection="row" width={width}>
        <T color={C.mute}>{'Rating  '}</T>
        <T color={isRevealed ? ratingColor(C, mission.rating) : C.track} bold>{isRevealed ? RATING_WORD[mission.rating] : '·'}</T>
        <T color={C.mute}>{isRevealed ? `  ${mission.score}/100` : ''}</T>
      </Box>
      <T color={C.ink}>{typed(mission.verdict, p)}</T>
      {isRevealed && mission.medals.length > 0 && <T color={C.amber}>{mission.medals.map(m => `◆ ${m}`).join('  ')}</T>}
    </Box>
  )
}

/** A list under the report: its title, and the total it is the list of. */
const LISTS = [
  { key: 'edits', title: 'Edits', has: (s: Stats) => (s.edited?.length ?? 0) > 0 },
  { key: 'files', title: 'Files', has: (s: Stats) => s.files.length > 0 },
  { key: 'errors', title: 'Errors', has: (s: Stats) => (s.failed?.length ?? 0) > 0 },
  { key: 'slow', title: 'Slowest calls', has: (s: Stats) => (s.slow?.length ?? 0) > 0 },
  { key: 'costly', title: 'Costliest turns', has: (s: Stats) => (s.costly?.length ?? 0) > 0 },
  { key: 'spend', title: 'Where the money went', has: (s: Stats) => spendRows(s.spend, 1).length > 0 },
  { key: 'hogs', title: 'Context hogs', has: (s: Stats) => (s.hogs?.length ?? 0) > 0 },
  { key: 'saved', title: 'Stopped by the saver', has: (s: Stats) => (s.saved?.recent.length ?? 0) > 0 },
] as const

/** The rows the Session tab's lists can take at most. */
export const SESSION_ROWS = LISTS.length * (INSPECT_ROWS + 2)

export function SessionTab({ ui, C, T, stats, costUsd, budget, width, motion, rev }: Section & { stats: Stats; costUsd: number | null; budget: number | null; width: number; motion: Motion; rev: number }) {
  const { Box } = ui
  const present = LISTS.filter(l => l.has(stats))
  return (
    <Box flexDirection="column" width={width}>
      <MissionReport ui={ui} C={C} T={T} stats={stats} costUsd={costUsd} budget={budget} width={width} motion={motion} rev={rev} />
      {present.length === 0 && <T color={C.mute}>{'\nNothing to list yet.'}</T>}
      {present.map(l => (
        <Box flexDirection="column" width={width}>
          <T> </T>
          <T color={C.mute} bold>{l.title}</T>
          <Inspector ui={ui} C={C} T={T} stats={stats} open={l.key} width={width} />
        </Box>
      ))}
    </Box>
  )
}
