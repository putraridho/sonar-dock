// The session: its start (the pane, the theme, the clocks), the /sonar command, and usage
// readings as they arrive.

import type { EngineInterface, On } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { Stats } from '../../types'
import { WEEK_BUDGET_KEY, budgetOf, budgetReport, parseBudget, weekReport } from '../domain/budget'
import { GUARD_RULES_KEY, guardOf, guardReport, parseGuard, parseRuleCommand, ruleAdded, ruleRemoved, rulesOf, rulesReport } from '../domain/guard'
import { debriefFileName, debriefLines, debriefMarkdown, watchStart } from '../domain/debrief'
import type { DebriefExtra } from '../domain/debrief'
import { trailed } from '../domain/replay'
import { SOUND_INVALID, SOUND_KEY, parseSound, soundOf, soundReport } from '../domain/sound'
import { HISTORY_KEY, compareLines, entryOf, historyCsv, historyFileName, historyJson, historyLines, historyOf, isActive, upserted, weekSpend } from '../domain/history'
import type { SessionEntry } from '../domain/history'
import { APPROVALS_KEY, approvalsOf, tuneLines, tuneNote } from '../domain/tune'
import { fiveHourPercent, roughly, toReserves, windowName } from '../domain/usage'
import type { Appearance } from '../runtime/appearance'
import { THEME_KEY, resolveMode } from '../runtime/appearance'
import type { Context } from '../runtime/context'
import { BOOT_LINES, PANE } from '../runtime/hud'
import { BOOT_DONE, INITIAL } from '../runtime/state'
import { startLoops } from './loops'

// State this file reads or writes.
const threat = atom({ plugin: 'sonar-dock', key: 'threat' } as const, INITIAL.threat)
const alert = atom({ plugin: 'sonar-dock', key: 'alert' } as const, INITIAL.alert)
const boot = atom({ plugin: 'sonar-dock', key: 'boot' } as const, INITIAL.boot)
const now = atom({ plugin: 'sonar-dock', key: 'now' } as const, INITIAL.now)
const mode = atom({ plugin: 'sonar-dock', key: 'mode' } as const, INITIAL.mode)
const skin = atom({ plugin: 'sonar-dock', key: 'skin' } as const, INITIAL.skin)
const reserves = atom({ plugin: 'sonar-dock', key: 'reserves' } as const, INITIAL.reserves)
const stats = atom({ plugin: 'sonar-dock', key: 'stats' } as const, INITIAL.stats)
const log = atom({ plugin: 'sonar-dock', key: 'log' } as const, INITIAL.log)
const replay = atom({ plugin: 'sonar-dock', key: 'replay' } as const, INITIAL.replay)

const SKIN_KEY = 'skin'
const BUDGET_KEY = 'budget'
const GUARD_KEY = 'guard'
const PANE_SIZE = { columns: 66, rows: 40 }
const BOOT_STEP_MS = 280
const TOAST_MS = 6000
const SAVE_TRIES = 9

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
    ctx.week.limit = budgetOf(await $.store.get(WEEK_BUDGET_KEY))
    await soundWhere($, ctx)
    const first = toReserves(await $.session.usage())
    // The spend breakdown charges each model step what the cost rose by from here.
    ctx.spend.lastUsd = first.costUsd
    scene.noteUsage(fiveHourPercent(first))
    pace.note(first, Date.now())
    await update($, reserves, () => first)
    await refreshWeek($, ctx)
    startLoops(
      {
        every: (ms, tick) => void $.clock.every(ms, tick),
        blit: (requestId, key, cells) => $.ui.blit({ requestId, key, cells }).then(r => r.deny === undefined),
        redrawChat: () => $.ui.invalidate('ui.render'),
        publishNow: t => void update($, now, () => t),
        publishThreat: () => void publishThreat($, hud.level),
        clearAlert: () => void update($, alert, () => null),
        syncMode: () => void syncMode($, appearance),
        toast: text => $.ui.toast(text, { timeoutMs: TOAST_MS }),
      },
      ctx,
    )
    $.ui.status(hud.statusText())
    void openPane($)
    return next(e)
  })

  on('command.run', { command: 'sonar' }, async ($, e) => {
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
      const opened = await openPane($)
      return { text: opened.isPlaced ? 'Sonar Dock replay: step through the log in the pane; ✕ returns to the live feed.' : 'Sonar Dock replay is ready: widen the terminal to seat the HUD.' }
    }
    // The sessions kept in the store, and this one with its figures as they stand.
    if (arg === 'history') {
      const { entry, kept, isLive } = await historyNow($, ctx)
      return { text: historyLines(isLive ? upserted(kept, entry) : kept, Date.now()).join('\n') }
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
    if (arg === 'debrief') return { text: await debrief() }
    if (/^debrief\s+(--)?save$/.test(arg)) return { text: await saveDebrief($, ctx) }
    const isOn = arg !== 'off'
    await update($, skin, () => isOn)
    await $.store.set(SKIN_KEY, isOn)
    if (!isOn) {
      await $.ui.close({ id: PANE })
      return { text: `Sonar Dock standing down. Chat restored.\n${await debrief()}` }
    }
    const opened = await openPane($)
    return { text: opened.isPlaced ? 'Sonar Dock online.' : 'Sonar Dock is armed: widen the terminal to seat the HUD.' }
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
    ctx.week.limit = budgetOf(await $.store.get(WEEK_BUDGET_KEY))
    const over = ctx.budget.crossed(r.costUsd, ctx.budget.limit)
    if (over !== null) $.ui.toast(over, { timeoutMs: TOAST_MS })
    // The week's spend is what the sessions before this one spent, and this one so far.
    const weekOver = ctx.weekBudget.crossed(r.costUsd === null ? null : ctx.week.pastUsd + r.costUsd, ctx.week.limit)
    if (weekOver !== null) $.ui.toast(weekOver, { timeoutMs: TOAST_MS })
    for (const l of limits.crossed(r)) $.ui.toast(`${windowName(l.kind)} usage at ${Math.round(l.percentUsed)}%`, { timeoutMs: TOAST_MS })
    // Before a line is crossed: a window whose pace says it fills soon, ahead of its reset.
    for (const s of pace.soon(r, at)) $.ui.toast(`${windowName(s.kind)} window full in ${roughly(s.ms)} at this pace`, { timeoutMs: TOAST_MS })
    return next(e)
  })
}

