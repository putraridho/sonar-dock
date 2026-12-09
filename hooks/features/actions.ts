// What the person can change, from a command or a button in the pane: each changes the store, the
// shared context and what is on screen, in one place, so the two ways of asking never differ.

import type { EngineInterface } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { SessionRow, Stats, Tab } from '../../types'
import { COLORS_KEY, CONTRAST_KEY, MOTION_KEY, accessOf } from '../domain/access'
import type { AccessSettings } from '../domain/access'
import { bootNotes } from '../domain/boot'
import { WEEK_BUDGET_KEY, budgetOf } from '../domain/budget'
import { watchStart } from '../domain/debrief'
import { GUARD_RULES_KEY, rulesOf } from '../domain/guard'
import { HISTORY_KEY, entryOf, historyCsv, historyFileName, historyJson, historyOf, isActive, upserted } from '../domain/history'
import type { SessionEntry } from '../domain/history'
import { INTENSITY_KEY, intensityOf } from '../domain/intensity'
import type { Intensity } from '../domain/intensity'
import { LAYOUT_KEY, layoutChoiceOf } from '../domain/layout'
import type { LayoutChoice } from '../domain/layout'
import { BUDGET_HOLD_KEY, SAVER_KEY } from '../domain/saver'
import { SOUND_KEY } from '../domain/sound'
import { SIGNATURE_COUNT } from '../domain/threat'
import { fiveHourPercent } from '../domain/usage'
import type { Context } from '../runtime/context'
import { THEME_KEY, resolveMode } from '../runtime/appearance'
import type { Appearance } from '../runtime/appearance'
import { INITIAL } from '../runtime/state'
import { applyAccess } from '../theme/palette'

// State this file reads or writes.
const tab = atom({ plugin: 'sonar-dock', key: 'tab' } as const, INITIAL.tab)
const rev = atom({ plugin: 'sonar-dock', key: 'rev' } as const, INITIAL.rev)
const tour = atom({ plugin: 'sonar-dock', key: 'tour' } as const, INITIAL.tour)
const sessions = atom({ plugin: 'sonar-dock', key: 'sessions' } as const, INITIAL.sessions)
const inbox = atom({ plugin: 'sonar-dock', key: 'inbox' } as const, INITIAL.inbox)
const missionRev = atom({ plugin: 'sonar-dock', key: 'missionRev' } as const, INITIAL.missionRev)
const bootNotesAtom = atom({ plugin: 'sonar-dock', key: 'bootNotes' } as const, INITIAL.bootNotes)
const mode = atom({ plugin: 'sonar-dock', key: 'mode' } as const, INITIAL.mode)
const stats = atom({ plugin: 'sonar-dock', key: 'stats' } as const, INITIAL.stats)
const log = atom({ plugin: 'sonar-dock', key: 'log' } as const, INITIAL.log)
const reserves = atom({ plugin: 'sonar-dock', key: 'reserves' } as const, INITIAL.reserves)

export const GUARD_KEY = 'guard'
export const BUDGET_KEY = 'budget'
export const TOUR_KEY = 'tour-seen'
export const TABS: readonly Tab[] = ['live', 'session', 'history', 'guard', 'settings']

// Whatever changed, what reads the settings draws again.
export async function bump($: EngineInterface): Promise<void> {
  await update($, rev, n => n + 1)
}

// Reads the look from the store: the intensity, the layout and the accessibility settings. Contrast
// and colors change the palettes in force; reduced motion stills what moves.
export async function loadLook($: EngineInterface, ctx: Context): Promise<void> {
  ctx.look.intensity = intensityOf(await $.store.get(INTENSITY_KEY))
  ctx.look.layout = layoutChoiceOf(await $.store.get(LAYOUT_KEY))
  const access: AccessSettings = { isReduced: accessOf(await $.store.get(MOTION_KEY)), contrast: accessOf(await $.store.get(CONTRAST_KEY)), safe: accessOf(await $.store.get(COLORS_KEY)) }
  ctx.look.access = access
  ctx.motion.isReduced = access.isReduced
  applyAccess(access)
}

