// Where the money went: the session's cost split by what each model step did (the kinds of tool it
// called, or a reply), by the model that answered, and by the loop it ran in (main or a subagent).
// The engine reports one running total, so each step is charged what the total rose by while it
// ran: an estimate, close for one loop at a time and rougher while subagents overlap.

import type { Stats } from '../../types'
import { toolKind, TOOLS, asToolKind } from './tools'

export type Spend = NonNullable<Stats['spend']>

/** A step that called no tool: its cost is the reply it wrote. */
export const REPLY = 'reply'
/** A step's cost under this is not counted (the total moving by rounding). */
export const SPEND_FLOOR_USD = 1e-6

export const EMPTY_SPEND: Spend = { kinds: {}, models: {}, loops: {} }

// "claude-sonnet-5-5-20261001" → "sonnet 5.5"; an id it cannot read is kept as it is.
export function modelName(id: string): string {
  const m = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/.exec(id)
  if (!m) return id
  return m[3] === undefined ? `${m[1]} ${m[2]}` : `${m[1]} ${m[2]}.${m[3]}`
}

// The spend with one step's cost added: its tool kinds share it by how many calls each made.
export function spent(s: Spend | undefined, usd: number, model: string | null, loop: string, tools: readonly string[]): Spend {
  const base = s ?? EMPTY_SPEND
  if (!(usd >= SPEND_FLOOR_USD)) return base
  const kinds = { ...base.kinds }
  const names = tools.length === 0 ? [REPLY] : tools.map(toolKind)
  for (const k of names) kinds[k] = (kinds[k] ?? 0) + usd / names.length
  const models = model === null ? base.models : { ...base.models, [modelName(model)]: (base.models[modelName(model)] ?? 0) + usd }
  return { kinds, models, loops: { ...base.loops, [loop]: (base.loops[loop] ?? 0) + usd } }
}

// A kind as the spend names it: the tool's noun, or "reply".
export function spendName(kind: string): string {
  return kind === REPLY ? REPLY : TOOLS[asToolKind(kind)].noun
}

/** One row of the breakdown: which group, its name, its kind for the color, and what it cost. */
export type SpendRow = { group: 'kind' | 'model' | 'loop'; name: string; kind: string; usd: number }

const ranked = (record: Record<string, number>) => Object.entries(record).filter(([, usd]) => usd >= SPEND_FLOOR_USD).sort((a, b) => b[1] - a[1])

// The rows the pane lists, at most `rows`: the kinds first (they say most), then the models and
// the loops, each only where there are two or more to tell apart.
export function spendRows(s: Spend | undefined, rows: number): SpendRow[] {
  if (!s) return []
  const models = ranked(s.models)
  const loops = ranked(s.loops)
  const tail: SpendRow[] = [
    ...(models.length > 1 ? models.slice(0, 2).map(([name, usd]) => ({ group: 'model' as const, name, kind: 'other', usd })) : []),
    ...(loops.length > 1 ? loops.slice(0, 2).map(([name, usd]) => ({ group: 'loop' as const, name, kind: name === 'main' ? 'other' : 'agent', usd })) : []),
  ]
  const kinds = ranked(s.kinds).map(([k, usd]) => ({ group: 'kind' as const, name: spendName(k), kind: k === REPLY ? 'other' : k, usd }))
  return [...kinds.slice(0, Math.max(1, rows - tail.length)), ...tail].slice(0, rows)
}

/** The kinds the debrief names. */
const KINDS_NAMED = 3

const usd = (n: number) => `$${n.toFixed(2)}`

// `spend ▸ shell $1.20 · reply $0.80 · read $0.40 · sonnet 5.5 $2.10 · haiku 5.5 $0.30`, or null
// when nothing was counted.
export function spendLine(s: Spend | undefined): string | null {
  if (!s) return null
  const kinds = ranked(s.kinds).slice(0, KINDS_NAMED).map(([k, n]) => `${spendName(k)} ${usd(n)}`)
  if (kinds.length === 0) return null
  const models = ranked(s.models)
  const named = models.length > 1 ? models.slice(0, 2).map(([m, n]) => `${m} ${usd(n)}`) : []
  return `spend ▸ ${[...kinds, ...named].join(' · ')}`
}