// Writes the debrief as markdown in the session's working directory, under a name no file has yet,
// and answers with the path (or why it could not).
async function saveDebrief($: EngineInterface, ctx: Context): Promise<string> {
  const s = await read($, stats)
  const at = Date.now()
  const lines = debriefLines(s, (await read($, reserves)).costUsd, at - watchStart(s, await read($, log), ctx.startedAt), ctx.budget.limit, await debriefExtra($, ctx))
  return saveFile($, 'debrief', copy => debriefFileName(at, copy), debriefMarkdown(s, lines, at))
}

// Writes the history kept, this session's entry included, as CSV or JSON in the working directory.
async function exportHistory($: EngineInterface, ctx: Context, format: 'csv' | 'json'): Promise<string> {
  const { entry, kept, isLive } = await historyNow($, ctx)
  const list = isLive ? upserted(kept, entry) : kept
  if (list.length === 0) return 'Sonar Dock history: no sessions to export yet.'
  const at = Date.now()
  return saveFile($, 'history', copy => historyFileName(at, format, copy), format === 'csv' ? historyCsv(list) : historyJson(list))
}

// Writes `text` in the session's working directory under the first of `nameOf(1..)` no file has, so
// none is overwritten; answers with the path, or why it could not.
async function saveFile($: EngineInterface, what: string, nameOf: (copy: number) => string, text: string): Promise<string> {
  const folder = (await $.session.cwd()).replace(/\/+$/, '')
  const title = what.charAt(0).toUpperCase() + what.slice(1)
  try {
    for (let copy = 1; copy <= SAVE_TRIES; copy++) {
      const path = `${folder}/${nameOf(copy)}`
      if ((await $.fs.write(path, text, { ifVersion: 0 })).isSet) return `${title} saved to ${path}`
    }
    return `Could not save the ${what}: ${SAVE_TRIES} files for this minute already exist.`
  } catch (error) {
    return `Could not save the ${what}: ${error instanceof Error ? error.message : String(error)}`
  }
}

// This session's entry as it stands, the sessions kept, and whether this one did anything yet.
async function historyNow($: EngineInterface, ctx: Context): Promise<{ entry: SessionEntry; kept: SessionEntry[]; isLive: boolean }> {
  const s: Stats = await read($, stats)
  const kept = historyOf(await $.store.get(HISTORY_KEY))
  const id = await $.session.id().catch(() => 'current')
  const entry = entryOf(s, id, watchStart(s, await read($, log), ctx.startedAt), Date.now(), (await read($, reserves)).costUsd)
  return { entry, kept, isLive: isActive(s) }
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

// Opens the pane and plays its boot sequence.
async function openPane($: EngineInterface) {
  await update($, boot, () => 0)
  const opened = await $.ui.open({ id: PANE, title: 'Sonar Dock', ...PANE_SIZE })
  for (let step = 1; step <= BOOT_LINES.length + 1; step++) $.clock.after(BOOT_STEP_MS * step, () => void update($, boot, () => step))
  $.clock.after(BOOT_STEP_MS * (BOOT_LINES.length + 3), () => void update($, boot, () => BOOT_DONE))
  return opened
}

// Resolves light or dark again and publishes it if it changed.
async function syncMode($: EngineInterface, appearance: Appearance): Promise<void> {
  const row = (await $.config.list()).find(r => r.key === 'theme')
  const theme = typeof row?.value === 'string' ? row.value : 'auto'
  const next = await resolveMode(await $.store.get(THEME_KEY), theme, async () => {
    try {
      const r = await $.process.run(['defaults', 'read', '-g', 'AppleInterfaceStyle'], { timeoutMs: 3000 })
      return r.exitCode === 0 && r.stdout.includes('Dark')
    } catch {
      return true
    }
  })
  if (next !== appearance.current || (await read($, mode)) !== next) {
    appearance.current = next
    await update($, mode, () => next)
  }
}
