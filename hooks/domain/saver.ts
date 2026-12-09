// The saver: what keeps Claude from spending where nothing is gained. A call that repeats one
// already answered (the same file read again, the same search or read-only command, with nothing
// changed since) is stopped with a word to Claude; a run of failures, and a budget already spent,
// are put to the person; and what the stops kept out of the context is counted. Pure: the engine
// is reached from features/.

import type { Mark, Stats } from '../../types'
import { usd } from './budget'
import { clip } from './costly'
import type { Verdict } from './guard'
import { FAILURE_STREAK } from './threat'
import { plural } from '../text/format'

export const SAVER_KEY = 'saver'
export const BUDGET_HOLD_KEY = 'budget-hold'
export const SAVER_PREFIX = 'Sonar Dock saver'

/** What /sonar saver and /sonar budget hold were given. */
export type ToggleCommand = 'on' | 'off' | 'show' | 'invalid'

// "on", "off", nothing: the setting the person asked for.
export function parseToggle(text: string): ToggleCommand {
  const t = text.trim().toLowerCase()
  return t === '' ? 'show' : t === 'on' || t === 'off' ? t : 'invalid'
}

// What the store held, as the setting: only a true turns it on.
export function flagOf(stored: unknown): boolean {
  return stored === true
}

// ---------------------------------------------------------------------------------------------
// Repeats: the calls that ask again what has been answered.

/** A repeat is stopped only this many calls after the one it repeats: older answers may have left the context. */
export const REPEAT_WINDOW_CALLS = 30
/** The memory of answered calls is kept to this many. */
export const SEEN_LIMIT = 200

/** The keys a tool call carries beside the tool's own arguments. */
const RESERVED = new Set(['tool', 'tool_use_id', 'agentId', 'requestMeta', 'consent'])

/** A call that can repeat: what asks the same thing (the key), what kind it is, and how it reads. */
export type Repeat = { key: string; kind: 'read' | 'search' | 'shell'; label: string; path: string | null }

// Read-only commands: what they print depends only on the files, so the same command with the files
// unchanged prints the same. Anything else (a build, a test run, an install, a redirect) is not here.
const READ_COMMANDS = new Set(['ls', 'cat', 'head', 'tail', 'wc', 'pwd', 'grep', 'rg', 'find', 'tree', 'stat', 'file', 'du', 'df', 'which', 'sort', 'uniq', 'cut', 'tr', 'basename', 'dirname'])
const GIT_READS = new Set(['status', 'log', 'diff', 'show', 'ls-files', 'rev-parse', 'blame', 'shortlog', 'describe'])
const FIND_WRITES = new Set(['-exec', '-execdir', '-ok', '-okdir', '-delete', '-fprint', '-fprint0', '-fprintf', '-fls'])

function isReadStage(stage: string): boolean {
  const words = stage.split(/\s+/).filter(w => w !== '')
  const first = words[0]
  if (first === undefined) return false
  if (words.some(w => w.startsWith('--output') || w === '--pre' || w.startsWith('--pre='))) return false
  if (first === 'git') return GIT_READS.has(words[1] ?? '')
  if (!READ_COMMANDS.has(first)) return false
  if (first === 'find') return !words.some(w => FIND_WRITES.has(w))
  if (first === 'tail') return !words.some(w => w === '-f' || w === '-F' || w === '--follow')
  if (first === 'sort') return !words.some(w => w === '-o')
  return true
}

