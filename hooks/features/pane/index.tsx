// The HUD pane: boot sequence, then a header, a tab bar and the tab: Live (the dashboard in three
// layouts), Session (the mission report), History, Guard and Settings. As the threat rises the
// chrome flushes toward red; a call held for the person is shown as a lock.

import type { EngineInterface, On } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { Tab } from '../../../types'
import { alertnessOf } from '../../domain/stress'
import { layoutOf } from '../../domain/layout'
import { clampCursor, levelsOf } from '../../domain/replay'
import { APPROVALS_KEY, approvalsOf, suggestions } from '../../domain/tune'
import { THEME_KEY } from '../../runtime/appearance'
import { encodeCells } from '../../raster/cells'
import { radarSize } from '../../raster/radar'
import { scopeCells } from '../../runtime/fx'
import { replayView } from '../../runtime/replayview'
import { clock, elapsed } from '../../text/format'
import { SWATCHES, mixHex } from '../../theme/palette'
import type { Swatch } from '../../theme/palette'
import type { Context } from '../../runtime/context'
import { PANE } from '../../runtime/hud'
import { BOOT_DONE, INITIAL } from '../../runtime/state'
import { clearNotices, exportHistory, removeRule, setAccess, setBudget, setFlag, setIntensity, setLayout, setPalette, setTab, setTour } from '../actions'
import { tell } from '../tell'
import { Boot } from './boot'
import { Header, LOCK_ROWS, LockBanner, TOUR_ROWS, TabBar } from './chrome'
import { GuardTab } from './guard'
import { HistoryTab } from './history'
import { screenText } from './kit'
import type { PaneUi } from './kit'
import { LiveView } from './live'
import { SessionTab } from './session'
import { SettingsTab } from './settings'
import { INSPECT_ROWS, gaugesOf, rosterHeight } from './sections'
import { NOTICE_SHOWN } from '../../domain/notice'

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
const tab = atom({ plugin: 'sonar-dock', key: 'tab' } as const, INITIAL.tab)
const rev = atom({ plugin: 'sonar-dock', key: 'rev' } as const, INITIAL.rev)
const fx = atom({ plugin: 'sonar-dock', key: 'fx' } as const, INITIAL.fx)
const inbox = atom({ plugin: 'sonar-dock', key: 'inbox' } as const, INITIAL.inbox)
const tour = atom({ plugin: 'sonar-dock', key: 'tour' } as const, INITIAL.tour)
const bootNotes = atom({ plugin: 'sonar-dock', key: 'bootNotes' } as const, INITIAL.bootNotes)
const lock = atom({ plugin: 'sonar-dock', key: 'lock' } as const, INITIAL.lock)
const sessions = atom({ plugin: 'sonar-dock', key: 'sessions' } as const, INITIAL.sessions)
const missionRev = atom({ plugin: 'sonar-dock', key: 'missionRev' } as const, INITIAL.missionRev)

/** Rows the dashboard needs besides the radar and the log. */
const CHROME_ROWS = 23
const MIN_LOG_ROWS = 3

// The replay opens on the log's last line.
async function openReplay($: EngineInterface): Promise<void> {
  const last = Math.max(0, (await read($, log)).length - 1)
  await update($, replay, () => last)
}

// The chrome as the stress colors it: the screen takes a tint of red, the rules go amber then red.
function chromed(C: Swatch, stress: number): Swatch {
  if (stress <= 0) return C
  const hot = stress >= 0.5 ? C.red : C.amber
  return { ...C, screen: mixHex(C.screen, C.red, stress * 0.09), track: mixHex(C.track, hot, Math.min(1, stress * 1.2) * 0.8) }
}

