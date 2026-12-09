// What Claude does, as the HUD records it: each prompt opens a turn, each tool call becomes a log
// line and a radar contact (and maybe a red alert), and each finished turn leaves a record.

import type { EngineInterface, On } from 'claude-code'
import { atom, read, update } from 'claude-code'

import type { LogLine, Mark, Reserves, Stats, TurnRecord } from '../../types'
import { DONE_KEY, DONE_SIGNAL_MS, awayOptions, turnSignal } from '../domain/attention'
import { PROMPT_KIND, compactionLine, describeCall, failureOf, isCall, isFromPerson, isRepeatPrompt, promptLine, stoppedLine, tagOf } from '../domain/calls'
import { churnOf } from '../domain/churn'
import type { Churn } from '../domain/churn'
import { costed, promptOf, turnCost } from '../domain/costly'
import { watchStart } from '../domain/debrief'
import { compactToast } from '../domain/forecast'
import { warmed } from '../domain/heat'
import { HISTORY_KEY, entryOf, historyOf, isActive, upserted, weekSpend } from '../domain/history'
import { trailed } from '../domain/replay'
import { HOG_FLOOR_TOKENS, fileSignature, hogToast, hogged, isStateChanging, repeatOf, repeatReason, stopToast, stopWords, stopped, tokensOf } from '../domain/saver'
import { slowed } from '../domain/slow'
import { stallKey } from '../domain/stall'
import { isTestCommand, testAlert, tested } from '../domain/tests'
import { APPROVALS_KEY, approvalsOf, approved, ruleOf } from '../domain/tune'
import { turnSound } from '../domain/sound'
import type { SoundKind } from '../domain/sound'
import { DANGER_STEP, FAILURE_FLOOR, threatName, threatOf } from '../domain/threat'
import type { Threat } from '../domain/threat'
import { TOOLS, toolKind } from '../domain/tools'
import type { ToolKind } from '../domain/tools'
import { fiveHourPercent, toReserves } from '../domain/usage'
import type { Repeat } from '../domain/saver'
import { fit } from '../text/format'
import type { Context } from '../runtime/context'
import { sound } from './sounds'
import { tell } from './tell'
import type { Began } from '../runtime/saver'
import { INITIAL, LOG_LIMIT, MARK_LIMIT, TURN_LIMIT } from '../runtime/state'

// State this file reads or writes.
const log = atom({ plugin: 'sonar-dock', key: 'log' } as const, INITIAL.log)
const stats = atom({ plugin: 'sonar-dock', key: 'stats' } as const, INITIAL.stats)
const threat = atom({ plugin: 'sonar-dock', key: 'threat' } as const, INITIAL.threat)
const alert = atom({ plugin: 'sonar-dock', key: 'alert' } as const, INITIAL.alert)
const turns = atom({ plugin: 'sonar-dock', key: 'turns' } as const, INITIAL.turns)
const reserves = atom({ plugin: 'sonar-dock', key: 'reserves' } as const, INITIAL.reserves)
const lock = atom({ plugin: 'sonar-dock', key: 'lock' } as const, INITIAL.lock)

const ALERT_TOAST_MS = 6000
const STATUS_DETAIL = 40
const RECORDED_CALLS = 120
const HISTORY_TRIES = 3
const STORE_TRIES = 3

