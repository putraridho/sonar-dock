// The session: its start (the pane, the theme, the clocks), the /sonar command, and usage
// readings as they arrive.

import type { EngineInterface, On } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { Stats, Tab } from '../../types'
import { WEEK_BUDGET_KEY, budgetOf, budgetReport, parseBudget, weekReport } from '../domain/budget'
import { GUARD_RULES_KEY, guardOf, guardReport, parseGuard, parseRuleCommand, ruleAdded, ruleRemoved, rulesOf, rulesReport } from '../domain/guard'
import { debriefFileName, debriefLines, debriefMarkdown, watchStart } from '../domain/debrief'
import type { DebriefExtra } from '../domain/debrief'
import { ACCESS_INVALID, accessReport, parseAccess } from '../domain/access'
import { INTENSITY_INVALID, intensityReport, parseIntensity } from '../domain/intensity'
import { LAYOUT_INVALID, layoutReport, parseLayout } from '../domain/layout'
import { trailed } from '../domain/replay'
import { BUDGET_HOLD_KEY, SAVER_KEY, flagOf, holdReport, parseToggle, saverReport } from '../domain/saver'
import { SOUND_INVALID, SOUND_KEY, parseSound, soundOf, soundReport } from '../domain/sound'
import { HISTORY_KEY, compareLines, entryOf, historyCsv, historyFileName, historyJson, historyLines, historyOf, isActive, upserted, weekSpend } from '../domain/history'
import type { SessionEntry } from '../domain/history'
import { APPROVALS_KEY, approvalsOf, tuneLines, tuneNote } from '../domain/tune'
import { fiveHourPercent, roughly, toReserves, windowName } from '../domain/usage'
import type { Appearance } from '../runtime/appearance'
import { THEME_KEY } from '../runtime/appearance'
import type { Context } from '../runtime/context'
import { BOOT_LINES, PANE } from '../runtime/hud'
import { BOOT_DONE, INITIAL } from '../runtime/state'
import { BUDGET_KEY, GUARD_KEY, TOUR_KEY, bump, exportHistory, historyNow, loadLook, saveFile, publishBootNotes, publishSessions, setAccess, setIntensity, setLayout, setTab, setTour, syncMode } from './actions'
import { startLoops } from './loops'
import { sound } from './sounds'
import { tell } from './tell'

// State this file reads or writes.
const threat = atom({ plugin: 'sonar-dock', key: 'threat' } as const, INITIAL.threat)
const alert = atom({ plugin: 'sonar-dock', key: 'alert' } as const, INITIAL.alert)
const boot = atom({ plugin: 'sonar-dock', key: 'boot' } as const, INITIAL.boot)
const now = atom({ plugin: 'sonar-dock', key: 'now' } as const, INITIAL.now)
const skin = atom({ plugin: 'sonar-dock', key: 'skin' } as const, INITIAL.skin)
const reserves = atom({ plugin: 'sonar-dock', key: 'reserves' } as const, INITIAL.reserves)
const stats = atom({ plugin: 'sonar-dock', key: 'stats' } as const, INITIAL.stats)
const log = atom({ plugin: 'sonar-dock', key: 'log' } as const, INITIAL.log)
const replay = atom({ plugin: 'sonar-dock', key: 'replay' } as const, INITIAL.replay)
const tour = atom({ plugin: 'sonar-dock', key: 'tour' } as const, INITIAL.tour)
const fx = atom({ plugin: 'sonar-dock', key: 'fx' } as const, INITIAL.fx)

const SKIN_KEY = 'skin'
const PANE_SIZE = { columns: 66, rows: 40 }
const BOOT_STEP_MS = 280
const TOAST_MS = 6000

