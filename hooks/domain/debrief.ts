// The mission debrief: the session in a few lines, for /sonar debrief and /sonar off.

import type { Stats } from '../../types'
import { spendOf } from './budget'
import { churnText } from './churn'
import { clip } from './costly'
import { warmth } from './heat'
import { hogsLine, savedLine } from './saver'
import { spendLine } from './spend'
import { testsLine } from './tests'
import { threatName } from './threat'
import { TOOLS, asToolKind } from './tools'
import { clock, duration, plural } from '../text/format'

const KINDS_SHOWN = 5

// "47m", "2h 05m": how long the watch has run.
export function watchLength(ms: number): string {
  const m = Math.max(0, Math.floor(ms / 60_000))
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`
}

// When the watch began: the earliest of the session's start as kept and the oldest record. A real
// start comes before every record; one kept late (a reload in a session from before 0.7.2) does not.
export function watchStart(s: Stats, log: readonly { at: number }[], loadedAt: number): number {
  return Math.min(s.startedAt ?? loadedAt, loadedAt, ...log.map(l => l.at), ...[...(s.edited ?? []), ...(s.failed ?? [])].map(m => m.at))
}

/** What the debrief adds from outside the session's stats: the weekly budget, and the tune note. */
export type DebriefExtra = { week?: { spent: number; budget: number } | null; tune?: string | null }

// The headline, then the counts, the calls by kind (most first), where the money went, the tests,
// and what it cost (against the budgets, if any are set).
export function debriefLines(s: Stats, costUsd: number | null, watchMs: number, budgetUsd: number | null = null, extra: DebriefExtra = {}): string[] {
  const head = `DEBRIEF ▸ ${watchLength(watchMs)} on watch`
  if (s.ops === 0 && s.turns === 0) return [head, 'No contacts this session.']
  const counts = [plural(s.turns, 'turn'), plural(s.ops, 'action'), plural(s.edits, 'edit'), `${plural(s.files.length, 'file')} touched`]
  const lines = churnText(s.churn?.a ?? 0, s.churn?.d ?? 0)
  if (lines) counts.push(`${lines} lines`)
  if (s.errors > 0) counts.push(plural(s.errors, 'error'))
  const kinds = Object.entries(s.kinds ?? {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, KINDS_SHOWN)
    .map(([k, n]) => `${TOOLS[asToolKind(k)].noun} ${n}`)
  const longest = s.slow?.[0]
  const priciest = s.costly?.[0]
  const close = [`peak threat ${threatName(s.peak ?? 0).toLowerCase()}`]
  if (costUsd !== null) close.push(spendOf(costUsd, budgetUsd, extra.week ?? null))
  const optional = [spendLine(s.spend), savedLine(s.saved), hogsLine(s.hogs), testsLine(s.tests), extra.tune ?? null].filter((l): l is string => l !== null)
  return [head, counts.join(' · '), ...(kinds.length ? [kinds.join(' · ')] : []), ...(longest?.ms ? [`longest ${duration(longest.ms)} ▸ ${longest.tool} ${longest.detail}`] : []), ...(priciest ? [priciestLine(priciest)] : []), ...optional, close.join(' · ')]
}

/** A prompt is quoted in the debrief to this many characters. */
const QUOTED = 40

// `priciest turn $0.84 ▸ "refactor the parser"`: the turn that cost most, with what was asked.
function priciestLine(t: NonNullable<Stats['costly']>[number]): string {
  return `priciest turn $${t.usd.toFixed(2)}${t.prompt === '' ? '' : ` ▸ "${clip(t.prompt, QUOTED)}"`}`
}

const two = (n: number) => String(n).padStart(2, '0')

// "sonar-debrief-2026-12-09-1405.md": the saved debrief's name, in local time; `copy` 2 and up add
// "-2", so one that is taken is not overwritten.
export function debriefFileName(at: number, copy = 1): string {
  const d = new Date(at)
  return `sonar-debrief-${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}-${two(d.getHours())}${two(d.getMinutes())}${copy > 1 ? `-${copy}` : ''}.md`
}

// Text as a code span: a backtick inside it would end the span early.
const code = (text: string) => `\`${text.replace(/`/g, "'").replace(/\s+/g, ' ')}\``

// The debrief as a markdown file: a dated heading, its lines as a list, then the slowest calls, the
// files edited (hottest first, with their counts) and the errors, each a short section if it has any.
export function debriefMarkdown(s: Stats, lines: readonly string[], at: number): string {
  const d = new Date(at)
  const out = [`# Sonar Dock debrief — ${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`, '', ...lines.map(l => `- ${l}`)]
  const section = (title: string, items: string[]) => {
    if (items.length > 0) out.push('', `## ${title}`, '', ...items.map(i => `- ${i}`))
  }
  section('Slowest calls', (s.slow ?? []).map(m => `${duration(m.ms ?? 0)} ▸ ${m.tool} ${code(m.detail)}`))
  const heat = s.heat ?? {}
  const files = s.files.map(path => ({ path, e: heat[path]?.e ?? 0, r: heat[path]?.r ?? 0, a: heat[path]?.a ?? 0, d: heat[path]?.d ?? 0 })).sort((a, b) => warmth(b) - warmth(a))
  section('Files edited', files.map(f => `${code(f.path)}${f.e + f.r === 0 ? '' : ` — ${plural(f.e, 'edit')}, ${plural(f.r, 'read')}${churnText(f.a, f.d) ? `, ${churnText(f.a, f.d)} lines` : ''}`}`))
  section('Errors', (s.failed ?? []).map(m => `${clock(m.at).slice(0, 5)} ${m.tool} ${code(m.detail)}${m.reason ? ` — ${m.reason}` : ''}`))
  return `${out.join('\n')}\n`
}
