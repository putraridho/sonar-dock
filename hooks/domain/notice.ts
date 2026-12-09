// Notices, in three tiers. An urgent one is toasted whatever the setting (Claude needs you, a red
// alert, a call held for you, a budget reached). A notice is toasted unless the HUD is calm. A quiet
// one is only written in the pane's notices (a sweep complete, a stopped repeat, a big output),
// toasted only at combat. Every one is kept, so none is lost to a toast that went by.

import type { Effects } from './intensity'

export type Tier = 'urgent' | 'notice' | 'quiet'

/** One kept notice. */
export type Notice = { at: number; tier: Tier; text: string }

/** How many notices are kept. */
export const NOTICE_LIMIT = 30
/** How many the pane lists. */
export const NOTICE_SHOWN = 3

// Whether a notice of `tier` is toasted under `effects`.
export function isToasted(tier: Tier, effects: Pick<Effects, 'toasts'>): boolean {
  if (tier === 'urgent') return true
  if (tier === 'notice') return effects.toasts !== 'urgent'
  return effects.toasts === 'all'
}

// The notices with one more, the oldest dropped past the limit.
export function noticed(list: readonly Notice[], notice: Notice): Notice[] {
  return [...list, notice].slice(-NOTICE_LIMIT)
}
