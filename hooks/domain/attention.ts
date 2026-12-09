// When Claude is blocked on the person, and how that reads: the words for a permission wait and for
// a finished turn, and when the person is told away from the screen.

import { duration } from '../text/format'
import { describeCall, tagOf } from './calls'
import { TOOLS, toolKind } from './tools'

/** A turn this long or longer, when it ends, is worth a desktop notification. */
export const LONG_TURN_MS = 60_000
/** How long a notification is held before it is raised, so that it only reaches someone who left. */
export const AWAY_MS = 20_000
/** How long the finished-turn signal stays on the core. */
export const DONE_SIGNAL_MS = 10_000
/** The notifications' keys: one of each at a time, so a new one replaces the last and a cancel finds it. */
export const ASK_KEY = 'needs-you:ask'
export const DONE_KEY = 'needs-you:done'

/** What Claude waits for: the person's answer to a prompt, or their next move after a turn. */
export type Wait = 'ask' | 'done'

export const TURN_DONE_NOTE = 'turn done'
const NOTE_WIDTH = 24

// The core's note for a permission wait: the tool and what it was asked to do.
export function askNote(tool: string, input: unknown): string {
  const word = `${TOOLS[toolKind(tool)].tag} ${tagOf(describeCall(input))}`.trim()
  return word.length > NOTE_WIDTH ? `${word.slice(0, NOTE_WIDTH - 1)}…` : word
}

// The note for a wait that is not a tool's: what the session says it waits on.
export function waitNote(waitingFor: string | undefined): string {
  switch (waitingFor) {
    case 'input needed':
      return 'question for you'
    case 'dialog open':
      return 'dialog open'
    case 'goal proposal':
      return 'goal proposal'
    case 'sandbox request':
      return 'sandbox request'
    case 'worker request':
      return 'worker request'
    default:
      return 'permission'
  }
}

export const askToast = (note: string): string => `◆ NEEDS YOU ▸ ${note}`

export const askText = (note: string): string => `Claude needs your answer: ${note}`

export const statusNote = (note: string): string => `NEEDS YOU ▸ ${note}`

// What a finished turn signals, or null when it should not: a turn the person stopped, or a subagent's.
// Only a long turn also earns a notification.
export function turnSignal(turn: { durationMs: number; isAborted: boolean; agentId?: string | undefined }): { note: string; notify?: string } | null {
  if (turn.isAborted || turn.agentId !== undefined) return null
  return turn.durationMs >= LONG_TURN_MS ? { note: TURN_DONE_NOTE, notify: `Claude finished after ${duration(turn.durationMs)}` } : { note: TURN_DONE_NOTE }
}

// A notification that is held, then thrown away if the person is back before it fires.
export function awayOptions(key: string): { title: string; key: string; delayMs: number; untilBack: true } {
  return { title: 'Sonar Dock', key, delayMs: AWAY_MS, untilBack: true }
}