export async function setIntensity($: EngineInterface, ctx: Context, level: Intensity): Promise<void> {
  await $.store.set(INTENSITY_KEY, level)
  ctx.look.intensity = level
  await bump($)
}

export async function setLayout($: EngineInterface, ctx: Context, choice: LayoutChoice): Promise<void> {
  if (choice === 'auto') await $.store.delete(LAYOUT_KEY)
  else await $.store.set(LAYOUT_KEY, choice)
  ctx.look.layout = choice
  await bump($)
}

// Changes some of the accessibility settings and keeps them.
export async function setAccess($: EngineInterface, ctx: Context, patch: Partial<AccessSettings>): Promise<AccessSettings> {
  const next: AccessSettings = { ...ctx.look.access, ...patch }
  const keep = async (key: string, isOn: boolean) => (isOn ? $.store.set(key, true) : $.store.delete(key))
  await keep(MOTION_KEY, next.isReduced)
  await keep(CONTRAST_KEY, next.contrast)
  await keep(COLORS_KEY, next.safe)
  ctx.look.access = next
  ctx.motion.isReduced = next.isReduced
  applyAccess(next)
  await bump($)
  return next
}


// Opens a tab of the pane. The History tab reads the sessions kept when it is opened, and the
// Session tab starts the mission report's count-up over.
export async function setTab($: EngineInterface, ctx: Context, to: Tab): Promise<void> {
  if (to === 'history') await publishSessions($, ctx)
  if (to === 'session') await update($, missionRev, n => n + 1)
  await update($, tab, () => to)
}

// The sessions kept, and this one as it stands, newest first, for the History tab.
export async function publishSessions($: EngineInterface, ctx: Context): Promise<void> {
  try {
    const s = await read($, stats)
    const kept = historyOf(await $.store.get(HISTORY_KEY))
    const id = await $.session.id().catch(() => 'current')
    const entry = entryOf(s, id, watchStart(s, await read($, log), ctx.startedAt), Date.now(), (await read($, reserves)).costUsd)
    const list = isActive(s) ? upserted(kept, entry) : kept
    await update($, sessions, () => [...list].sort((a, b) => b.at - a.at) as SessionRow[])
  } catch {
    // The history is a nicety.
  }
}

// Light, dark, or the terminal's own.
export async function setPalette($: EngineInterface, ctx: Context, choice: 'light' | 'dark' | 'auto'): Promise<void> {
  await $.store.set(THEME_KEY, choice)
  await syncMode($, ctx.appearance)
}

export type Flag = 'guard' | 'saver' | 'hold' | 'sound'

// Turns guard, the saver, the budget hold or sound on or off, and keeps it.
export async function setFlag($: EngineInterface, ctx: Context, flag: Flag, isOn: boolean): Promise<void> {
  const key = { guard: GUARD_KEY, saver: SAVER_KEY, hold: BUDGET_HOLD_KEY, sound: SOUND_KEY }[flag]
  // Sound is kept as an explicit false, as it always was; the rest are removed when off.
  if (flag === 'sound') await $.store.set(key, isOn)
  else if (isOn) await $.store.set(key, true)
  else await $.store.delete(key)
  if (flag === 'guard') ctx.guard.isOn = isOn
  else if (flag === 'saver') ctx.saver.isOn = isOn
  else if (flag === 'hold') ctx.saver.isBudgetHold = isOn
  else ctx.sound.isOn = isOn
  $.ui.status(ctx.hud.statusText())
  await bump($)
}

