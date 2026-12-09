// The sound setting, and which clip to play: nothing while it is off, nothing while a recent sound
// holds the floor.

import { SOUND_ASSETS, isAllowed } from '../domain/sound'
import type { SoundKind } from '../domain/sound'

export class SoundBoard {
  /** The setting as last read from the store (default off); the readers that cannot wait on it use this. */
  isOn = false
  private last: { kind: SoundKind; at: number } | null = null

  // The clip to play for `kind` now, or null when sound is off or the sound is held back.
  pick(kind: SoundKind, now: number): string | null {
    if (!this.isOn || !isAllowed(kind, this.last, now)) return null
    this.last = { kind, at: now }
    return SOUND_ASSETS[kind]
  }
}
