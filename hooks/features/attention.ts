// When Claude is blocked on the person: a permission prompt, a question, a dialog. The scene
// shows "Needs you" with what it waits on, a toast says so once, and a notification, held
// until the person has had time to leave, reaches them if they are away. The finished-turn signal
// is raised in telemetry's turn.complete hook, the one hook that event has.

import type { EngineInterface, On } from 'claude-code'

import { ASK_KEY, askNote, askText, askToast, awayOptions, statusNote, waitNote } from '../domain/attention'
import type { SoundKind } from '../domain/sound'
import { guardToast, guardVerdict } from '../domain/guard'
import { threatOf } from '../domain/threat'
import type { Context } from '../runtime/context'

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
    const verdict = guardVerdict(engine, danger, ctx.guard.isOn, e.approver !== undefined)
    if (e.tool_use_id === undefined || e.approver === undefined || verdict.decision !== 'ask') return verdict
    asks.begin(e.tool_use_id, Date.now())
    const note = askNote(e.tool, e.input)
    const isNew = scene.wait !== 'ask'
    scene.waitFor('ask', note)
    $.ui.status(hud.statusText(statusNote(note)))
    // A guard-forced ask says so in the toast the person sees, in place of the plain one.
    const isGuardHold = danger !== null && engine.decision === 'allow'
    if (isGuardHold) $.ui.toast(guardToast(danger.name), { timeoutMs: TOAST_MS })
    else if (isNew) $.ui.toast(askToast(note), { timeoutMs: TOAST_MS })
    if (isNew || isGuardHold) sound($, ctx, 'ping')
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
        $.ui.toast(askToast(note), { timeoutMs: TOAST_MS })
        sound($, ctx, 'ping')
      }
      const sent = await $.ui.notify(askText(scene.waitingOn), awayOptions(ASK_KEY)).catch(() => undefined)
      if (sent?.isSent) scene.sent(ASK_KEY)
    } else if (e.status === 'busy' || scene.wait === 'ask') {
      asks.end(Date.now())
      // The person is back and acting, or the prompt is gone: take the notifications back.
      const wasAsking = scene.wait === 'ask'
      scene.resume(e.status === 'busy' ? (surfaces.isToolRunning ? 'tool' : 'thinking') : 'idle')
      if (wasAsking) $.ui.status(hud.statusText(e.status === 'busy' ? 'ENGAGED' : undefined))
      for (const key of scene.takeNotices()) await $.ui.cancelNotify(key).catch(() => undefined)
    }
    return next(e)
  }).catch((_$, e, next) => next(e))
}

// Plays the sound for `kind` if the setting and the throttle allow. It is not awaited (a clip
// resolves at its length) and a failure is ignored: a sound must never break a hook.
function sound($: EngineInterface, ctx: Context, kind: SoundKind): void {
  try {
    const asset = ctx.sound.pick(kind, Date.now())
    if (asset === null) return
    // Where the engine has no player (Linux, Windows), the system's own plays the clip.
    const command = ctx.sound.command(asset)
    if (command !== null) $.process.run(command, { timeoutMs: 10_000 }).catch(() => undefined)
    else $.audio.play({ asset }).catch(() => undefined)
  } catch {
    // No sound is not a failure.
  }
}
