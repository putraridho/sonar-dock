// The history of past sessions: one compact entry each, kept in the store (the last few dozen) and
// listed by /sonar history. The current session's entry is refreshed as it goes, so one that never
// reaches its end is still there.

import type { Stats } from '../../types'
import { watchLength } from './debrief'
import { threatName } from './threat'
import { plural } from '../text/format'

export type SessionEntry = {
  /** The session's id, or its start as text where none is known. */
  id: string
  /** When it began. */
  at: number
  /** How long the watch ran, in ms. */
  ms: number
  turns: number
  ops: number
  edits: number
  /** How many files it touched. */
  files: number
  errors: number
  /** The highest threat level reached. */
  peak: number
  usd: number | null
  /** The longest call. */
  longest?: { tool: string; ms: number }
}

/** The store key the history is kept under. */
export const HISTORY_KEY = 'history'
/** How many sessions are kept: the oldest go first. */
export const HISTORY_LIMIT = 30
/** How many /sonar history lists; the week's total counts every one kept. */
export const HISTORY_SHOWN = 10
const WEEK_MS = 7 * 24 * 3_600_000

// A session's entry from its stats: `startedAt` to `now` is its watch.
export function entryOf(s: Stats, id: string, startedAt: number, now: number, usd: number | null): SessionEntry {
  const longest = s.slow?.[0]
  return {
    id,
    at: startedAt,
    ms: Math.max(0, now - startedAt),
    turns: s.turns,
    ops: s.ops,
    edits: s.edits,
    files: s.files.length,
    errors: s.errors,
    peak: s.peak ?? 0,
    usd,
    ...(longest?.ms ? { longest: { tool: longest.tool, ms: longest.ms } } : {}),
  }
}

// Whether a session did anything worth keeping.
export function isActive(s: Stats): boolean {
  return s.turns > 0 || s.ops > 0
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : 0)

// The history as the store holds it: what is not an entry is left out, oldest first.
export function historyOf(stored: unknown): SessionEntry[] {
  if (!Array.isArray(stored)) return []
  const out: SessionEntry[] = []
  for (const raw of stored) {
    if (raw === null || typeof raw !== 'object') continue
    const r = raw as Record<string, unknown>
    if (typeof r.id !== 'string' || typeof r.at !== 'number' || !Number.isFinite(r.at)) continue
    const l = r.longest as Record<string, unknown> | undefined | null
    out.push({
      id: r.id,
      at: r.at,
      ms: num(r.ms),
      turns: num(r.turns),
      ops: num(r.ops),
      edits: num(r.edits),
      files: num(r.files),
      errors: num(r.errors),
      peak: num(r.peak),
      usd: typeof r.usd === 'number' && Number.isFinite(r.usd) ? r.usd : null,
      ...(l && typeof l.tool === 'string' && typeof l.ms === 'number' ? { longest: { tool: l.tool, ms: l.ms } } : {}),
    })
  }
  return out.sort((a, b) => a.at - b.at)
}

// The list with `entry` in it: it takes the place of the same session (the same id, or the same
// start), else it is added. Oldest first, and past `limit` the oldest drop.
export function upserted(list: readonly SessionEntry[], entry: SessionEntry, limit = HISTORY_LIMIT): SessionEntry[] {
  const rest = list.filter(e => e.id !== entry.id && e.at !== entry.at)
  return [...rest, entry].sort((a, b) => a.at - b.at).slice(-limit)
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const two = (n: number) => String(n).padStart(2, '0')

// "Dec 09 14:05": when a session began, in local time.
export function whenOf(at: number): string {
  const d = new Date(at)
  return `${MONTHS[d.getMonth()]} ${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`
}

const dollars = (usd: number) => `$${usd.toFixed(2)}`

// "Dec 09 14:05 · 1h 12m · 14 turns · 212 actions · $3.40 · peak high": one session in a line.
export function entryLine(e: SessionEntry): string {
  const parts = [whenOf(e.at), watchLength(e.ms), plural(e.turns, 'turn'), plural(e.ops, 'action')]
  if (e.usd !== null) parts.push(dollars(e.usd))
  parts.push(`peak ${threatName(e.peak).toLowerCase()}`)
  return parts.join(' · ')
}

// The last seven days, summed: sessions, time on watch, turns and cost.
export function weekLine(list: readonly SessionEntry[], now: number): string {
  const week = list.filter(e => now - e.at < WEEK_MS)
  if (week.length === 0) return 'This week: no sessions'
  const costed = week.filter(e => e.usd !== null)
  const parts = [plural(week.length, 'session'), watchLength(week.reduce((n, e) => n + e.ms, 0)), plural(week.reduce((n, e) => n + e.turns, 0), 'turn')]
  if (costed.length > 0) parts.push(dollars(costed.reduce((n, e) => n + (e.usd ?? 0), 0)))
  return `This week: ${parts.join(' · ')}`
}

// What /sonar history answers: a headline, the newest sessions first, and the week's total.
export function historyLines(list: readonly SessionEntry[], now: number, shown = HISTORY_SHOWN): string[] {
  if (list.length === 0) return ['HISTORY ▸ no sessions yet', 'A session is kept when it ends, and as each of its turns completes.']
  const newest = [...list].sort((a, b) => b.at - a.at)
  const lines = newest.slice(0, shown).map(entryLine)
  if (newest.length > shown) lines.push(`+ ${newest.length - shown} older`)
  return [`HISTORY ▸ ${plural(list.length, 'session')}`, ...lines, weekLine(list, now)]
}