export function installLifecycle(on: On, ctx: Context): void {
  const { hud, appearance, scene, limits, pace } = ctx

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'sonar', description: 'Open the Sonar Dock HUD: radar, threat level and live telemetry (debrief for a session summary)' })
    await update($, now, () => Date.now())
    // The watch runs from the session's start, kept in state. A reload runs this hook again: the
    // start already kept stays, and a session from before it was kept counts from its oldest record.
    const list = await read($, log)
    await update($, stats, s => (s.startedAt === undefined ? { ...s, startedAt: watchStart(s, list, Date.now()) } : s))
    await syncMode($, appearance)
    // The skin stays as the person last left it, across sessions, until /sonar off.
    if ((await $.store.get(SKIN_KEY)) === true) await update($, skin, () => true)
    ctx.budget.limit = budgetOf(await $.store.get(BUDGET_KEY))
    ctx.sound.isOn = soundOf(await $.store.get(SOUND_KEY))
    ctx.guard.isOn = guardOf(await $.store.get(GUARD_KEY))
    ctx.guard.rules = rulesOf(await $.store.get(GUARD_RULES_KEY))
    ctx.saver.isOn = flagOf(await $.store.get(SAVER_KEY))
    ctx.saver.isBudgetHold = flagOf(await $.store.get(BUDGET_HOLD_KEY))
    ctx.week.limit = budgetOf(await $.store.get(WEEK_BUDGET_KEY))
    await loadLook($, ctx)
    // A first run shows the welcome tour, until it is put away.
    const isTourSeen = (await $.store.get(TOUR_KEY)) === true
    await update($, tour, () => !isTourSeen)
    await soundWhere($, ctx)
    const first = toReserves(await $.session.usage())
    // The spend breakdown charges each model step what the cost rose by from here.
    ctx.spend.lastUsd = first.costUsd
    scene.noteUsage(fiveHourPercent(first))
    pace.note(first, Date.now())
    await update($, reserves, () => first)
    await refreshWeek($, ctx)
    await publishSessions($, ctx)
    startLoops(
      {
        every: (ms, tick) => void $.clock.every(ms, tick),
        blit: (requestId, key, cells) => $.ui.blit({ requestId, key, cells }).then(r => r.deny === undefined),
        redrawChat: () => $.ui.invalidate('ui.render'),
        publishNow: t => void update($, now, () => t),
        publishThreat: () => void publishThreat($, hud.level),
        clearAlert: () => void update($, alert, () => null),
        syncMode: () => void syncMode($, appearance),
        toast: text => void tell($, ctx, 'notice', text),
        publishFx: key => void update($, fx, () => key),
        hum: () => sound($, ctx, 'hum'),
      },
      ctx,
    )
    $.ui.status(hud.statusText())
    void openPane($, ctx)
    return next(e)
  })

  // Whatever the person asked, an open pane draws again: a setting may have changed under it.
  on('command.run', { command: 'sonar' }, async ($, e) => {
    const reply = await sonarCommand($, ctx, e)
    await bump($)
    return reply
  })

  on('session.measure', async ($, e, next) => {
    const r = toReserves(e)
    const at = Date.now()
    scene.noteUsage(fiveHourPercent(r))
    pace.note(r, at)
    await update($, reserves, () => r)
    ctx.budget.limit = budgetOf(await $.store.get(BUDGET_KEY))
    ctx.guard.isOn = guardOf(await $.store.get(GUARD_KEY))
    ctx.guard.rules = rulesOf(await $.store.get(GUARD_RULES_KEY))
    ctx.saver.isOn = flagOf(await $.store.get(SAVER_KEY))
    ctx.saver.isBudgetHold = flagOf(await $.store.get(BUDGET_HOLD_KEY))
    ctx.week.limit = budgetOf(await $.store.get(WEEK_BUDGET_KEY))
    await loadLook($, ctx)
    const over = ctx.budget.crossed(r.costUsd, ctx.budget.limit)
    if (over !== null) await tell($, ctx, 'urgent', over)
    // The week's spend is what the sessions before this one spent, and this one so far.
    const weekOver = ctx.weekBudget.crossed(r.costUsd === null ? null : ctx.week.pastUsd + r.costUsd, ctx.week.limit)
    if (weekOver !== null) await tell($, ctx, 'urgent', weekOver)
    for (const l of limits.crossed(r)) await tell($, ctx, 'notice', `${windowName(l.kind)} usage at ${Math.round(l.percentUsed)}%`)
    // Before a line is crossed: a window whose pace says it fills soon, ahead of its reset.
    for (const s of pace.soon(r, at)) await tell($, ctx, 'notice', `${windowName(s.kind)} window full in ${roughly(s.ms)} at this pace`)
    return next(e)
  })
}

