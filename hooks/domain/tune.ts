// Tuning the permissions: the calls the person keeps approving, as allow rules they could add to
// their settings so Claude Code stops asking. Kept in the store across sessions, listed by /sonar tune.

import { cleanCommand } from './calls'
import { threatOf } from './threat'
import { plural } from '../text/format'

/** Per rule: how many times the person approved a call it covers, and when last. */
export type Approvals = Record<string, { n: number; at: number }>

/** The store key the approvals are kept under. */
export const APPROVALS_KEY = 'approvals'
/** A rule approved this often is worth suggesting. */
export const TUNE_MIN = 3
/** How many rules are kept: the longest unseen go first. */
export const APPROVALS_LIMIT = 100
/** How many suggestions /sonar tune lists. */
export const TUNE_SHOWN = 12

// Commands whose second word says what they do (`git status`, `npm test`): the rule keeps it.
const SUBCOMMANDS = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'npx', 'bunx', 'cargo', 'go', 'docker', 'kubectl', 'gh', 'make', 'pip', 'pip3', 'poetry', 'uv', 'deno', 'claude', 'swift', 'dotnet', 'mvn', 'gradle', 'brew', 'terraform', 'helm', 'rails', 'bundle', 'mix'])
// A second word that runs a named script: `npm run build` keeps the script's name as well.
const RUNNERS = new Set(['run', 'exec', 'x'])
// Commands too broad to allow by their first word: each one can run anything, or destroy something.
const TOO_BROAD = new Set(['rm', 'mv', 'cp', 'dd', 'sudo', 'su', 'sh', 'bash', 'zsh', 'fish', 'eval', 'exec', 'env', 'xargs', 'python', 'python3', 'node', 'ruby', 'perl', 'php', 'curl', 'wget', 'ssh', 'scp', 'chmod', 'chown', 'kill', 'killall', 'open', 'osascript', 'source', '.'])
// Shell syntax that chains or redirects: such a command is not one prefix, so no rule is offered.
const COMPOUND = /&&|\|\||[;|<>`]|\$\(/

const WORD = /^[a-z][\w:.-]*$/i

// The allow rule that covers a call, in Claude Code's permission syntax, or null when none should
// be offered: an alert call (by the matrix or the person's own `rules`), an edit (acceptEdits mode
// covers those), a compound or broad command.
export function ruleOf(tool: string, input: unknown, rules: readonly string[] = []): string | null {
  const field = (key: string) => {
    const v = input !== null && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined
    return typeof v === 'string' ? v : undefined
  }
  if (threatOf(tool, input, rules) !== null) return null
  if (tool === 'Edit' || tool === 'Write' || tool === 'NotebookEdit' || tool === 'MultiEdit') return null
  if (tool === 'Bash') return bashRule(field('command') ?? '')
  if (tool === 'WebFetch') {
    const host = /^https?:\/\/([^/:?#]+)/i.exec(field('url') ?? '')?.[1]
    return host ? `WebFetch(domain:${host.toLowerCase()})` : null
  }
  return /^[\w-]+$/.test(tool) ? tool : null
}

// `Bash(npm test:*)`: the command's first word, its subcommand where it has one, and a runner's script.
function bashRule(command: string): string | null {
  const line = cleanCommand(command)
  if (line === '' || COMPOUND.test(line)) return null
  const words = line.split(' ')
  const first = words[0]!
  if (TOO_BROAD.has(first) || first.startsWith('-')) return null
  const prefix = [first]
  const sub = words[1]
  if (SUBCOMMANDS.has(first) && sub !== undefined && WORD.test(sub)) {
    prefix.push(sub)
    const script = words[2]
    if (RUNNERS.has(sub) && script !== undefined && WORD.test(script)) prefix.push(script)
  }
  return `Bash(${prefix.join(' ')}:*)`
}

// What the store held, as approvals: entries that are not a count and a time are left out.
export function approvalsOf(stored: unknown): Approvals {
  if (stored === null || typeof stored !== 'object' || Array.isArray(stored)) return {}
  const out: Approvals = {}
  for (const [rule, raw] of Object.entries(stored as Record<string, unknown>)) {
    const r = raw as { n?: unknown; at?: unknown } | null
    if (r && typeof r.n === 'number' && Number.isFinite(r.n) && r.n > 0 && typeof r.at === 'number') out[rule] = { n: r.n, at: r.at }
  }
  return out
}

// The approvals with one more for `rule`; past `limit` the rules seen longest ago drop.
export function approved(list: Approvals, rule: string, at: number, limit = APPROVALS_LIMIT): Approvals {
  const next = { ...list, [rule]: { n: (list[rule]?.n ?? 0) + 1, at } }
  const rules = Object.keys(next)
  if (rules.length <= limit) return next
  const kept = rules.sort((a, b) => next[b]!.at - next[a]!.at).slice(0, limit)
  return Object.fromEntries(kept.map(r => [r, next[r]!]))
}

// The rules approved at least `min` times, most approved first (ties: the latest first).
export function suggestions(list: Approvals, min = TUNE_MIN): { rule: string; n: number }[] {
  return Object.entries(list)
    .filter(([, a]) => a.n >= min)
    .sort((a, b) => b[1].n - a[1].n || b[1].at - a[1].at)
    .map(([rule, a]) => ({ rule, n: a.n }))
}

// What /sonar tune answers: the suggestions, each with its count, then a settings snippet to paste.
export function tuneLines(list: Approvals, shown = TUNE_SHOWN): string[] {
  const all = suggestions(list)
  if (all.length === 0) {
    const seen = Object.keys(list).length
    return ['TUNE ▸ nothing to suggest yet', seen === 0 ? 'Calls you approve are counted here; one approved three times or more is suggested as an allow rule.' : `${plural(seen, 'rule')} counted, none approved ${TUNE_MIN} times yet.`]
  }
  const top = all.slice(0, shown)
  const width = Math.max(...top.map(s => s.rule.length))
  const rows = top.map(s => `  ${s.rule.padEnd(width)}  approved ${s.n}×`)
  const more = all.length > shown ? [`  + ${all.length - shown} more`] : []
  const snippet = JSON.stringify({ permissions: { allow: top.map(s => s.rule) } }, null, 2)
  return [
    `TUNE ▸ ${plural(all.length, 'rule')} you approve often`,
    ...rows,
    ...more,
    'To stop being asked, add them to .claude/settings.json (or settings.local.json to keep them to yourself):',
    '```json',
    snippet,
    '```',
    '/sonar tune clear forgets the counts.',
  ]
}

// The debrief's note, or null when there is nothing to suggest.
export function tuneNote(list: Approvals): string | null {
  const n = suggestions(list).length
  return n === 0 ? null : `tune ▸ ${plural(n, 'rule')} approved often · /sonar tune`
}
