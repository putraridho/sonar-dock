// Stress: how worked-up the HUD is, 0 (calm) to 1 (red alert). It follows the threat level and what
// is held for the person, rises fast and falls slowly, so an alert fades over seconds instead of
// cutting off. A flash is the sharp, short kind of stress that a failure leaves.

import { clamp01 } from '../lib/math'

/** The stress each threat level asks for, NOMINAL to CRITICAL. */
const BY_LEVEL: readonly number[] = [0, 0.12, 0.38, 0.72, 1, 1]
/** A call held for the person is at least this stressful. */
export const HELD_STRESS = 0.65
/** How long stress takes to rise a whole 0 → 1, and to fall it. */
export const RISE_MS = 700
export const FALL_MS = 5000
/** How long a failure's flash lasts. */
export const FLASH_MS = 700

// The stress the situation asks for: the threat's, or the held call's if that is more.
export function stressTarget(level: number, isHeld: boolean): number {
  const base = BY_LEVEL[Math.max(0, Math.min(BY_LEVEL.length - 1, Math.round(level)))] ?? 0
  return isHeld ? Math.max(base, HELD_STRESS) : base
}

// Stress after `ms` has gone by, moving toward `target`: up at the rise rate, down at the fall rate.
export function stressStep(value: number, target: number, ms: number): number {
  if (target >= value) return clamp01(Math.min(target, value + ms / RISE_MS))
  return clamp01(Math.max(target, value - ms / FALL_MS))
}

// A flash begun at `at`, as it stands at `now`: 1 as it begins, 0 once it is over.
export function flashAt(at: number | null, now: number): number {
  if (at === null || now < at) return 0
  return clamp01(1 - (now - at) / FLASH_MS)
}

/** The words for how stressed the HUD is. */
export type Alertness = 'calm' | 'elevated' | 'alert'

export function alertnessOf(stress: number): Alertness {
  return stress >= 0.6 ? 'alert' : stress >= 0.25 ? 'elevated' : 'calm'
}

// A stress rounded to a hundredth of a step: what a redraw is keyed on, so the pane draws again
// only when it would look different.
export function quantized(stress: number, flash: number): number {
  return Math.round(stress * 20) * 100 + Math.round(flash * 10)
}
