// Stalls: a call that has run far past what calls like it usually take. Each kind of call is timed
// as it finishes; one still running past its line is named once in a toast.

import { cleanCommand } from './calls'
import { duration } from '../text/format'

/** A call is never stalled before this long. */
export const STALL_FLOOR_MS = 60_000
/** With no history to go by, a call stalls at this long. */
export const STALL_UNKNOWN_MS = 5 * 60_000
/** A call stalls at this many times the usual. */
export const STALL_FACTOR = 5
/** The usual is known after this many runs. */
export const STALL_SAMPLES_MIN = 3
/** How many runs per kind of call are kept for the usual. */
export const STALL_SAMPLES = 20

// What calls are alike: a shell command by its first two words (`npm test`), any other by its tool.
export function stallKey(tool: string, input: unknown): string {
  if (tool !== 'Bash') return tool.startsWith('mcp__') ? (tool.split('__')[2] ?? tool) : tool
  const v = input !== null && typeof input === 'object' ? (input as Record<string, unknown>).command : undefined
  const words = cleanCommand(typeof v === 'string' ? v : '').split(' ').filter(w => w !== '')
  return words.slice(0, words[1]?.startsWith('-') ? 1 : 2).join(' ') || 'Bash'
}

// The usual run of a kind of call: the median of its runs, or null with too few to go by.
export function usualOf(samples: readonly number[]): number | null {
  if (samples.length < STALL_SAMPLES_MIN) return null
  const sorted = [...samples].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2
}

// How long a call may run before it counts as stalled.
export function stallLine(usual: number | null): number {
  return usual === null ? STALL_UNKNOWN_MS : Math.max(STALL_FLOOR_MS, usual * STALL_FACTOR)
}

// "⏳ STALL ▸ npm test has run 4m 0s, usually 20s".
export function stallToast(key: string, ranMs: number, usual: number | null): string {
  return `⏳ STALL ▸ ${key} has run ${duration(ranMs)}${usual === null ? '' : `, usually ${duration(usual)}`}`
}