// What /sonar was asked: each command answers with its text. (A function of its own, at the top of
// the file, so that `$` is handed to it plainly.)
async function sonarCommand($: EngineInterface, ctx: Context, e: { args: string }): Promise<{ text: string }> {
  const { hud, appearance } = ctx
  const arg = e.args.trim()
  // The weekly budget: a ceiling on the last seven days' spend, every session's together.
  const weekArg = /^budget\s+week(?:\s+(.*))?$/i.exec(arg)
  if (weekArg) {
    const want = parseBudget(weekArg[1] ?? '')
    if (want.kind === 'invalid') return { text: 'Sonar Dock weekly budget: give an amount above zero, like /sonar budget week 20, or /sonar budget week off.' }
    if (want.kind === 'off') {
      await $.store.delete(WEEK_BUDGET_KEY)
      ctx.week.limit = null
      return { text: 'Sonar Dock weekly budget cleared.' }
    }
    if (want.kind === 'set') await $.store.set(WEEK_BUDGET_KEY, want.usd)
    ctx.week.limit = want.kind === 'set' ? want.usd : budgetOf(await $.store.get(WEEK_BUDGET_KEY))
    await refreshWeek($, ctx)
    return { text: `Sonar Dock weekly budget: ${weekReport(ctx.week.limit, ctx.week.pastUsd + ((await read($, reserves)).costUsd ?? 0))}` }
  }
  // Budget hold: once a budget is reached, every call is put to the person, not only a warning.
  const holdArg = /^budget\s+hold(?:\s+(.*))?$/i.exec(arg)
  if (holdArg) {
    const want = parseToggle(holdArg[1] ?? '')
    if (want === 'invalid') return { text: 'Sonar Dock budget hold: say /sonar budget hold on or /sonar budget hold off.' }
    if (want !== 'show') {
      if (want === 'on') await $.store.set(BUDGET_HOLD_KEY, true)
      else await $.store.delete(BUDGET_HOLD_KEY)
      ctx.saver.isBudgetHold = want === 'on'
      $.ui.status(hud.statusText())
    }
    const note = ctx.saver.isBudgetHold && ctx.budget.limit === null && ctx.week.limit === null ? '\nNo budget is set yet: /sonar budget <amount> or /sonar budget week <amount> sets one.' : ''
    return { text: `${holdReport(ctx.saver.isBudgetHold)}${note}` }
  }
  // The saver: calls that repeat one already answered are stopped, and a run of failures is put to
  // the person. Off until asked for, kept across sessions, like the guard.
  const saverArg = /^saver(?:\s+(.*))?$/i.exec(arg)
  if (saverArg) {
    const want = parseToggle(saverArg[1] ?? '')
    if (want === 'invalid') return { text: 'Sonar Dock saver: say /sonar saver on or /sonar saver off.' }
    if (want !== 'show') {
      if (want === 'on') await $.store.set(SAVER_KEY, true)
      else await $.store.delete(SAVER_KEY)
      ctx.saver.isOn = want === 'on'
      $.ui.status(hud.statusText())
    }
    return { text: saverReport(ctx.saver.isOn, (await read($, stats)).saved) }
  }
  // The cost budget lives in the store, like the skin: a ceiling the person keeps across sessions.
  const budgetArg = /^budget(?:\s+(.*))?$/i.exec(arg)
  if (budgetArg) {
    const want = parseBudget(budgetArg[1] ?? '')
    if (want.kind === 'invalid') return { text: 'Sonar Dock budget: give an amount above zero, like /sonar budget 5, or /sonar budget off.' }
    if (want.kind === 'off') {
      await $.store.delete(BUDGET_KEY)
      ctx.budget.limit = null
      return { text: 'Sonar Dock budget cleared.' }
    }
    if (want.kind === 'set') await $.store.set(BUDGET_KEY, want.usd)
    ctx.budget.limit = want.kind === 'set' ? want.usd : budgetOf(await $.store.get(BUDGET_KEY))
    const spent = (await read($, reserves)).costUsd
    const week = want.kind === 'show' && ctx.week.limit !== null ? `\nWeekly: ${weekReport(ctx.week.limit, ctx.week.pastUsd + (spent ?? 0))}` : ''
    return { text: `Sonar Dock budget: ${budgetReport(ctx.budget.limit, spent)}${week}` }
  }
  // Sonar sounds are a setting kept in the store too, off until asked for.
  const soundArg = /^sound(?:\s+(.*))?$/i.exec(arg)
  if (soundArg) {
    const want = parseSound(soundArg[1] ?? '')
    if (want.kind === 'invalid') return { text: SOUND_INVALID }
    if (want.kind !== 'show') await $.store.set(SOUND_KEY, want.kind === 'on')
    ctx.sound.isOn = want.kind === 'show' ? soundOf(await $.store.get(SOUND_KEY)) : want.kind === 'on'
    return { text: `Sonar Dock sound: ${soundReport(ctx.sound.isOn)}` }
  }
  // Guard mode lives in the store too: the person's choice, kept across sessions, off by default.
  const guardArg = /^guard(?:\s+(.*))?$/is.exec(arg)
  if (guardArg) {
    // The person's own rules: added, removed or listed, and kept in the store.
    const ruleCommand = parseRuleCommand(guardArg[1] ?? '')
    if (ruleCommand !== null) return { text: await guardRules($, ctx, ruleCommand) }
    const want = parseGuard(guardArg[1] ?? '')
    if (want === 'invalid') return { text: 'Sonar Dock guard: say /sonar guard on or /sonar guard off.' }
    if (want !== 'show') {
      if (want === 'on') await $.store.set(GUARD_KEY, true)
      else await $.store.delete(GUARD_KEY)
      ctx.guard.isOn = want === 'on'
      $.ui.status(hud.statusText())
    }
    return { text: guardReport(ctx.guard.isOn, ctx.guard.rules) }
  }
  // The allow rules the person could add, from the calls they keep approving.
  if (/^tune$/i.test(arg)) return { text: tuneLines(approvalsOf(await $.store.get(APPROVALS_KEY))).join('\n') }
  if (/^tune\s+clear$/i.test(arg)) {
    await $.store.delete(APPROVALS_KEY)
    return { text: 'Sonar Dock tune: the approval counts are cleared.' }
  }
  // This session beside the last one and the week's average.
  if (/^compare$/i.test(arg)) {
    const { entry, kept } = await historyNow($, ctx)
    return { text: compareLines(entry, kept, Date.now()).join('\n') }
  }
  // The history written to a file in the working directory, as CSV (the default) or JSON.
  const exportArg = /^history\s+export(?:\s+(--)?(csv|json))?$/i.exec(arg)
  if (exportArg) return { text: await exportHistory($, ctx, (exportArg[2]?.toLowerCase() ?? 'csv') as 'csv' | 'json') }
  // Replay: the pane's log scrubbed from its last line, the threat as it stood at each.
  if (/^replay$/i.test(arg)) {
    const lines = await read($, log)
    if (lines.length === 0) return { text: 'Sonar Dock replay: nothing in the log to replay yet.' }
    await update($, replay, () => lines.length - 1)
    await update($, skin, () => true)
    await $.store.set(SKIN_KEY, true)
    const opened = await openPane($, ctx)
    return { text: opened.isPlaced ? 'Sonar Dock replay: step through the log in the pane; ✕ returns to the live feed.' : 'Sonar Dock replay is ready: widen the terminal to seat the HUD.' }
  }
  // The sessions kept in the store, and this one with its figures as they stand.
  if (arg === 'history') {
    const { entry, kept, isLive } = await historyNow($, ctx)
    return { text: historyLines(isLive ? upserted(kept, entry) : kept, Date.now()).join('\n') }
  }
  // How loud the HUD is, how it is laid out, and what it does for those who need it to do more.
  const intensityArg = /^intensity(?:\s+(.*))?$/i.exec(arg)
  if (intensityArg) {
    const want = parseIntensity(intensityArg[1] ?? '')
    if (want.kind === 'invalid') return { text: INTENSITY_INVALID }
    if (want.kind === 'set') await setIntensity($, ctx, want.level)
    return { text: intensityReport(ctx.look.intensity) }
  }
  const layoutArg = /^layout(?:\s+(.*))?$/i.exec(arg)
  if (layoutArg) {
    const want = parseLayout(layoutArg[1] ?? '')
    if (want.kind === 'invalid') return { text: LAYOUT_INVALID }
    if (want.kind === 'set') await setLayout($, ctx, want.choice)
    return { text: layoutReport(ctx.look.layout) }
  }
  const accessArg = /^access(?:\s+(.*))?$/i.exec(arg)
  if (accessArg) {
    const want = parseAccess(accessArg[1] ?? '')
    if (want.kind === 'invalid') return { text: ACCESS_INVALID }
    if (want.kind === 'motion') await setAccess($, ctx, { isReduced: want.isReduced })
    if (want.kind === 'contrast') await setAccess($, ctx, { contrast: want.isHigh })
    if (want.kind === 'colors') await setAccess($, ctx, { safe: want.isSafe })
    return { text: accessReport(ctx.look.access) }
  }
  // A tab of the pane, opened (the pane too, if it was closed): /sonar settings, /sonar tab guard.
  const tabArg = /^(?:tab\s+)?(live|session|history|guard|settings)$/i.exec(arg)
  if (tabArg) {
    await setTab($, ctx, tabArg[1]!.toLowerCase() as Tab)
    return { text: await showPaneOf($, `Sonar Dock: the ${tabArg[1]!.toLowerCase()} tab.`) }
  }
  // The welcome tour again.
  if (/^tour$/i.test(arg)) {
    await setTour($, true)
    await setTab($, ctx, 'live')
    return { text: await showPaneOf($, 'Sonar Dock: the welcome tour.') }
  }
  if (arg === 'light' || arg === 'dark' || arg === 'auto') {
    await $.store.set(THEME_KEY, arg)
    await syncMode($, appearance)
    return { text: `Sonar Dock palette: ${arg === 'auto' ? `auto (${appearance.current})` : arg}.` }
  }
  const debrief = async () => {
    const s = await read($, stats)
    const started = watchStart(s, await read($, log), ctx.startedAt)
    return debriefLines(s, (await read($, reserves)).costUsd, Date.now() - started, ctx.budget.limit, await debriefExtra($, ctx)).join('\n')
  }
  if (arg === 'debrief') {
    // With the pane open the report is on its Session tab, counting up.
    if (await read($, skin)) await setTab($, ctx, 'session')
    return { text: await debrief() }
  }
  if (/^debrief\s+(--)?save$/.test(arg)) return { text: await saveDebrief($, ctx) }
  const isOn = arg !== 'off'
  await update($, skin, () => isOn)
  await $.store.set(SKIN_KEY, isOn)
  if (!isOn) {
    await $.ui.close({ id: PANE })
    return { text: `Sonar Dock standing down. Chat restored.\n${await debrief()}` }
  }
  const opened = await openPane($, ctx)
  return { text: opened.isPlaced ? 'Sonar Dock online.' : 'Sonar Dock is armed: widen the terminal to seat the HUD.' }
}