export function installPane(on: On, ctx: Context): void {
  const { motion, scene, surfaces, hud, pace, forecast, agents } = ctx
  on('ui.render', { component: 'Pane', requestId: PANE }, async ($, e) => {
    const ui = $.ui.resolve(e) as unknown as PaneUi
    const { Box } = ui
    const m = await read($, mode)
    // Read to draw again as the stress changes, or a setting does.
    const fxKey = await read($, fx)
    await read($, rev)
    const effects = ctx.look.effects
    const stress = effects.escalate ? Math.floor(fxKey / 100) / 20 : 0
    const flash = effects.flash ? (fxKey % 100) / 10 : 0
    const C = chromed(SWATCHES[m], stress)
    const T = screenText(ui, C)
    const width = Math.max(24, e.props.bodyColumns - 4)
    const step = await read($, boot)
    const t = await read($, now)
    const rule = <T color={C.track}>{'─'.repeat(width)}</T>
    const blank = <T> </T>

    if (step !== BOOT_DONE) {
      surfaces.radar = null
      return <Boot ui={ui} C={C} T={T} step={step} width={width} notes={await read($, bootNotes)} />
    }

    const s = await read($, stats)
    const current = await read($, tab)
    const lockNow = await read($, lock)
    const isEngaged = s.turnStartedAt !== null
    const pulse = (Math.sin(Date.now() / 180) + 1) / 2
    const paneRows = (e.props.scroll as { bodyRows?: number } | undefined)?.bodyRows ?? e.viewport?.rows ?? 40
    const layout = layoutOf(ctx.look.layout, e.props.bodyColumns, paneRows)
    const alertness = alertnessOf(stress)
    const state = alertness === 'alert' ? { word: '▲ RED ALERT', color: C.red } : alertness === 'elevated' ? { word: '△ ELEVATED', color: C.amber } : isEngaged ? { word: '● Engaged', color: C.accent } : { word: '○ Standby', color: C.mute }
    const right = isEngaged ? elapsed(t - (s.turnStartedAt ?? t)) : clock(t).slice(0, 5)

    const act = {
      tab: (to: Tab) => void setTab($, ctx, to),
      toggle: (k: NonNullable<typeof INITIAL.inspect>) => void update($, inspect, cur => (cur === k ? null : k)),
      replayOpen: () => void openReplay($),
      replayMove: (to: number) => void update($, replay, () => to),
      replayClose: () => void update($, replay, () => null),
      clearNotices: () => void clearNotices($),
      tourDone: () => void setTour($, false),
      openSettings: () => void (async () => (await setTour($, false), await setTab($, ctx, 'settings')))(),
    }

    // The other tabs: no radar is drawn, so none is redrawn.
    const header = (
      <Box flexDirection="column">
        <Header ui={ui} C={C} T={T} width={width} state={state} right={right} />
        {rule}
        {layout !== 'focus' && <TabBar ui={ui} C={C} T={T} tab={current} onTab={act.tab} width={width} />}
        {layout !== 'focus' && blank}
        {lockNow !== null && current !== 'live' && <LockBanner ui={ui} C={C} T={T} lock={lockNow} width={width} />}
      </Box>
    )
    const wrap = (body: unknown) => (
      <Box flexDirection="column" backgroundColor={C.screen} paddingX={2} paddingY={1}>
        {header}
        {body as never}
      </Box>
    )

    if (current === 'session') {
      surfaces.radar = null
      return wrap(<SessionTab ui={ui} C={C} T={T} stats={s} costUsd={(await read($, reserves)).costUsd} budget={ctx.budget.limit} width={width} motion={motion} rev={await read($, missionRev)} />)
    }
    if (current === 'history') {
      surfaces.radar = null
      return wrap(
        <HistoryTab
          ui={ui}
          C={C}
          T={T}
          sessions={await read($, sessions)}
          now={Date.now()}
          width={width}
          onExport={format => void (async () => tell($, ctx, 'notice', await exportHistory($, ctx, format)))()}
          onReplay={() => void (async () => (await setTab($, ctx, 'live'), await openReplay($)))()}
        />,
      )
    }
    if (current === 'guard') {
      surfaces.radar = null
      const tune = suggestions(approvalsOf(await $.store.get(APPROVALS_KEY))).slice(0, 5)
      return wrap(<GuardTab ui={ui} C={C} T={T} width={width} guard={ctx.guard.isOn} saver={ctx.saver.isOn} hold={ctx.saver.isBudgetHold} rules={ctx.guard.rules} tune={tune} stats={s} act={{ flag: (f, isOn) => void setFlag($, ctx, f, isOn), removeRule: i => void removeRule($, ctx, i) }} />)
    }
    if (current === 'settings') {
      surfaces.radar = null
      const stored = await $.store.get(THEME_KEY)
      const palette = stored === 'light' || stored === 'dark' ? stored : 'auto'
      return wrap(
        <SettingsTab
          ui={ui}
          C={C}
          T={T}
          width={width}
          palette={palette}
          intensity={ctx.look.intensity}
          layout={ctx.look.layout}
          access={ctx.look.access}
          isSound={ctx.sound.isOn}
          budget={ctx.budget.limit}
          week={ctx.week.limit}
          act={{
            palette: c => void setPalette($, ctx, c),
            intensity: l => void setIntensity($, ctx, l),
            layout: c => void setLayout($, ctx, c),
            access: p => void setAccess($, ctx, p),
            sound: isOn => void setFlag($, ctx, 'sound', isOn),
            budget: (which, amount) => void setBudget($, ctx, which, amount),
            tour: () => void setTour($, true).then(() => setTab($, ctx, 'live')),
          }}
        />,
      )
    }

    // The Live tab.
    const level = await read($, threat)
    const danger = await read($, alert)
    const list = await read($, log)
    const res = await read($, reserves)
    const open = await read($, inspect)
    const cursor = await read($, replay)
    const notices = await read($, inbox)
    const isTour = await read($, tour)

    // The replay scrubs the scope too: the radar shows the contacts as they stood at the cursor.
    if (cursor !== null && list.length > 0) {
      const at = clampCursor(cursor, list.length)
      hud.replay = replayView(list, at, levelsOf(list, s.trail)[at] ?? 0)
    } else hud.replay = null

    const size = radarSize(width)
    let radar = <T color={C.mute}>The radar draws in the terminal.</T>
    surfaces.radar = null
    if (e.surface === 'terminal' && layout === 'full') {
      const { Raster } = $.ui.resolve(e)
      surfaces.radar = size
      radar = <Raster key="radar" columns={size.columns} rows={size.rows} cells={encodeCells(scopeCells(ctx, size.columns, size.rows, scene.now()))} />
    }
    const roster = agents.roster(t)
    // An open list, the roster, the lock, the tour and the notices take their rows from the activity log.
    const hasTests = (s.tests?.runs ?? 0) > 0
    const extra = (lockNow === null ? 0 : LOCK_ROWS + 1) + (isTour ? TOUR_ROWS : 0) + (notices.length > 0 ? Math.min(NOTICE_SHOWN, notices.length) + 2 : 0)
    const logRows = Math.max(MIN_LOG_ROWS, (e.viewport?.rows ?? 40) - size.rows - CHROME_ROWS - extra - (open === null ? 0 : INSPECT_ROWS + 1) - rosterHeight(roster) - (hasTests ? 1 : 0))
    const gauges = gaugesOf(res, t, kind => pace.fullIn(kind, t), forecast.turnsLeft(res.contextPercent))

    return wrap(
      <LiveView
        ui={ui}
        C={C}
        T={T}
        width={width}
        mode={m}
        motion={motion}
        layout={layout}
        isTall={paneRows >= 36}
        radar={radar}
        rule={rule}
        blank={blank}
        d={{ stats: s, level, danger, list, res, open, cursor, now: t, roster, notices, lock: lockNow, isTour, logRows, gauges, hit: { flash: effects.flash && flash > 0, shake: effects.shake }, pulse }}
        act={{ toggle: act.toggle, replayOpen: act.replayOpen, replayMove: act.replayMove, replayClose: act.replayClose, clearNotices: act.clearNotices, tourDone: act.tourDone, openSettings: act.openSettings }}
      />,
    )
  })
}
