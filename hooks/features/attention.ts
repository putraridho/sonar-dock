// When Claude is blocked on the person: a permission prompt, a question, a dialog. The scene
// shows "Needs you" with what it waits on, a toast says so once, and a notification, held
// until the person has had time to leave, reaches them if they are away. The finished-turn signal
// is raised in telemetry's turn.complete hook, the one hook that event has.

import type { EngineInterface, On } from 'claude-code'
import { atom, update } from 'claude-code'

import { ASK_KEY, askNote, askText, askToast, awayOptions, statusNote, waitNote } from '../domain/attention'
import type { SoundKind } from '../domain/sound'
import { describeCall, tagOf } from '../domain/calls'
import { guardToast, guardVerdict } from '../domain/guard'
import { holdVerdict, paused } from '../domain/saver'
import type { Hold } from '../domain/saver'
import { threatOf } from '../domain/threat'
import { TOOLS, toolKind } from '../domain/tools'
import { toReserves } from '../domain/usage'
import type { Context } from '../runtime/context'
import { INITIAL } from '../runtime/state'
import { sound } from './sounds'
import { tell } from './tell'

// State this file writes.
const stats = atom({ plugin: 'sonar-dock', key: 'stats' } as const, INITIAL.stats)
const lock = atom({ plugin: 'sonar-dock', key: 'lock' } as const, INITIAL.lock)

const TOAST_MS = 6000

export function installAttention(on: On, ctx: Context): void {
  const { scene, hud, surfaces, asks } = ctx

  // A verdict of ask puts the call to the person: the wait begins now, ahead of the prompt itself,
  // and session.state confirms it below. A query ($.tool.check, no call id) asks nobody.
  // Guard mode tightens the engine's verdict first (a red alert call is put to the person), and the
  // attention logic below sees the verdict as finally given.
  on('tool.check', async ($, e, next) => {
    const engine = await next(e)
    const danger = ctx.guard.isOn ? threatOf(e.tool, e.input, ctx.guard.rules) : null
    const guarded = guardVerdict(engine, danger, ctx.guard.isOn, e.approver !== undefined)
    // The saver's holds: a run of failures, a budget spent. A query (no call id) is held by neither.
    const hold = e.tool_use_id === undefined ? null : await heldBySaver($, ctx, e.tool)
    const verdict = holdVerdict(guarded, hold, e.approver !== undefined)
    // The verdict is the guard's own object unless the hold changed it (a deny is passed through).
    const isHeld = hold !== null && verdict !== guarded
    if (isHeld && e.tool_use_id !== undefined && ctx.saver.arm(e.tool_use_id, hold)) await update($, stats, s => ({ ...s, saved: paused(s.saved, hold) }))
    if (e.tool_use_id === undefined || e.approver === undefined || verdict.decision !== 'ask') return verdict
    asks.begin(e.tool_use_id, Date.now())
    // The call is locked on: its contact on the radar, the card in the pane, the stress up while it waits.
    const kind = toolKind(e.tool)
    const detail = describeCall(e.input)
    ctx.hud.lockOn(e.tool_use_id, kind, tagOf(detail), scene.now(), ctx.agents.numberOf(e.agentId))
    ctx.stress.hold(e.tool_use_id)
    await update($, lock, () => ({ tool: TOOLS[kind].tag, detail, reason: verdict.reason ?? 'It waits for your approval.', at: Date.now() }))
    const note = askNote(e.tool, e.input)
    const isNew = scene.wait !== 'ask'
    scene.waitFor('ask', note)
    $.ui.status(hud.statusText(statusNote(note)))
    // A guard-forced ask says so in the toast the person sees, in place of the plain one; so does a saver hold.
    const isGuardHold = danger !== null && engine.decision === 'allow'
    if (isGuardHold) await tell($, ctx, 'urgent', guardToast(danger.name), TOAST_MS)
    else if (isHeld) await tell($, ctx, 'urgent', hold.toast, TOAST_MS)
    else if (isNew) await tell($, ctx, 'urgent', askToast(note), TOAST_MS)
    if (isNew || isGuardHold || isHeld) sound($, ctx, ctx.look.effects.layeredSound && (isGuardHold || isHeld) ? 'lock' : 'ping')
    return verdict
  }).catch(async (_$, e, next) => {
    // A failed hook is skipped, which would let a red alert call through unguarded: the verdict
    // beneath is tightened again here, so the guard fails closed (next(e) runs no tool).
    const verdict = await next(e)
    if (!ctx.guard.isOn) return verdict
    try {
      return guardVerdict(verdict, threatOf(e.tool, e.input, ctx.guard.rules), true, e.approver !== undefined)
    } catch {
      return verdict
    }
  })

  // The engine says when a prompt is up and when it is answered: the wait is confirmed (and a
  // notification sent) when the session waits on the person, and over when it is busy again, or
  // idle after a stop. Busy means the call went ahead, was denied, or the person sent a prompt.
  on('session.state', async ($, e, next) => {
    if (e.status === 'waiting') {
      if (scene.wait !== 'ask') {
        const note = waitNote(e.waitingFor)
        scene.waitFor('ask', note)
        $.ui.status(hud.statusText(statusNote(note)))
        await tell($, ctx, 'urgent', askToast(note), TOAST_MS)
        sound($, ctx, 'ping')
      }
      const sent = await $.ui.notify(askText(scene.waitingOn), awayOptions(ASK_KEY)).catch(() => undefined)
      if (sent?.isSent) scene.sent(ASK_KEY)
    } else if (e.status === 'busy' || scene.wait === 'ask') {
      asks.end(Date.now())
      // The prompt is answered: nothing is held any more.
      ctx.hud.release()
      ctx.stress.release()
      await update($, lock, () => null)
      // The person is back and acting, or the prompt is gone: take the notifications back.
      const wasAsking = scene.wait === 'ask'
      scene.resume(e.status === 'busy' ? (surfaces.isToolRunning ? 'tool' : 'thinking') : 'idle')
      if (wasAsking) $.ui.status(hud.statusText(e.status === 'busy' ? 'ENGAGED' : undefined))
      for (const key of scene.takeNotices()) await $.ui.cancelNotify(key).catch(() => undefined)
    }
    return next(e)
  }).catch((_$, e, next) => next(e))
}

// What the saver would put to the person before this call: a tool that keeps failing, or any call
// once a budget it watches is spent. The spend is read fresh, as the budget warnings read it.
async function heldBySaver($: EngineInterface, ctx: Context, tool: string): Promise<Hold | null> {
  try {
    const loop = ctx.saver.loop(tool, ctx.streaks.run(tool))
    if (loop !== null) return loop
    if (!ctx.saver.isBudgetHold || (ctx.budget.limit === null && ctx.week.limit === null)) return null
    const spent = toReserves(await $.session.usage()).costUsd
    return ctx.saver.budget(spent, ctx.budget.limit, { spent: spent === null ? null : ctx.week.pastUsd + spent, limit: ctx.week.limit })
  } catch {
    // The saver puts nothing to the person that it cannot read.
    return null
  }
}
