// The history of past sessions: one compact entry each, kept in the store (the last few dozen) and
// listed by /sonar history. The current session's entry is refreshed as it goes, so one that never
// reaches its end is still there.

import type { Stats } from '../../types'
import { churnText } from './churn'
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
  /** The lines its edits added and removed (absent in entries from before 0.12.0, or with none). */
  a?: number
  d?: number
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
    ...(s.churn ? { a: s.churn.a, d: s.churn.d } : {}),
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
      ...(typeof r.a === 'number' || typeof r.d === 'number' ? { a: num(r.a), d: num(r.d) } : {}),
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
  const lines = entryChurn(e)
  if (lines !== '') parts.push(`${lines} lines`)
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

// What /sonar history answers: a headline, the newest sessions first, the week's total, and the
// cost of the sessions shown as a sparkline, where two or more have one.
export function historyLines(list: readonly SessionEntry[], now: number, shown = HISTORY_SHOWN): string[] {
  if (list.length === 0) return ['HISTORY ▸ no sessions yet', 'A session is kept when it ends, and as each of its turns completes.']
  const newest = [...list].sort((a, b) => b.at - a.at)
  const lines = newest.slice(0, shown).map(entryLine)
  if (newest.length > shown) lines.push(`+ ${newest.length - shown} older`)
  const costs = newest.slice(0, shown).reverse().map(e => e.usd)
  const spark = costs.filter(c => c !== null).length >= 2 ? [`Cost ${sparkline(costs)} oldest to newest`] : []
  return [`HISTORY ▸ ${plural(list.length, 'session')}`, ...lines, weekLine(list, now), ...spark]
}

const SPARKS = ['▁', '▂', '▃', '▄', '▅', '▆', '▇', '█'] as const

// Values as a line of bars, lowest to highest from the smallest to the largest; an unknown is "·".
export function sparkline(values: readonly (number | null)[]): string {
  const known = values.filter((v): v is number => v !== null && Number.isFinite(v))
  if (known.length === 0) return values.map(() => '·').join('')
  const [lo, hi] = [Math.min(...known), Math.max(...known)]
  return values.map(v => (v === null || !Number.isFinite(v) ? '·' : SPARKS[hi === lo ? SPARKS.length - 1 : Math.round(((v - lo) / (hi - lo)) * (SPARKS.length - 1))])).join('')
}

/** The figures /sonar compare sets side by side. */
type Figure = { name: string; of: (e: SessionEntry) => number | null; show: (n: number) => string; isMoney?: boolean }

const FIGURES: readonly Figure[] = [
  { name: 'cost', of: e => e.usd, show: dollars, isMoney: true },
  { name: 'length', of: e => e.ms, show: ms => watchLength(ms) },
  { name: 'turns', of: e => e.turns, show: n => fixed(n) },
  { name: 'actions', of: e => e.ops, show: n => fixed(n) },
  { name: 'edits', of: e => e.edits, show: n => fixed(n) },
  { name: 'errors', of: e => e.errors, show: n => fixed(n) },
  { name: 'lines +', of: e => (e.a === undefined ? null : e.a), show: n => fixed(n) },
  { name: 'lines −', of: e => (e.d === undefined ? null : e.d), show: n => fixed(n) },
]

// A count as a figure: whole, or to one place where it is an average.
const fixed = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1))

// "▲ 56%", "▼ 12%", "=" against a baseline; nothing where the baseline is none or zero.
function versus(now: number, base: number | null): string {
  if (base === null || base === 0) return ''
  const pct = Math.round(((now - base) / base) * 100)
  return pct === 0 ? '=' : `${pct > 0 ? '▲' : '▼'} ${Math.abs(pct)}%`
}

// What /sonar compare answers: this session beside the one before it and the week's average (the
// sessions of the last seven days before this one), figure by figure, with how far it is from the average.
export function compareLines(current: SessionEntry, list: readonly SessionEntry[], now: number): string[] {
  const before = list.filter(e => e.id !== current.id && e.at !== current.at && e.at < current.at).sort((a, b) => b.at - a.at)
  if (before.length === 0) return ['COMPARE ▸ no earlier session to compare with', 'A session is kept when it ends, and as each of its turns completes.']
  const last = before[0]!
  const week = before.filter(e => now - e.at < WEEK_MS)
  const average = (of: Figure['of']) => {
    const known = week.map(of).filter((v): v is number => v !== null)
    return known.length === 0 ? null : known.reduce((n, v) => n + v, 0) / known.length
  }
  const rows = FIGURES.map(f => {
    const [mine, theirs, avg] = [f.of(current), f.of(last), average(f.of)]
    return { name: f.name, cells: [mine, theirs, avg].map(v => (v === null ? '—' : f.show(v))), delta: mine === null ? '' : versus(mine, avg) }
  }).filter(r => r.cells.some(c => c !== '—'))
  const heads = ['now', 'last', week.length > 0 ? `week avg (${week.length})` : 'week avg']
  const widths = heads.map((h, i) => Math.max(h.length, ...rows.map(r => r.cells[i]!.length)))
  const NAME_W = 9
  const row = (name: string, cells: readonly string[], tail = '') => `${name.padEnd(NAME_W)}${cells.map((c, i) => c.padEnd(widths[i]! + 2)).join('')}${tail}`.trimEnd()
  return [
    `COMPARE ▸ this session, the last (${whenOf(last.at)}) and the week's average`,
    row('', heads),
    ...rows.map(r => row(r.name, r.cells, r.delta)),
  ]
}

const CSV_HEAD = ['id', 'started', 'minutes', 'turns', 'actions', 'edits', 'files', 'errors', 'peak', 'usd', 'lines_added', 'lines_removed', 'longest_tool', 'longest_seconds']

// A field as CSV writes it: quoted when it holds a comma, a quote or a line break.
const csvField = (v: string | number | null | undefined) => {
  const text = v === null || v === undefined ? '' : String(v)
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

// The history as CSV, oldest first, its start in ISO time.
export function historyCsv(list: readonly SessionEntry[]): string {
  const rows = list.map(e => [e.id, new Date(e.at).toISOString(), Math.round(e.ms / 60_000), e.turns, e.ops, e.edits, e.files, e.errors, threatName(e.peak).toLowerCase(), e.usd === null ? null : e.usd.toFixed(4), e.a, e.d, e.longest?.tool, e.longest ? Math.round(e.longest.ms / 1000) : null])
  return `${[CSV_HEAD, ...rows].map(r => r.map(csvField).join(',')).join('\n')}\n`
}

// The history as JSON, oldest first, each start in ISO time beside its milliseconds.
export function historyJson(list: readonly SessionEntry[]): string {
  return `${JSON.stringify(list.map(e => ({ ...e, started: new Date(e.at).toISOString() })), null, 2)}\n`
}

// "sonar-history-2026-12-09-1405.csv": the export's name, in local time; `copy` 2 and up add "-2".
export function historyFileName(at: number, format: 'csv' | 'json', copy = 1): string {
  const d = new Date(at)
  return `sonar-history-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${copy > 1 ? `-${copy}` : ''}.${format}`
}

// The cost of the sessions in the last seven days, this one left out (it is counted live).
export function weekSpend(list: readonly SessionEntry[], now: number, currentId: string | null, currentAt: number | null): number {
  return list.filter(e => now - e.at < WEEK_MS && e.id !== currentId && e.at !== currentAt).reduce((n, e) => n + (e.usd ?? 0), 0)
}

// "+412 −96": an entry's churn, or empty.
export function entryChurn(e: SessionEntry): string {
  return churnText(e.a ?? 0, e.d ?? 0)
}
