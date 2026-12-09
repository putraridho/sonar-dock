// Guard mode: when it is on, a call that matches a red alert signature is held for the person.
// Pure: the engine's verdict in, the verdict to give out.

import { DANGER_STEP } from './threat'
import type { Threat } from './threat'

/** The part of a tool.check verdict the guard reads and writes. */
export type Verdict = { decision: 'allow' | 'ask' | 'deny'; reason?: string | undefined }

/** What /sonar guard was given. */
export type GuardCommand = 'on' | 'off' | 'show' | 'invalid'

export const GUARD_PREFIX = 'Sonar Dock guard'

// "on", "off", nothing: the setting the person asked for.
export function parseGuard(text: string): GuardCommand {
  const t = text.trim().toLowerCase()
  return t === '' ? 'show' : t === 'on' || t === 'off' ? t : 'invalid'
}

// What the store held, as the setting: only a true turns it on.
export function guardOf(stored: unknown): boolean {
  return stored === true
}

export const guardReason = (name: string): string => `${GUARD_PREFIX}: ${name}`

export const guardToast = (name: string): string => `⛨ GUARD ▸ ${name} held for your approval`

export function guardReport(isOn: boolean): string {
  return isOn
    ? 'Sonar Dock guard: on. Red alert calls are held for your approval. /sonar guard off turns it off.'
    : 'Sonar Dock guard: off. /sonar guard on holds red alert calls for your approval.'
}

// The verdict to give for a call, given the engine's.
//
// Guard only tightens, and only for a red alert signature (DANGER_STEP and up):
// - a deny stays a deny;
// - an ask stays an ask, worded with the signature. Rewording it makes it a hook's ask, which no
//   mode answers for the person: no classifier's allow settles it, bypass and auto included;
// - an allow becomes an ask, which the engine puts to a person, whatever the mode;
// - where nobody can be asked (no approver) it is a deny, with the reason said. The types say a
//   hook's ask where nobody can be asked is a deny anyway; saying so here keeps the model's error
//   clear and does not lean on that, and never lets a red alert call through unseen.
export function guardVerdict(verdict: Verdict, danger: Threat | null, isGuarded: boolean, canAsk: boolean): Verdict {
  if (!isGuarded || danger === null || danger.step < DANGER_STEP || verdict.decision === 'deny') return verdict
  const reason = guardReason(danger.name)
  if (!canAsk) return { decision: 'deny', reason: `${reason}. Blocked: no one is available to approve it.` }
  if (verdict.decision === 'ask') {
    const was = verdict.reason
    return was === undefined || was.startsWith(GUARD_PREFIX) ? { ...verdict, reason: was ?? reason } : { ...verdict, reason: `${reason} (${was})` }
  }
  return { decision: 'ask', reason }
}