// Writes the debrief as markdown in the session's working directory, under a name no file has yet,
// and answers with the path (or why it could not).
async function saveDebrief($: EngineInterface, ctx: Context): Promise<string> {
  const s = await read($, stats)
  const at = Date.now()
  const lines = debriefLines(s, (await read($, reserves)).costUsd, at - watchStart(s, await read($, log), ctx.startedAt), ctx.budget.limit, await debriefExtra($, ctx))
  return saveFile($, 'debrief', copy => debriefFileName(at, copy), debriefMarkdown(s, lines, at))
}

// The week's spend before this session, from the history kept (this session's own entry left out).
async function refreshWeek($: EngineInterface, ctx: Context): Promise<void> {
  try {
    const s = await read($, stats)
    const id = await $.session.id().catch(() => null)
    ctx.week.pastUsd = weekSpend(historyOf(await $.store.get(HISTORY_KEY)), Date.now(), id, watchStart(s, await read($, log), ctx.startedAt))
  } catch {
    // Without the history the week counts this session alone.
  }
}

// What the debrief adds besides the stats: the weekly budget, and the rules approved often.
async function debriefExtra($: EngineInterface, ctx: Context): Promise<DebriefExtra> {
  const spent = (await read($, reserves)).costUsd
  const week = ctx.week.limit === null || spent === null ? null : { spent: ctx.week.pastUsd + spent, budget: ctx.week.limit }
  const tune = await $.store.get(APPROVALS_KEY).then(v => tuneNote(approvalsOf(v)), () => null)
  return { week, tune }
}

