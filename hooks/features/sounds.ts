// Playing a sound, if the setting and the throttle allow. It is not awaited (a clip resolves at its
// length) and a failure is ignored: a sound must never break a hook.

import type { EngineInterface } from 'claude-code'

import type { SoundKind } from '../domain/sound'
import type { Context } from '../runtime/context'

export function sound($: EngineInterface, ctx: Context, kind: SoundKind): void {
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