export function installTelemetry(on: On, ctx: Context): void {
  const { scene, hud, surfaces, agents } = ctx

  on('prompt.submit', async ($, e, next) => {
    const at = Date.now()
    const text = promptLine(e.text)
    const isRepeat = isRepeatPrompt(await read($, log), text, at)
    if (!isRepeat) await update($, stats, s => ({ ...s, turns: s.turns + 1, turnStartedAt: at }))
    // A new turn: what the saver saw answered is no longer a sure thing in the context.
    if (!isRepeat) ctx.saver.forget()
    if (!isRepeat && isFromPerson(e.origin)) {
      const asked: LogLine = { id: `prompt:${at}`, at, tool: 'YOU', detail: text, state: 'ok', kind: PROMPT_KIND }
      await update($, log, list => [...list, asked].slice(-LOG_LIMIT))
    }
    ctx.turn.costAtStart = (await read($, reserves)).costUsd
    scene.think()
    $.ui.status(hud.statusText('ENGAGED'))
    return next(e)
  }).catch((_$, e, next) => next(e))

  // The conversation was compacted: a rule in the feed, not a call. A subagent's own compaction and
  // a precompute (which installs nothing) leave none, nor does a veto.
  on('session.compact', async ($, e, next) => {
    const done = await next(e)
    if (done.skip === undefined && e.trigger !== 'precompute' && e.agentId === undefined) {
      await update($, log, list => [...list, compactionLine(Date.now())].slice(-LOG_LIMIT))
      ctx.forecast.reset()
      // Nothing answered before the compaction is still there word for word.
      ctx.saver.forget()
    }
    return done
  })

  // The session ends (not always: a crash or a kill raises nothing, which turn.complete covers):
  // its entry is kept in the history, under the bound the exit allows.
  on('session.end', async ($, e, next) => {
    await saveHistory($, ctx, e.sessionId)
    return next(e)
  }).catch((_$, e, next) => next(e))

  on('tool.call', async ($, e, next) => {
    // The saver first: a call that repeats one already answered goes no further, and is no failure.
    const screened = await screenCall($, ctx, e)
    if (screened.stop !== null) return screened.stop
    const kind = toolKind(e.tool)
    // The call was let go: whatever was held for it is held no more.
    const wasLocked = ctx.hud.lock?.id === e.tool_use_id
    ctx.hud.release(e.tool_use_id)
    ctx.stress.release(e.tool_use_id)
    if (wasLocked) await update($, lock, () => null)
    const detail = describeCall(e)
    const tag = tagOf(detail)
    const id = e.tool_use_id
    const agent = agents.numberOf(e.agentId)
    surfaces.callStarted(id, kind)
    agents.callStarted(agent, Date.now(), kind, detail)
    scene.toolStarted(kind, tag)
    const blip = hud.addBlip(kind, tag, scene.now(), agent)
    // The command itself, not the description given for it: a calm description can hide a rm -rf.
    await raiseAlarm($, ctx, e.tool, e)
    await update($, log, list => [...list, { id, at: Date.now(), tool: TOOLS[kind].tag, detail, state: 'run', kind, agent } satisfies LogLine].slice(-LOG_LIMIT))
    $.ui.status(hud.statusText(`${TOOLS[kind].tag} ${fit(detail, STATUS_DETAIL).trim()}`))

    const began = Date.now()
    // Subagents and waits run as long as they need to: they are never stalled.
    if (kind !== 'agent' && kind !== 'clock') ctx.stalls.begin(id, stallKey(e.tool, e), began)
    const ran = await next(e).finally(() => {
      surfaces.callEnded(id)
      agents.callEnded(agent, Date.now())
      if (!surfaces.isToolRunning) scene.toolsSettled()
    })

    const isFailed = ran.isError === true || ran.deny !== undefined
    // A failure flashes (where that is on): the radar jumps, the line it lands on lights up.
    if (isFailed && ctx.look.effects.flash) ctx.stress.flash()
    const repeated = ctx.streaks.note(e.tool, isFailed)
    if (repeated) await raiseRepeat($, ctx, repeated)
    blip.isLive = false
    blip.isFailed = isFailed
    await update($, log, list => list.map((l): LogLine => (l.id === id ? { ...l, state: isFailed ? 'err' : 'ok', end: Date.now() } : l)))
    const mark: Mark = { at: Date.now(), tool: TOOLS[kind].tag, detail, ...(isFailed ? { reason: failureOf(ran) } : {}) }
    // A call's time is its run: the wait for the person to allow it is left out.
    const ms = Date.now() - began - ctx.asks.take(id, Date.now())
    ctx.stalls.end(id, ms, !isFailed)
    // A call the person was asked about and let run: its rule counts toward a suggestion.
    const rule = ctx.asks.takeAsked(id) && ran.deny === undefined ? ruleOf(e.tool, e, ctx.guard.rules) : null
    if (rule !== null) void countApproval($, rule)
    // A hold the person let go: the call it held ran.
    if (ran.deny === undefined) ctx.saver.settle(id)
    await update($, stats, s => ({ ...tally(s, kind, isFailed, (e as { file_path?: unknown }).file_path, mark, churnOf(e.tool, e)), slow: slowed(s.slow ?? [], { ...mark, at: began, ms }) }))
    if (!isFailed) await noteAnswer($, ctx, mark, agent, screened, tokensOf(ran.text))
    if (isFailed) await setThreat($, ctx, Math.max(hud.level, FAILURE_FLOOR))
    // A denied command never ran: it says nothing of the tests.
    if (ran.deny === undefined) await notePulse($, ctx, e, isFailed, repeated !== null)
    return ran
  }).catch((_$, e, next) => next(e))

  on('turn.complete', async ($, e, next) => {
    scene.rest()
    const s = await read($, stats)
    if (s.turnStartedAt !== null) {
      const started = s.turnStartedAt
      const mine = (await read($, log)).filter(l => l.at >= started && isCall(l))
      if (mine.length > 0) await tell($, ctx, 'quiet', `✦ SWEEP COMPLETE ▸ ${Math.round((Date.now() - started) / 1000)}s · ${mine.length} ops · threat ${threatName(hud.level)}`)
      const record = recordOf(e.turnId, mine, started, e.durationMs, fiveHourPercent(await read($, reserves)))
      await update($, turns, all => [...all, record].slice(-TURN_LIMIT))
      if (e.agentId === undefined) await noteTurn($, ctx, started, mine.length, e.isAborted)
    }
    await update($, stats, x => ({ ...x, turnStartedAt: null }))
    await saveHistory($, ctx)
    surfaces.turnEnded()
    // The turn is done and it is the person's move: a short signal, and for a long turn a
    // notification that only reaches someone who has left.
    const signal = turnSignal(e)
    const chirp = turnSound(signal !== null, e.durationMs)
    if (chirp) sound($, ctx, chirp)
    if (signal) {
      scene.waitFor('done', signal.note, DONE_SIGNAL_MS)
      if (signal.notify !== undefined) await $.ui.notify(signal.notify, awayOptions(DONE_KEY)).then(r => r.isSent && scene.sent(DONE_KEY), () => undefined)
    }
    $.ui.status(hud.statusText(signal ? 'TURN DONE' : undefined))
    return next(e)
  })
}