// /sonar guard add, remove and rules: the person's own red alert rules, kept in the store.
async function guardRules($: EngineInterface, ctx: Context, command: NonNullable<ReturnType<typeof parseRuleCommand>>): Promise<string> {
  const rules = rulesOf(await $.store.get(GUARD_RULES_KEY))
  if (command.kind === 'invalid') return `Sonar Dock guard: ${command.reason}`
  if (command.kind === 'list') {
    ctx.guard.rules = rules
    return rulesReport(rules)
  }
  if (command.kind === 'add') {
    const added = ruleAdded(rules, command.rule)
    if (added.isFull) return `Sonar Dock guard: ${rules.length} rules is the most kept. Remove one first.`
    if (added.isNew) await $.store.set(GUARD_RULES_KEY, added.rules)
    ctx.guard.rules = added.rules
    const note = added.isNew ? `Added: ${command.rule}.` : `${command.rule} is already a rule.`
    return `Sonar Dock guard: ${note}${ctx.guard.isOn ? '' : ' It sounds a red alert; /sonar guard on also holds it for your approval.'}\n${rulesReport(added.rules)}`
  }
  const removed = ruleRemoved(rules, command.target)
  if (removed.removed === null) return `Sonar Dock guard: no rule ${command.target}.\n${rulesReport(rules)}`
  if (removed.rules.length === 0) await $.store.delete(GUARD_RULES_KEY)
  else await $.store.set(GUARD_RULES_KEY, removed.rules)
  ctx.guard.rules = removed.rules
  return `Sonar Dock guard: removed ${removed.removed}.\n${rulesReport(removed.rules)}`
}

