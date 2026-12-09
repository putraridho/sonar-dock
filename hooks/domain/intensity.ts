// How loud the HUD is. Three settings, one dial: calm keeps the screen as it has always been,
// tactical lets it rise with the threat (a flushed pane, a faster sweep, trails, a lock on what is
// held), and combat adds the rest (a vignette, scanlines, shake, an ambient hum, every notice).

export type Intensity = 'calm' | 'tactical' | 'combat'

export const INTENSITY_KEY = 'intensity'
export const DEFAULT_INTENSITY: Intensity = 'tactical'

/** What each setting turns on. */
export type Effects = {
  /** The pane's chrome, the radar and the core flush toward red as the threat rises, and cool after. */
  escalate: boolean
  /** Contacts leave a vector line back to the center, and ripple as they appear. */
  trails: boolean
  /** The radar's rim darkens toward red at the edges. */
  vignette: boolean
  /** Alternate rows of the radar dim, like a screen's lines. */
  scanlines: boolean
  /** A failure flashes on its line, and the radar jumps for a moment. */
  flash: boolean
  /** The radar and the failed line shake while a flash lasts. */
  shake: boolean
  /** Which notices are toasted: only the urgent, those and the notices, or every one. */
  toasts: 'urgent' | 'notice' | 'all'
  /** A soft low pulse plays while Claude works (with sound on). */
  hum: boolean
  /** The rise and lock sounds play (with sound on), beyond the ping, klaxon and chirp. */
  layeredSound: boolean
}

const EFFECTS: Readonly<Record<Intensity, Effects>> = {
  calm: { escalate: false, trails: false, vignette: false, scanlines: false, flash: false, shake: false, toasts: 'urgent', hum: false, layeredSound: false },
  tactical: { escalate: true, trails: true, vignette: false, scanlines: false, flash: true, shake: false, toasts: 'notice', hum: false, layeredSound: true },
  combat: { escalate: true, trails: true, vignette: true, scanlines: true, flash: true, shake: true, toasts: 'all', hum: true, layeredSound: true },
}

export function effectsOf(intensity: Intensity): Effects {
  return EFFECTS[intensity]
}

// What the store held: one of the three, else the default.
export function intensityOf(stored: unknown): Intensity {
  return stored === 'calm' || stored === 'tactical' || stored === 'combat' ? stored : DEFAULT_INTENSITY
}

export type IntensityCommand = { kind: 'show' } | { kind: 'set'; level: Intensity } | { kind: 'invalid' }

export function parseIntensity(text: string): IntensityCommand {
  const t = text.trim().toLowerCase()
  if (t === '') return { kind: 'show' }
  return t === 'calm' || t === 'tactical' || t === 'combat' ? { kind: 'set', level: t } : { kind: 'invalid' }
}

const WORDS: Readonly<Record<Intensity, string>> = {
  calm: 'calm. The screen stays as it is: no flush, no flash, only urgent notices toasted.',
  tactical: 'tactical. The pane, radar and core flush with the threat and cool after; failures flash; a call held for you is locked on; urgent notices and notices are toasted.',
  combat: 'combat. Everything: a vignette and scanlines on the radar, shake on a failure, an ambient hum while Claude works (with sound on), every notice toasted.',
}

export const INTENSITY_INVALID = 'Sonar Dock intensity: say /sonar intensity calm, tactical or combat.'

export function intensityReport(level: Intensity): string {
  return `Sonar Dock intensity: ${WORDS[level]}`
}
