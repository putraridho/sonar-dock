// The HUD pane: boot sequence, then the dashboard: header, threat, usage, the radar, the
// activity log and the session's totals, each of which opens its list.

import type { On } from 'claude-code'
import { atom, read, update } from 'claude-code'

import { encodeCells } from '../../raster/cells'
import { drawRadar, radarSize } from '../../raster/radar'
import { clock, elapsed } from '../../text/format'
import { SWATCHES } from '../../theme/palette'
import type { Context } from '../../runtime/context'
import { PANE } from '../../runtime/hud'
import { BOOT_DONE, INITIAL } from '../../runtime/state'
import { Boot } from './boot'
import { screenText } from './kit'
import type { PaneUi } from './kit'
import { ActivityLog, INSPECT_ROWS, Inspector, Replay, Roster, TestsLine, ThreatLine, Totals, Usage, gaugesOf, linesThatFit, rosterHeight } from './sections'

// State this file reads or writes.
const log = atom({ plugin: 'sonar-dock', key: 'log' } as const, INITIAL.log)
const stats = atom({ plugin: 'sonar-dock', key: 'stats' } as const, INITIAL.stats)
const threat = atom({ plugin: 'sonar-dock', key: 'threat' } as const, INITIAL.threat)
const alert = atom({ plugin: 'sonar-dock', key: 'alert' } as const, INITIAL.alert)
const boot = atom({ plugin: 'sonar-dock', key: 'boot' } as const, INITIAL.boot)
const now = atom({ plugin: 'sonar-dock', key: 'now' } as const, INITIAL.now)
const mode = atom({ plugin: 'sonar-dock', key: 'mode' } as const, INITIAL.mode)
const reserves = atom({ plugin: 'sonar-dock', key: 'reserves' } as const, INITIAL.reserves)
const inspect = atom({ plugin: 'sonar-dock', key: 'inspect' } as const, INITIAL.inspect)
const replay = atom({ plugin: 'sonar-dock', key: 'replay' } as const, INITIAL.replay)

/** Rows the dashboard needs besides the radar and the log. */
const CHROME_ROWS = 21
const MIN_LOG_ROWS = 3

export function installPane(on: On, { motion, scene, surfaces, hud, pace, forecast, agents }: Context): void {
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e) as unknown as PaneUi
    const { Box } = ui
    const m = await read($, mode)
    const C = SWATCHES[m]
    const T = screenText(ui, C)
    const width = Math.max(24, e.props.bodyColumns - 4)
    const step = await read($, boot)
    const t = await read($, now)
    const rule = <T color={C.track}>{'─'.repeat(width)}</T>
    const blank = <T> </T>

    if (step !== BOOT_DONE) {
      surfaces.radar = null
      return <Boot ui={ui} C={C} T={T} step={step} width={width} />
    }

    const s = await read($, stats)
    const level = await read($, threat)
    const danger = await read($, alert)
    const list = await read($, log)
    const res = await read($, reserves)
    const open = await read($, inspect)
    const cursor = await read($, replay)

    const size = radarSize(width)
    let radar = <T color={C.mute}>The radar draws in the terminal.</T>
    surfaces.radar = null
    if (e.surface === 'terminal') {
      const { Raster } = $.ui.resolve(e)
      surfaces.radar = size
      radar = <Raster key="radar" columns={size.columns} rows={size.rows} cells={encodeCells(drawRadar(size.columns, size.rows, scene.now(), hud.blips, level, m, scene.activity === 'waiting'))} />
    }
    const isEngaged = s.turnStartedAt !== null
    const roster = agents.roster(t)
    // An open list and the roster take their rows from the activity log.
    const hasTests = (s.tests?.runs ?? 0) > 0
    const logRows = Math.max(MIN_LOG_ROWS, (e.viewport?.rows ?? 40) - size.rows - CHROME_ROWS - (open === null ? 0 : INSPECT_ROWS + 1) - rosterHeight(roster) - (hasTests ? 1 : 0))
    const { Button } = ui

    return (
      <Box flexDirection="column" backgroundColor={C.screen} paddingX={2} paddingY={1}>
        <Box flexDirection="row" width={width}>
          <Box flexGrow={1}>
            <T bold>Sonar Dock</T>
          </Box>
          <T color={isEngaged ? C.accent : C.mute}>{isEngaged ? '● Engaged' : '○ Standby'}</T>
          <T color={C.mute}>{`  ${isEngaged ? elapsed(t - (s.turnStartedAt ?? t)) : clock(t).slice(0, 5)}`}</T>
        </Box>
        {rule}
        {blank}
        <ThreatLine ui={ui} C={C} T={T} level={level} danger={danger} />
        <TestsLine ui={ui} C={C} T={T} pulse={s.tests} />
        {blank}
        <T color={C.mute} bold>Usage</T>
        <Usage ui={ui} C={C} T={T} gauges={gaugesOf(res, t, kind => pace.fullIn(kind, t), forecast.turnsLeft(res.contextPercent))} width={width} mode={m} motion={motion} />
        {blank}
        {radar}
        {blank}
        <Roster ui={ui} C={C} T={T} roster={roster} width={width} />
        {roster.length > 0 && blank}
        {cursor === null ? (
          <Box flexDirection="row" width={width}>
            <Box flexGrow={1}>
              <T color={C.mute} bold>Activity</T>
            </Box>
            {list.length > 1 && (
              <Button key="replay:open" plain onPress={() => void update($, replay, () => list.length - 1)}>
                replay ▸
              </Button>
            )}
          </Box>
        ) : null}
        {cursor === null ? (
          <ActivityLog ui={ui} C={C} T={T} lines={linesThatFit(list, logRows, width)} width={width} motion={motion} />
        ) : (
          <Replay ui={ui} C={C} T={T} lines={list} trail={s.trail} cursor={cursor} width={width} rows={logRows + 1} motion={motion} onMove={to => void update($, replay, () => to)} onClose={() => void update($, replay, () => null)} />
        )}
        {blank}
        {rule}
        <Totals ui={ui} C={C} T={T} stats={s} open={open} onToggle={k => void update($, inspect, cur => (cur === k ? null : k))} />
        {open !== null && blank}
        <Inspector ui={ui} C={C} T={T} stats={s} open={open} width={width} />
      </Box>
    )
  })
}