// Publishes a threat level the clocks set (it cools), and marks the change on the replay's trail.
async function publishThreat($: EngineInterface, level: number): Promise<void> {
  await update($, threat, () => level)
  const at = Date.now()
  await update($, stats, s => ({ ...s, trail: trailed(s.trail, at, level) }))
}

// Where sounds play: the platform, the mod's folder, and whether the machine is the person's own.
async function soundWhere($: EngineInterface, ctx: Context): Promise<void> {
  try {
    const info = await $.session.info()
    ctx.sound.where = { platform: info.platform, root: $.plugin.root, isRemote: info.isHosted === true || info.isWorkspaceRemote === true }
  } catch {
    // The engine's own player is the fallback.
  }
}

// Brings the pane up on whatever tab is set (no boot sequence): the skin on, the pane opened.
async function showPaneOf($: EngineInterface, text: string): Promise<string> {
  await update($, skin, () => true)
  await $.store.set(SKIN_KEY, true)
  const opened = await $.ui.open({ id: PANE, title: 'Sonar Dock', ...PANE_SIZE })
  return opened.isPlaced ? text : `${text} Widen the terminal to seat the HUD.`
}

// Opens the pane and plays its boot sequence, each line with what it found.
async function openPane($: EngineInterface, ctx: Context) {
  await publishBootNotes($, ctx)
  await update($, boot, () => 0)
  const opened = await $.ui.open({ id: PANE, title: 'Sonar Dock', ...PANE_SIZE })
  for (let step = 1; step <= BOOT_LINES.length + 1; step++) $.clock.after(BOOT_STEP_MS * step, () => void update($, boot, () => step))
  $.clock.after(BOOT_STEP_MS * (BOOT_LINES.length + 3), () => void update($, boot, () => BOOT_DONE))
  return opened
}
