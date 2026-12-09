// When Claude is blocked on the person: a permission prompt, a question, a dialog. The scene
// shows "Needs you" with what it waits on, a toast says so once, and a notification, held
// until the person has had time to leave, reaches them if they are away. The finished-turn signal
// is raised in telemetry's turn.complete hook, the one hook that event has.

import type { On } from 'claude-code'

import { ASK_KEY, askNote, askText, askToast, awayOptions, statusNote, waitNote } from '../domain/attention'
import type { Context } from '../runtime/context'

const TOAST_MS = 6000

export function installAttention(on: On, ctx: Context): void {
  const { scene, hud, surfaces, asks } = ctx

  // A verdict of ask puts the call to the person: the wait begins now, ahead of the prompt itself,
  // and session.state confirms it below. A query ($.tool.check, no call id) asks nobody.
  on('tool.check', async ($, e, next) => {
    const verdict = await next(e)
    if (e.tool_use_id === undefined || e.approver === undefined || verdict.decision !== 'ask') return verdict
    asks.begin(e.tool_use_id, Date.now())
    const note = askNote(e.tool, e.input)
    const isNew = scene.wait !== 'ask'
    scene.waitFor('ask', note)
    $.ui.status(hud.statusText(statusNote(note)))
    if (isNew) $.ui.toast(askToast(note), { timeoutMs: TOAST_MS })
    return verdict
  }).catch((_$, e, next) => next(e))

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
