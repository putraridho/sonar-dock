// The Live tab, in three layouts: the full dashboard (threat, usage, the radar, the log, the
// totals), the compact one (no radar, the latest lines) and focus (one large word).

import type { RenderNode } from 'claude-code'

import type { Inspect, LockRecord, LogLine, NoticeRecord, Reserves, Stats } from '../../../types'
import type { Layout } from '../../domain/layout'
import { threatName } from '../../domain/threat'
import type { Motion } from '../../motion/motion'
import type { RosterRow } from '../../runtime/agents'
import type { Swatch } from '../../theme/palette'
import type { Mode } from '../../theme/palette'
import { Notices, LockCard, Welcome } from './chrome'
import type { PaneUi, ScreenText } from './kit'
import { ActivityLog, INSPECT_ROWS, Inspector, Replay, Roster, TestsLine, ThreatLine, Totals, Usage, gaugesOf, linesThatFit } from './sections'
import { sentenceCase } from '../../text/format'

type Section = { ui: PaneUi; C: Swatch; T: ScreenText }

/** Everything the Live tab draws from, read once by the pane. */
export type LiveData = {
  stats: Stats
  level: number
  danger: string | null
  list: LogLine[]
  res: Reserves
  open: Inspect
  cursor: number | null
  now: number
  roster: RosterRow[]
  notices: NoticeRecord[]
  lock: LockRecord | null
  isTour: boolean
  /** How many log rows the dashboard has room for. */
  logRows: number
  /** The gauges' forecast notes, and the threat's flash: as the pane computed them. */
  gauges: ReturnType<typeof gaugesOf>
  hit: { flash: boolean; shake: boolean }
  /** The lock card's pulse, 0 → 1. */
  pulse: number
}

export type LiveActions = {
  toggle: (k: Exclude<Inspect, null>) => void
  replayOpen: () => void
  replayMove: (to: number) => void
  replayClose: () => void
  clearNotices: () => void
  tourDone: () => void
  openSettings: () => void
}

type LiveProps = Section & { d: LiveData; width: number; mode: Mode; motion: Motion; act: LiveActions; radar: RenderNode; rule: RenderNode; blank: RenderNode; layout: Layout; isTall: boolean }

// The dashboard, as the layout asks.
export function LiveView(p: LiveProps) {
  if (p.layout === 'focus') return <Focus {...p} />
  return p.layout === 'compact' ? <Compact {...p} /> : <Full {...p} />
}

function Full({ ui, C, T, d, width, mode, motion, act, radar, rule, blank }: LiveProps) {
  const { Box, Button } = ui
  return (
    <Box flexDirection="column">
      {d.isTour && <Welcome ui={ui} C={C} T={T} width={width} onDone={act.tourDone} onSettings={act.openSettings} />}
      {d.lock !== null && <LockCard ui={ui} C={C} T={T} lock={d.lock} width={width} pulse={d.pulse} />}
      {d.lock !== null && blank}
      <ThreatLine ui={ui} C={C} T={T} level={d.level} danger={d.danger} />
      <TestsLine ui={ui} C={C} T={T} pulse={d.stats.tests} />
      {blank}
      <T color={C.mute} bold>Usage</T>
      <Usage ui={ui} C={C} T={T} gauges={d.gauges} width={width} mode={mode} motion={motion} />
      {blank}
      {radar}
      {blank}
      <Roster ui={ui} C={C} T={T} roster={d.roster} width={width} />
      {d.roster.length > 0 && blank}
      {d.cursor === null ? (
        <Box flexDirection="row" width={width}>
          <Box flexGrow={1}>
            <T color={C.mute} bold>Activity</T>
          </Box>
          {d.list.length > 1 && (
            <Button key="replay:open" plain onPress={act.replayOpen}>
              replay ▸
            </Button>
          )}
        </Box>
      ) : null}
      {d.cursor === null ? (
        <ActivityLog ui={ui} C={C} T={T} lines={linesThatFit(d.list, d.logRows, width)} width={width} motion={motion} hit={d.hit} />
      ) : (
        <Replay ui={ui} C={C} T={T} lines={d.list} trail={d.stats.trail} cursor={d.cursor} width={width} rows={d.logRows + 1} motion={motion} onMove={act.replayMove} onClose={act.replayClose} />
      )}
      {d.notices.length > 0 && blank}
      <Notices ui={ui} C={C} T={T} notices={d.notices} width={width} onClear={act.clearNotices} />
      {blank}
      {rule}
      <Totals ui={ui} C={C} T={T} stats={d.stats} open={d.open} onToggle={act.toggle} />
      {d.open !== null && blank}
      <Inspector ui={ui} C={C} T={T} stats={d.stats} open={d.open} width={width} />
    </Box>
  )
}

/** The latest lines the compact layout shows. */
export const COMPACT_LINES = 5

function Compact({ ui, C, T, d, width, mode, motion, act, rule, blank }: LiveProps) {
  const { Box } = ui
  return (
    <Box flexDirection="column">
      {d.isTour && <Welcome ui={ui} C={C} T={T} width={width} onDone={act.tourDone} onSettings={act.openSettings} />}
      {d.lock !== null && <LockCard ui={ui} C={C} T={T} lock={d.lock} width={width} pulse={d.pulse} />}
      <ThreatLine ui={ui} C={C} T={T} level={d.level} danger={d.danger} />
      <TestsLine ui={ui} C={C} T={T} pulse={d.stats.tests} />
      {blank}
      <Usage ui={ui} C={C} T={T} gauges={d.gauges} width={width} mode={mode} motion={motion} />
      {blank}
      <ActivityLog ui={ui} C={C} T={T} lines={linesThatFit(d.list, COMPACT_LINES, width)} width={width} motion={motion} hit={d.hit} />
      {blank}
      {rule}
      <Totals ui={ui} C={C} T={T} stats={d.stats} open={d.open} onToggle={act.toggle} />
      {d.open !== null && blank}
      <Inspector ui={ui} C={C} T={T} stats={d.stats} open={d.open} width={width} />
      <Notices ui={ui} C={C} T={T} notices={d.notices.slice(-1)} width={width} onClear={act.clearNotices} />
    </Box>
  )
}

// One large word for what matters: that Claude needs you, a call is held, or the threat; and the
// latest line beneath. For a small pane, or for a glance.
function Focus({ ui, C, T, d, width, motion, blank }: LiveProps) {
  const { Box } = ui
  const last = d.list.at(-1)
  const isHeld = d.lock !== null
  const word = isHeld ? 'HELD' : threatName(d.level)
  const color = isHeld ? C.red : (C.threat[d.level] ?? C.accent)
  const spaced = word.split('').join(' ')
  return (
    <Box flexDirection="column" width={width}>
      {blank}
      <T color={color} bold>{spaced}</T>
      <T color={C.mute}>{isHeld ? `${d.lock!.tool} ${d.lock!.detail}` : d.danger !== null ? d.danger.toLowerCase() : sentenceCase(threatName(d.level))}</T>
      {blank}
      {last !== undefined && <ActivityLog ui={ui} C={C} T={T} lines={[last]} width={width} motion={motion} />}
    </Box>
  )
}

export { INSPECT_ROWS }