// The session's usage as it stands: read now, not taken from the last measure, which may not have
// come for the turn that just ended. The last measure stands in if the read fails.
function latestReserves($: EngineInterface): Promise<Reserves> {
  return $.session.usage().then(toReserves, () => read($, reserves))
}

// A main-loop turn ended: what it cost, if it cost anything, joins the costliest turns; and the
// context's percent joins the forecast, which toasts once as compaction comes within two turns.
async function noteTurn($: EngineInterface, ctx: Context, started: number, ops: number, isAborted: boolean): Promise<void> {
  const res = await latestReserves($)
  const usd = turnCost(res.costUsd, ctx.turn.costAtStart)
  if (usd !== null) {
    const prompt = promptOf(await read($, log), started)
    await update($, stats, s => ({ ...s, costly: costed(s.costly ?? [], { at: started, usd, prompt, ops }) }))
  }
  if (!ctx.forecast.hasTarget) {
    const breakdown = await $.session.usage({ breakdown: 'summary' }).then(u => ({ threshold: u.context.breakdown?.autoCompactThreshold, window: u.context.window }), () => undefined)
    ctx.forecast.setTarget(breakdown?.threshold, breakdown?.window)
  }
  if (!isAborted) ctx.forecast.note(res.contextPercent)
  const left = ctx.forecast.soon(res.contextPercent)
  if (left !== null) await tell($, ctx, 'notice', compactToast(left), ALERT_TOAST_MS)
}

// Keeps the session's entry in the history in the store: added, or refreshed if it is there. The
// store is shared by every session, so it is written only if no other write came between.
// Best effort: a store that will not answer costs the entry, never the hook.
async function saveHistory($: EngineInterface, ctx: Context, endedId?: string): Promise<void> {
  try {
    const s = await read($, stats)
    if (!isActive(s)) return
    const started = watchStart(s, await read($, log), ctx.startedAt)
    const id = endedId ?? (await $.session.id().catch(() => String(started)))
    const entry = entryOf(s, id, started, Date.now(), (await latestReserves($)).costUsd)
    for (let tries = 0; tries < HISTORY_TRIES; tries++) {
      const held = await $.store.get(HISTORY_KEY, { isVersioned: true })
      const list = historyOf(held?.value)
      // The week's spend before this session, for the weekly budget, from the list as it now stands.
      ctx.week.pastUsd = weekSpend(list, Date.now(), id, started)
      const saved = await $.store.set(HISTORY_KEY, upserted(list, entry), { ifVersion: held?.version ?? 0 })
      if (saved?.isSet !== false) return
    }
  } catch {
    // The history is a nicety.
  }
}

