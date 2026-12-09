// What the boot sequence found, one note per line of it, read from the HUD's real state: the
// platform, the palette and intensity, the signatures of the threat matrix, the usage reading, what
// is armed (guard, saver, budget hold, sound, a budget), and the sessions on record.

import { usd } from './budget'
import { plural } from '../text/format'

export type BootFacts = {
  platform: string
  mode: string
  intensity: string
  signatures: number
  rules: number
  usage: string | null
  guard: boolean
  saver: boolean
  hold: boolean
  sound: boolean
  budget: number | null
  sessions: number
}

const onOff = (label: string, isOn: boolean) => `${label} ${isOn ? 'on' : 'off'}`

// The notes, in the order of the boot lines (see runtime/hud's BOOT_LINES).
export function bootNotes(f: BootFacts): string[] {
  return [
    f.platform,
    `${f.mode} · ${f.intensity}`,
    `${plural(f.signatures, 'signature')}${f.rules > 0 ? ` + ${plural(f.rules, 'rule')} of yours` : ''}`,
    f.usage ?? 'awaiting a reading',
    [onOff('guard', f.guard), onOff('saver', f.saver), onOff('hold', f.hold), onOff('sound', f.sound), f.budget === null ? 'no budget' : `budget ${usd(f.budget)}`].join(' · '),
    f.sessions === 0 ? 'none yet' : `${plural(f.sessions, 'session')} kept`,
  ]
}
