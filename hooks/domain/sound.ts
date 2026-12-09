// Sonar sounds: what /sonar sound accepts, which clip belongs to which event, and when a clip is
// held back so that sounds do not pile up.

/** The three sounds: a ping when Claude needs you, a klaxon for a red alert, a chirp for a long turn done. */
export type SoundKind = 'ping' | 'klaxon' | 'chirp'

/** The clips, as paths from the mod's root (what `$.audio.play({ asset })` takes). */
export const SOUND_ASSETS: Readonly<Record<SoundKind, string>> = {
  ping: 'sounds/ping.wav',
  klaxon: 'sounds/klaxon.wav',
  chirp: 'sounds/chirp.wav',
}

/** The store key of the setting. */
export const SOUND_KEY = 'sound'
/** No more than one sound in this long, a klaxon aside. */
export const SOUND_GAP_MS = 1500
/** A turn shorter than this ends in silence: a chirp after every short reply would wear thin. */
export const CHIRP_TURN_MS = 15_000

/** What the person typed after `/sonar sound`. */
export type SoundCommand = { kind: 'show' } | { kind: 'on' } | { kind: 'off' } | { kind: 'invalid' }

export function parseSound(text: string): SoundCommand {
  const t = text.trim().toLowerCase()
  if (t === '') return { kind: 'show' }
  if (t === 'on' || t === 'off') return { kind: t }
  return { kind: 'invalid' }
}

// What the store held: sound is on only when it was set so; the default is off.
export function soundOf(stored: unknown): boolean {
  return stored === true
}

export function soundReport(isOn: boolean): string {
  return isOn ? 'on. A ping when Claude needs you, a klaxon on a red alert, a chirp when a long turn ends. /sonar sound off mutes it.' : 'off. /sonar sound on plays a ping when Claude needs you, a klaxon on a red alert and a chirp when a long turn ends.'
}

export const SOUND_INVALID = 'Sonar Dock sound: say /sonar sound on or /sonar sound off.'

// Whether a sound plays now, given the last one that did: a klaxon is let through over any other
// sound (it is the alert), and every other sound waits out the gap after any sound.
export function isAllowed(kind: SoundKind, last: { kind: SoundKind; at: number } | null, now: number): boolean {
  if (last === null || now < last.at || now - last.at >= SOUND_GAP_MS) return true
  return kind === 'klaxon' && last.kind !== 'klaxon'
}

// The sound a finished turn earns, or null: one that signals at all and ran long enough.
export function turnSound(signals: boolean, durationMs: number): SoundKind | null {
  return signals && durationMs >= CHIRP_TURN_MS ? 'chirp' : null
}

/** Where the engine runs, as `$.session.info()` names it. */
export type Platform = 'macos' | 'windows' | 'wsl' | 'linux' | 'unknown'

// The command that plays a clip where the engine has no player of its own, or null where the
// engine plays it (macOS, or a session whose machine is not the person's). Linux tries PulseAudio's
// paplay, then ALSA's aplay; Windows plays it with the system's SoundPlayer.
export function playerCommand(platform: Platform | undefined, path: string, isRemote = false): string[] | null {
  if (isRemote) return null
  if (platform === 'linux' || platform === 'wsl') return ['sh', '-c', 'paplay "$1" 2>/dev/null || aplay -q "$1"', 'sonar-dock', path]
  if (platform === 'windows') return ['powershell', '-NoProfile', '-NonInteractive', '-Command', `(New-Object Media.SoundPlayer '${path.replace(/'/g, "''")}').PlaySync()`]
  return null
}