/** What the saver made of a call that is about to run: a stop, or what to remember of it once answered. */
type Screened = { stop: { deny: string } | null; repeat: Repeat | null; began: Began; sig: string | null }

// The saver looks at a call before it runs. With it on, a call that repeats one answered this turn
// (same file unchanged, same search or read-only command with nothing changed since) is refused
// with a word to Claude; the stop is counted, drawn in the log and toasted. Any trouble reading the
// file's state lets the call go: the saver never stops what it cannot be sure of.
async function screenCall($: EngineInterface, ctx: Context, e: { tool: string; agentId?: string | undefined }): Promise<Screened> {
  const began = ctx.saver.begin(isStateChanging(e.tool, e))
  const none: Screened = { stop: null, repeat: null, began, sig: null }
  if (!ctx.saver.isOn) return none
  try {
    const repeat = repeatOf(e.tool, e, e.agentId)
    if (repeat === null) return none
    const sig = repeat.path === null ? null : fileSignature(await $.fs.stat(repeat.path).catch(() => undefined))
    const hit = ctx.saver.check(repeat, sig, began)
    if (hit === null) return { stop: null, repeat, began, sig }
    const at = Date.now()
    const mark: Mark = { at, tool: TOOLS[toolKind(e.tool)].tag, detail: repeat.label, tokens: hit.tokens }
    await update($, stats, s => ({ ...s, saved: stopped(s.saved, mark) }))
    await update($, log, list => [...list, stoppedLine(at, stopWords(repeat, hit.tokens), began.n)].slice(-LOG_LIMIT))
    await tell($, ctx, 'quiet', stopToast(repeat, hit.tokens), ALERT_TOAST_MS)
    return { stop: { deny: repeatReason(repeat) }, repeat, began, sig }
  } catch {
    return none
  }
}

// A call was answered: with the saver on, what it returned joins what is known to be in the context;
// and an output that took a great deal of room is kept for the hogs list (and toasted, once in a while).
// Only the main loop's: a subagent's output fills a context of its own.
async function noteAnswer($: EngineInterface, ctx: Context, mark: Mark, agent: number | undefined, screened: Screened, tokens: number): Promise<void> {
  if (screened.repeat !== null) ctx.saver.remember(screened.repeat, screened.began, screened.sig, tokens)
  if (agent !== undefined || tokens < HOG_FLOOR_TOKENS) return
  const big: Mark = { ...mark, tokens }
  await update($, stats, s => ({ ...s, hogs: hogged(s.hogs, big) }))
  if (ctx.saver.isHogToastDue(tokens, Date.now())) await tell($, ctx, 'quiet', hogToast(big), ALERT_TOAST_MS)
}

// A call that matches the threat matrix raises the level by its weight and sounds the alarm: a red
// alert for the dangerous ones, a caution for the rest.
async function raiseAlarm($: EngineInterface, ctx: Context, tool: string, input: unknown): Promise<void> {
  const danger = threatOf(tool, input, ctx.guard.rules)
  if (!danger) return
  // A red alert has its own klaxon: no rising tone before it.
  await setThreat($, ctx, ctx.hud.level + danger.step, danger.step >= DANGER_STEP)
  await update($, alert, () => danger.name)
  const word = danger.step >= DANGER_STEP ? 'RED ALERT' : 'CAUTION'
  await tell($, ctx, danger.step >= DANGER_STEP ? 'urgent' : 'notice', `⚠ ${word} ▸ ${danger.name} DETECTED`, ALERT_TOAST_MS)
  // Only a red alert sounds the klaxon: a caution, and a run of failures, stay quiet.
  if (danger.step >= DANGER_STEP) sound($, ctx, 'klaxon')
}

