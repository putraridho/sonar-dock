// Telling the person something, in a tier: an urgent notice is always toasted, a notice unless the
// HUD is calm, a quiet one only at combat. Whatever the tier, it is kept in the pane's notices, so
// a toast that went by is not lost.

import type { EngineInterface } from 'claude-code'
import { atom, update } from 'claude-code'

import { isToasted, noticed } from '../domain/notice'
import type { Tier } from '../domain/notice'
import type { Context } from '../runtime/context'
import { INITIAL } from '../runtime/state'

// State this file writes.
const inbox = atom({ plugin: 'sonar-dock', key: 'inbox' } as const, INITIAL.inbox)

export const TOAST_MS = 6000

// The toast goes up at once (before the first await), then the notice is kept.
export async function tell($: EngineInterface, ctx: Context, tier: Tier, text: string, timeoutMs = TOAST_MS): Promise<void> {
  if (isToasted(tier, ctx.look.effects)) $.ui.toast(text, { timeoutMs })
  try {
    await update($, inbox, list => noticed(list, { at: Date.now(), tier, text }))
  } catch {
    // A notice that cannot be kept is no reason to fail the hook that told it.
  }
}
