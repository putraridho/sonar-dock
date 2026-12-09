// Accessibility settings: reduced motion, stronger contrast, and colors safe for color blindness.
// Each is kept across sessions; contrast and colors change the palette (see theme/palette).

import type { Access } from '../theme/palette'

export const MOTION_KEY = 'access-motion'
export const CONTRAST_KEY = 'access-contrast'
export const COLORS_KEY = 'access-colors'

/** The three settings, as the person has them. */
export type AccessSettings = Access & { isReduced: boolean }

export const NO_ACCESS: AccessSettings = { contrast: false, safe: false, isReduced: false }

export type AccessCommand =
  | { kind: 'show' }
  | { kind: 'motion'; isReduced: boolean }
  | { kind: 'contrast'; isHigh: boolean }
  | { kind: 'colors'; isSafe: boolean }
  | { kind: 'invalid' }

// "motion reduced", "contrast high", "colors safe", and the way back to normal for each.
export function parseAccess(text: string): AccessCommand {
  const [what, value, extra] = text.trim().toLowerCase().split(/\s+/)
  if (what === undefined || what === '') return { kind: 'show' }
  if (extra !== undefined) return { kind: 'invalid' }
  if (what === 'motion' && (value === 'reduced' || value === 'full')) return { kind: 'motion', isReduced: value === 'reduced' }
  if (what === 'contrast' && (value === 'high' || value === 'normal')) return { kind: 'contrast', isHigh: value === 'high' }
  if (what === 'colors' && (value === 'safe' || value === 'normal')) return { kind: 'colors', isSafe: value === 'safe' }
  return { kind: 'invalid' }
}

export const ACCESS_INVALID = 'Sonar Dock access: say /sonar access motion reduced|full, contrast high|normal, or colors safe|normal.'

// What the store held, as a setting: only a true turns it on.
export function accessOf(stored: unknown): boolean {
  return stored === true
}

export function accessReport(a: AccessSettings): string {
  const parts = [
    `motion ${a.isReduced ? 'reduced (no decoding text, flashes or shake; a slow sweep)' : 'full'}`,
    `contrast ${a.contrast ? 'high' : 'normal'}`,
    `colors ${a.safe ? 'safe for color blindness (blue to magenta, no red against green)' : 'normal'}`,
  ]
  return `Sonar Dock access: ${parts.join(' · ')}.`
}