// Whether a shell command only reads: one simple command or a pipe of them, with no redirect, no
// chain, no substitution and no background. A command it cannot tell is not read-only.
export function isReadOnlyCommand(command: string): boolean {
  const text = command.trim()
  if (text === '' || /[;&<>`\n]|\$\(|\|\|/.test(text)) return false
  return text.split('|').every(stage => isReadStage(stage.trim()))
}

// The tools whose calls change nothing: any other call may change what a search or a command prints.
const PASSIVE = new Set(['Read', 'Grep', 'Glob', 'WebFetch', 'WebSearch', 'TodoWrite', 'ToolSearch', 'AskUserQuestion'])

// Whether a call may change what is on disk (or anywhere a search could look). Unknown is yes.
export function isStateChanging(tool: string, call: unknown): boolean {
  if (PASSIVE.has(tool)) return false
  if (tool !== 'Bash') return true
  const command = fieldOf(call, 'command')
  return !(typeof command === 'string' && fieldOf(call, 'run_in_background') !== true && isReadOnlyCommand(command))
}

function fieldOf(value: unknown, key: string): unknown {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
}

/** A label is cut to this many characters. */
const LABEL = 60

// The call as a repeat, or null where it cannot be one: a tool whose answer may change by itself, a
// background command, an argument that is not plain. `agentId` keeps each loop's answers apart: a
// subagent's context holds none of the main loop's.
export function repeatOf(tool: string, call: unknown, agentId?: string): Repeat | null {
  const args: [string, unknown][] = []
  if (call === null || typeof call !== 'object') return null
  for (const [k, v] of Object.entries(call as Record<string, unknown>)) {
    if (RESERVED.has(k) || v === undefined) continue
    if (typeof v !== 'string' && typeof v !== 'number' && typeof v !== 'boolean') return null
    args.push([k, v])
  }
  args.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  const key = `${agentId ?? 'main'}|${tool}|${JSON.stringify(args)}`
  if (tool === 'Read') {
    const path = fieldOf(call, 'file_path')
    return typeof path === 'string' && path !== '' ? { key, kind: 'read', label: clip(path, LABEL), path } : null
  }
  if (tool === 'Grep' || tool === 'Glob') {
    const pattern = fieldOf(call, 'pattern')
    return typeof pattern === 'string' ? { key, kind: 'search', label: clip(`${tool.toLowerCase()} ${pattern}`, LABEL), path: null } : null
  }
  if (tool === 'Bash') {
    const command = fieldOf(call, 'command')
    if (typeof command !== 'string' || fieldOf(call, 'run_in_background') === true || !isReadOnlyCommand(command)) return null
    return { key, kind: 'shell', label: clip(command.replace(/\s+/g, ' ').trim(), LABEL), path: null }
  }
  return null
}

// What a file looked like when it was read: kept to tell whether it has changed since. Null where
// the engine would not say (a refused or missing file is unknown, never "unchanged").
export function fileSignature(stat: { kind: string; size: number; mtimeMs: number; isLink?: boolean } | undefined): string | null {
  if (stat === undefined || stat.kind !== 'file' || stat.mtimeMs === 0) return null
  return `${stat.mtimeMs}:${stat.size}`
}

// About how many tokens a text takes in the context: a token is about four characters.
export function tokensOf(text: string | undefined): number {
  return text === undefined ? 0 : Math.ceil(text.length / 4)
}

// "950", "1.2k", "12k": a token count as the HUD writes it.
export function tokensText(n: number): string {
  if (n < 1000) return String(Math.round(n))
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`
  return `${Math.round(n / 1000)}k`
}

const NOUNS = { read: 'read', search: 'search', shell: 'command' } as const

// What Claude reads when a repeat is stopped: why, what to do, and that it may insist.
export function repeatReason(r: Repeat): string {
  const what = r.kind === 'read' ? `read ${r.label}` : r.kind === 'search' ? `ran ${r.label}` : `ran \`${r.label}\``
  const still = r.kind === 'read' ? 'the file has not changed since' : 'nothing has changed since'
  return `${SAVER_PREFIX}: you already ${what} earlier in this turn and ${still}, so what it returned is still in your context above. Use that, or ask for something different. If you really need it again, make the same call once more and it will run.`
}

// The rule drawn in the activity log where a repeat was stopped.
export function stopWords(r: Repeat, tokens: number): string {
  return `stopped a repeat ${NOUNS[r.kind]}: ${r.label}${tokens > 0 ? ` ≈${tokensText(tokens)} tok` : ''}`
}

// The toast for a stopped repeat.
export function stopToast(r: Repeat, tokens: number): string {
  return `♻ SAVED ▸ repeat ${NOUNS[r.kind]} stopped: ${r.label}${tokens > 0 ? ` (≈${tokensText(tokens)} tokens)` : ''}`
}

// ---------------------------------------------------------------------------------------------
// Holds: calls put to the person because going on blindly would waste more.

/** A hold: why it is put to the person, the toast that says so, and what it takes to be let go. */
export type Hold =
  | { kind: 'loop'; key: string; reason: string; toast: string; level: number }
  | { kind: 'budget' | 'week'; key: string; reason: string; toast: string; spent: number; limit: number }

const toolLabel = (tool: string): string => (tool.startsWith('mcp__') ? (tool.split('__')[2] ?? tool) : tool).replace(/_/g, ' ').toUpperCase()

// A run of failures from one tool, at a multiple of the streak line: the next call of that tool is
// put to the person (and, where none can be asked, refused with a word to Claude to change course).
export function loopHold(tool: string, run: number, released: number): Hold | null {
  const level = Math.floor(run / FAILURE_STREAK) * FAILURE_STREAK
  if (level < FAILURE_STREAK || released >= level) return null
  const name = toolLabel(tool)
  return {
    kind: 'loop',
    key: `loop:${tool}`,
    level,
    reason: `${SAVER_PREFIX}: ${name} has failed ${level} times in a row. Try a different approach before calling it again.`,
    toast: `⏸ HOLD ▸ ${name} failed ${level}× in a row, held for your approval`,
  }
}

/** After a budget hold is let go, calls run until the spend rises by this share of the budget. */
export const RELEASE_SHARE = 0.1

// A budget the spend has reached: every call is put to the person until they let it go, and then
// until the spend has risen by a tenth of the budget more.
export function budgetHold(kind: 'budget' | 'week', spent: number | null, limit: number | null, released: number): Hold | null {
  if (spent === null || limit === null || spent < Math.max(limit, released)) return null
  const name = kind === 'week' ? 'weekly budget' : 'budget'
  return {
    kind,
    key: kind,
    spent,
    limit,
    reason: `${SAVER_PREFIX}: the ${name} is reached (${usd(spent)} of ${usd(limit)}).`,
    toast: `⏸ HOLD ▸ ${name} reached (${usd(spent)} of ${usd(limit)}), held for your approval`,
  }
}

// The spend a released budget hold waits for: what was spent when it was let go, and a tenth more.
export function releasedAt(hold: Extract<Hold, { spent: number }>): number {
  return hold.spent + Math.max(0.01, hold.limit * RELEASE_SHARE)
}

// A hold on the verdict: an allow becomes an ask, and where no one can be asked a deny that says
// so. A deny stays a deny, and an ask stays one, taking the hold into its reason.
export function holdVerdict(verdict: Verdict, hold: Hold | null, canAsk: boolean): Verdict {
  if (hold === null || verdict.decision === 'deny') return verdict
  if (!canAsk) return { decision: 'deny', reason: `${hold.reason} Blocked: no one is available to approve it.` }
  if (verdict.decision === 'ask') {
    const was = verdict.reason
    return was === undefined || was.startsWith(SAVER_PREFIX) ? { ...verdict, reason: was ?? hold.reason } : { ...verdict, reason: `${hold.reason} (${was})` }
  }
  return { decision: 'ask', reason: hold.reason }
}

// ---------------------------------------------------------------------------------------------
// The ledger and the hogs: what the stops kept out, and what filled the context.

export type Saved = NonNullable<Stats['saved']>

/** How many stops the ledger lists. */
export const SAVED_RECENT = 8
export const EMPTY_SAVED: Saved = { calls: 0, tokens: 0, pauses: 0, holds: 0, recent: [] }

// The ledger with one more repeat stopped.
export function stopped(saved: Saved | undefined, mark: Mark): Saved {
  const base = saved ?? EMPTY_SAVED
  return { ...base, calls: base.calls + 1, tokens: base.tokens + (mark.tokens ?? 0), recent: [...base.recent, mark].slice(-SAVED_RECENT) }
}

// The ledger with one more call put to the person: a loop pause, or a budget hold.
export function paused(saved: Saved | undefined, hold: Hold): Saved {
  const base = saved ?? EMPTY_SAVED
  return hold.kind === 'loop' ? { ...base, pauses: base.pauses + 1 } : { ...base, holds: base.holds + 1 }
}

/** A call's output smaller than this is not a hog; one this big gets a toast. */
export const HOG_FLOOR_TOKENS = 3000
export const HOG_TOAST_TOKENS = 15_000
export const HOGS_LIMIT = 6

// The hogs with `mark` in its place by size, biggest first; past HOGS_LIMIT the smallest drops.
export function hogged(list: readonly Mark[] | undefined, mark: Mark): Mark[] {
  const rest = list ?? []
  const at = rest.findIndex(m => (m.tokens ?? 0) < (mark.tokens ?? 0))
  const next = at === -1 ? [...rest, mark] : [...rest.slice(0, at), mark, ...rest.slice(at)]
  return next.slice(0, HOGS_LIMIT)
}

export function hogToast(mark: Mark): string {
  return `◔ HOG ▸ ${mark.tool} ${clip(mark.detail, 40)} took ≈${tokensText(mark.tokens ?? 0)} tokens of the context`
}

// The totals' label: `saved ≈14k tok`.
export function savedLabel(saved: Saved): string {
  return saved.tokens > 0 ? `saved ≈${tokensText(saved.tokens)} tok` : `saved ${saved.calls + saved.pauses + saved.holds}`
}

// The totals' label: `hogs ≈31k`.
export function hogsLabel(hogs: readonly Mark[]): string {
  return `hogs ≈${tokensText(hogs[0]?.tokens ?? 0)}`
}

// The debrief's line, or null where nothing was stopped.
export function savedLine(saved: Saved | undefined): string | null {
  if (saved === undefined || saved.calls + saved.pauses + saved.holds === 0) return null
  const parts: string[] = []
  if (saved.calls > 0) parts.push(`${plural(saved.calls, 'repeat call')} stopped${saved.tokens > 0 ? ` (≈${tokensText(saved.tokens)} tokens)` : ''}`)
  if (saved.pauses > 0) parts.push(plural(saved.pauses, 'loop pause'))
  if (saved.holds > 0) parts.push(plural(saved.holds, 'budget hold'))
  return `saved ▸ ${parts.join(' · ')}`
}

/** How many hogs the debrief names. */
const HOGS_NAMED = 2

// The debrief's line, or null where no call was big.
export function hogsLine(hogs: readonly Mark[] | undefined): string | null {
  if (hogs === undefined || hogs.length === 0) return null
  return `context hogs ▸ ${hogs.slice(0, HOGS_NAMED).map(m => `${m.tool} ${clip(m.detail, 30)} ≈${tokensText(m.tokens ?? 0)}`).join(' · ')}`
}

// What /sonar saver answers, after its name: the setting, and what it has done this session.
export function saverReport(isOn: boolean, saved: Saved | undefined): string {
  const head = isOn
    ? 'on. A call that repeats one already answered is stopped, and a run of failures is put to you. /sonar saver off turns it off.'
    : 'off. /sonar saver on stops calls that repeat one already answered, and puts a run of failures to you.'
  const line = savedLine(saved)
  return `Sonar Dock saver: ${head}${line === null ? '' : `\nThis session: ${line.replace(/^saved ▸ /, '')}.`}`
}

// What /sonar budget hold answers, after its name.
export function holdReport(isOn: boolean): string {
  return isOn
    ? 'Sonar Dock budget hold: on. Once a budget is reached, every call is put to you, and again as the spend rises a tenth of the budget more. /sonar budget hold off turns it off.'
    : 'Sonar Dock budget hold: off. /sonar budget hold on puts every call to you once a budget is reached, not only a warning.'
}