// Sets the session's budget or the week's (null clears it).
export async function setBudget($: EngineInterface, ctx: Context, which: 'budget' | 'week', amount: number | null): Promise<void> {
  const key = which === 'week' ? WEEK_BUDGET_KEY : BUDGET_KEY
  if (amount === null) await $.store.delete(key)
  else await $.store.set(key, amount)
  const limit = amount === null ? null : budgetOf(amount)
  if (which === 'week') ctx.week.limit = limit
  else ctx.budget.limit = limit
  await bump($)
}

// Resolves light or dark again and publishes it if it changed.
export async function syncMode($: EngineInterface, appearance: Appearance): Promise<void> {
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

// Marks the welcome tour seen (or shows it again), and keeps that.
export async function setTour($: EngineInterface, isShown: boolean): Promise<void> {
  if (isShown) await $.store.delete(TOUR_KEY)
  else await $.store.set(TOUR_KEY, true)
  await update($, tour, () => isShown)
}

// What the boot lines found, read now, kept for the pane to show beside them.
export async function publishBootNotes($: EngineInterface, ctx: Context): Promise<void> {
  const res = await read($, reserves)
  const five = fiveHourPercent(res)
  const usage = five === null && res.contextPercent === null ? null : [five === null ? null : `5-hour ${Math.round(five)}%`, res.contextPercent === null ? null : `context ${Math.round(res.contextPercent)}%`].filter(Boolean).join(' · ')
  const rules = rulesOf(await $.store.get(GUARD_RULES_KEY))
  const kept = historyOf(await $.store.get(HISTORY_KEY)).length
  const notes = bootNotes({
    platform: ctx.sound.where.platform ?? 'terminal',
    mode: ctx.appearance.current,
    intensity: ctx.look.intensity,
    signatures: SIGNATURE_COUNT,
    rules: rules.length,
    usage,
    guard: ctx.guard.isOn,
    saver: ctx.saver.isOn,
    hold: ctx.saver.isBudgetHold,
    sound: ctx.sound.isOn,
    budget: ctx.budget.limit,
    sessions: kept,
  })
  await update($, bootNotesAtom, () => notes)
}


const SAVE_TRIES = 9

// Writes the history kept, this session's entry included, as CSV or JSON in the working directory.
export async function exportHistory($: EngineInterface, ctx: Context, format: 'csv' | 'json'): Promise<string> {
  const { entry, kept, isLive } = await historyNow($, ctx)
  const list = isLive ? upserted(kept, entry) : kept
  if (list.length === 0) return 'Sonar Dock history: no sessions to export yet.'
  const at = Date.now()
  return saveFile($, 'history', copy => historyFileName(at, format, copy), format === 'csv' ? historyCsv(list) : historyJson(list))
}

// Writes `text` in the session's working directory under the first of `nameOf(1..)` no file has, so
// none is overwritten; answers with the path, or why it could not.
export async function saveFile($: EngineInterface, what: string, nameOf: (copy: number) => string, text: string): Promise<string> {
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
export async function historyNow($: EngineInterface, ctx: Context): Promise<{ entry: SessionEntry; kept: SessionEntry[]; isLive: boolean }> {
  const s: Stats = await read($, stats)
  const kept = historyOf(await $.store.get(HISTORY_KEY))
  const id = await $.session.id().catch(() => 'current')
  const entry = entryOf(s, id, watchStart(s, await read($, log), ctx.startedAt), Date.now(), (await read($, reserves)).costUsd)
  return { entry, kept, isLive: isActive(s) }
}


// The notices in the pane, cleared.
export async function clearNotices($: EngineInterface): Promise<void> {
  await update($, inbox, () => [])
}

// Removes the person's own guard rule at `index` of the list, and keeps the rest.
export async function removeRule($: EngineInterface, ctx: Context, index: number): Promise<void> {
  const rules = rulesOf(await $.store.get(GUARD_RULES_KEY))
  const rest = rules.filter((_, i) => i !== index)
  if (rest.length === 0) await $.store.delete(GUARD_RULES_KEY)
  else await $.store.set(GUARD_RULES_KEY, rest)
  ctx.guard.rules = rest
  await bump($)
}
