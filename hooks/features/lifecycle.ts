// The session: its start (the pane, the theme, the clocks), the /sonar command, and usage
// readings as they arrive.

import type { EngineInterface, On } from 'claude-code'
import { atom, read, update } from 'claude-code'

import { budgetOf, budgetReport, parseBudget } from '../domain/budget'
import { guardOf, guardReport, parseGuard } from '../domain/guard'
import { debriefFileName, debriefLines, debriefMarkdown, watchStart } from '../domain/debrief'
import { SOUND_INVALID, SOUND_KEY, parseSound, soundOf, soundReport } from '../domain/sound'
import { HISTORY_KEY, entryOf, historyLines, historyOf, isActive, upserted } from '../domain/history'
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
    const first = toReserves(await $.session.usage())
    scene.noteUsage(fiveHourPercent(first))
    pace.note(first, Date.now())
    await update($, reserves, () => first)
    startLoops(
      {
        every: (ms, tick) => void $.clock.every(ms, tick),
        blit: (requestId, key, cells) => $.ui.blit({ requestId, key, cells }).then(r => r.deny === undefined),
        redrawChat: () => $.ui.invalidate('ui.render'),
        publishNow: t => void update($, now, () => t),
        publishThreat: () => void update($, threat, () => hud.level),
        clearAlert: () => void update($, alert, () => null),
        syncMode: () => void syncMode($, appearance),
      },
      ctx,
    )
    $.ui.status(hud.statusText())
    void openPane($)
    return next(e)
  })

  on('command.run', { command: 'sonar' }, async ($, e) => {
    const arg = e.args.trim()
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
      return { text: `Sonar Dock budget: ${budgetReport(ctx.budget.limit, (await read($, reserves)).costUsd)}` }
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
    const guardArg = /^guard(?:\s+(.*))?$/i.exec(arg)
    if (guardArg) {
      const want = parseGuard(guardArg[1] ?? '')
      if (want === 'invalid') return { text: 'Sonar Dock guard: say /sonar guard on or /sonar guard off.' }
      if (want !== 'show') {
        if (want === 'on') await $.store.set(GUARD_KEY, true)
        else await $.store.delete(GUARD_KEY)
        ctx.guard.isOn = want === 'on'
        $.ui.status(hud.statusText())
      }
      return { text: guardReport(ctx.guard.isOn) }
    }
    // The sessions kept in the store, and this one with its figures as they stand.
    if (arg === 'history') {
      const s = await read($, stats)
      const kept = historyOf(await $.store.get(HISTORY_KEY))
      const at = Date.now()
      const entry = entryOf(s, 'current', watchStart(s, await read($, log), ctx.startedAt), at, (await read($, reserves)).costUsd)
      return { text: historyLines(isActive(s) ? upserted(kept, entry) : kept, at).join('\n') }
    }
    if (arg === 'light' || arg === 'dark' || arg === 'auto') {
      await $.store.set(THEME_KEY, arg)
      await syncMode($, appearance)
      return { text: `Sonar Dock palette: ${arg === 'auto' ? `auto (${appearance.current})` : arg}.` }
    }
    const debrief = async () => {
      const s = await read($, stats)
      const started = watchStart(s, await read($, log), ctx.startedAt)
      return debriefLines(s, (await read($, reserves)).costUsd, Date.now() - started, ctx.budget.limit).join('\n')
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
    const over = ctx.budget.crossed(r.costUsd, ctx.budget.limit)
    if (over !== null) $.ui.toast(over, { timeoutMs: TOAST_MS })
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
  const lines = debriefLines(s, (await read($, reserves)).costUsd, at - watchStart(s, await read($, log), ctx.startedAt), ctx.budget.limit)
  const folder = (await $.session.cwd()).replace(/\/+$/, '')
  try {
    for (let copy = 1; copy <= SAVE_TRIES; copy++) {
      const path = `${folder}/${debriefFileName(at, copy)}`
      if ((await $.fs.write(path, debriefMarkdown(s, lines, at), { ifVersion: 0 })).isSet) return `Debrief saved to ${path}`
    }
    return `Could not save the debrief: ${SAVE_TRIES} files for this minute already exist.`
  } catch (error) {
    return `Could not save the debrief: ${error instanceof Error ? error.message : String(error)}`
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