// A run of failures from one tool: one level up, the alert named for it, and a toast.
async function raiseRepeat($: EngineInterface, ctx: Context, repeat: Threat): Promise<void> {
  await setThreat($, ctx, ctx.hud.level + repeat.step)
  await update($, alert, () => repeat.name)
  await tell($, ctx, 'notice', `⚠ ${repeat.name}`, ALERT_TOAST_MS)
}

// Sets the threat level, and the session's peak and the replay's trail with it.
async function setThreat($: EngineInterface, ctx: Context, level: number, isSilent = false): Promise<void> {
  const before = ctx.hud.level
  const set = await update($, threat, () => ctx.hud.setLevel(level))
  // A level climbed: a rising tone (with sound on, at tactical and combat).
  if (set > before && !isSilent && ctx.look.effects.layeredSound) sound($, ctx, 'rise')
  const at = Date.now()
  await update($, stats, s => ({ ...s, peak: Math.max(set, s.peak ?? 0), trail: trailed(s.trail, at, set) }))
}

// A shell command that ran a test suite: its outcome joins the pulse, and a run of failing suites
// raises the threat once, unless the same call already raised it as a run of failures. A command
// sent to the background has no outcome yet, so it is left out.
async function notePulse($: EngineInterface, ctx: Context, call: { tool: string }, isFailed: boolean, isRaised: boolean): Promise<void> {
  if (call.tool !== 'Bash') return
  const input = call as { command?: unknown; run_in_background?: unknown }
  if (typeof input.command !== 'string' || input.run_in_background === true || !isTestCommand(input.command)) return
  const command = input.command
  const pulse = await update($, stats, s => ({ ...s, tests: tested(s.tests, Date.now(), !isFailed, command) }))
  const alarm = testAlert(pulse.tests)
  if (alarm && !isRaised) await raiseRepeat($, ctx, alarm)
}

// One more approval for `rule`, kept in the store, which every session shares: written only if no
// other write came between. Best effort, like the history.
async function countApproval($: EngineInterface, rule: string): Promise<void> {
  try {
    for (let tries = 0; tries < STORE_TRIES; tries++) {
      const held = await $.store.get(APPROVALS_KEY, { isVersioned: true })
      const saved = await $.store.set(APPROVALS_KEY, approved(approvalsOf(held?.value), rule, Date.now()), { ifVersion: held?.version ?? 0 })
      if (saved?.isSet !== false) return
    }
  } catch {
    // The counts are a nicety.
  }
}

function tally(s: Stats, kind: ToolKind, isFailed: boolean, path: unknown, mark: Mark, churn: Churn | null = null): Stats {
  const isEdit = kind === 'edit'
  const isWarm = !isFailed && typeof path === 'string' && (isEdit || kind === 'read')
  const isNewFile = isEdit && typeof path === 'string' && !s.files.includes(path)
  const edited = s.edited ?? []
  const failed = s.failed ?? []
  // The lines changed count for an edit that went through: in the session's total, and on its file.
  const changed = isEdit && !isFailed ? churn : null
  return {
    ...s,
    ops: s.ops + 1,
    kinds: { ...s.kinds, [kind]: (s.kinds?.[kind] ?? 0) + 1 },
    heat: isWarm ? warmed(s.heat ?? {}, path, isEdit ? 'e' : 'r', changed) : s.heat,
    churn: changed ? { a: (s.churn?.a ?? 0) + changed.add, d: (s.churn?.d ?? 0) + changed.del } : s.churn,
    edits: s.edits + (isEdit && !isFailed ? 1 : 0),
    errors: s.errors + (isFailed ? 1 : 0),
    files: isNewFile ? [...s.files, path] : s.files,
    edited: isEdit && !isFailed ? [...edited, mark].slice(-MARK_LIMIT) : edited,
    failed: isFailed ? [...failed, mark].slice(-MARK_LIMIT) : failed,
  }
}

function recordOf(id: string, lines: readonly LogLine[], started: number, ms: number, fiveHour: number | null): TurnRecord {
  return {
    id,
    ms,
    ops: lines.length,
    errors: lines.filter(l => l.state === 'err').length,
    fiveHour,
    calls: lines.slice(-RECORDED_CALLS).map(l => ({ s: l.at - started, e: (l.end ?? Date.now()) - started, k: l.kind ?? 'other', f: l.state === 'err', a: l.agent })),
  }
}
