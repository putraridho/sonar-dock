// The sound setting, and which clip to play: nothing while it is off, nothing while a recent sound
// holds the floor.

import { SOUND_ASSETS, holdsFloor, isAllowed, playerCommand } from '../domain/sound'
import type { Platform, SoundKind } from '../domain/sound'

export class SoundBoard {
  /** The setting as last read from the store (default off); the readers that cannot wait on it use this. */
  isOn = false
  /** Where the engine runs, the mod's folder, and whether the machine is the person's: read at the session's start. */
  where: { platform?: Platform; root: string; isRemote: boolean } = { root: '', isRemote: false }
  private last: { kind: SoundKind; at: number } | null = null

  // The clip to play for `kind` now, or null when sound is off or the sound is held back.
  pick(kind: SoundKind, now: number): string | null {
    if (!this.isOn || !isAllowed(kind, this.last, now)) return null
    if (holdsFloor(kind)) this.last = { kind, at: now }
    return SOUND_ASSETS[kind]
  }

  // How to play an asset here: a command to run where the engine has no player, else null for $.audio.play.
  command(asset: string): string[] | null {
    return this.where.root === '' ? null : playerCommand(this.where.platform, `${this.where.root}/${asset}`, this.where.isRemote)
  }
}
