import type { On, UiOpenResult } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { isMarker, isCall, stoppedLine } from '../hooks/domain/calls'
import { debriefLines } from '../hooks/domain/debrief'
import type { Verdict } from '../hooks/domain/guard'
import {
  BUDGET_HOLD_KEY,
  EMPTY_SAVED,
  HOGS_LIMIT,
  HOG_FLOOR_TOKENS,
  REPEAT_WINDOW_CALLS,
  SAVED_RECENT,
  SAVER_PREFIX,
  budgetHold,
  fileSignature,
  flagOf,
  hogged,
  hogsLabel,
  hogsLine,
  holdReport,
  holdVerdict,
  isReadOnlyCommand,
  isStateChanging,
  loopHold,
  parseToggle,
  paused,
  releasedAt,
  repeatOf,
  repeatReason,
  savedLabel,
  savedLine,
  saverReport,
  stopped,
  tokensOf,
  tokensText,
} from '../hooks/domain/saver'
import type { Hold } from '../hooks/domain/saver'
import { inspected } from '../hooks/features/pane/sections'
import { Saver } from '../hooks/runtime/saver'
import { FailureStreaks } from '../hooks/runtime/streaks'
import { INITIAL } from '../hooks/runtime/state'

const PANE = {
  plugin: 'sonar-dock',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'sonar-dock',
  props: { title: 'Sonar Dock', isFocused: false, bodyColumns: 64, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  viewport: { columns: 140, rows: 80 },
} as const

const sonar = ($: Engine, args: string) => $.command.run({ command: 'sonar', args } as never).then(r => (r as { text: string }).text)

describe('the saver, its settings', () => {
  test('reads on, off and nothing, in any case, and refuses the rest', async () => {
    expect(parseToggle('on')).toBe('on')
    expect(parseToggle(' OFF ')).toBe('off')
    expect(parseToggle('')).toBe('show')
    for (const bad of ['yes', 'true', '1', 'on off']) expect(parseToggle(bad)).toBe('invalid')
  })

  test('keeps only a true from the store', async () => {
    expect(flagOf(true)).toBe(true)
    for (const stored of [undefined, null, false, 0, 1, 'true', 'on']) expect(flagOf(stored)).toBe(false)
  })
})

describe('the saver, which commands only read', () => {
  test('a command that only reads is one, alone or piped', async () => {
    for (const c of ['git status', 'git diff HEAD~1', 'git log --oneline -5', 'ls -la src', 'cat a.ts | head -20', 'grep -rn foo src | wc -l', 'find . -name "*.ts"', 'pwd', 'rg TODO', 'tail -n 20 build.log']) expect(isReadOnlyCommand(c)).toBe(true)
  })

  test('anything that builds, writes, chains, redirects or follows is not', async () => {
    for (const c of ['npm test', 'git push', 'git commit -m x', 'git checkout main', 'rm x', 'ls > out', 'cat a >> b', 'git status && rm x', 'ls; rm x', 'echo $(whoami)', 'cat `x`', 'sleep 5 &', 'find . -delete', 'find . -exec rm {} +', 'tail -f app.log', 'sed -i s/a/b/ f', 'sort -o out in', 'git diff --output=patch', 'rg --pre ./x foo', 'cat a || true', 'FOO=1 ls', '']) expect(isReadOnlyCommand(c)).toBe(false)
  })

  test('a call changes state unless it is a known read', async () => {
    expect(isStateChanging('Read', { file_path: '/a' })).toBe(false)
    expect(isStateChanging('Grep', { pattern: 'x' })).toBe(false)
    expect(isStateChanging('Bash', { command: 'git status' })).toBe(false)
    expect(isStateChanging('Bash', { command: 'git status', run_in_background: true })).toBe(true)
    expect(isStateChanging('Bash', { command: 'npm test' })).toBe(true)
    for (const tool of ['Edit', 'Write', 'NotebookEdit', 'Agent', 'mcp__slack__send_message', 'SomethingNew']) expect(isStateChanging(tool, {})).toBe(true)
  })
})

describe('the saver, which calls can repeat', () => {
  test('the same call is the same key, whatever the order of its arguments and its envelope', async () => {
    const a = repeatOf('Read', { tool: 'Read', tool_use_id: 't1', file_path: '/a.ts', offset: 10, limit: 50 })
    const b = repeatOf('Read', { limit: 50, file_path: '/a.ts', offset: 10, tool_use_id: 't2', agentId: undefined })
    expect(a).not.toBeNull()
    expect(a?.key).toBe(b?.key)
    expect(a).toMatchObject({ kind: 'read', path: '/a.ts', label: '/a.ts' })
  })

  test('a different range, file or loop is a different call', async () => {
    const base = repeatOf('Read', { file_path: '/a.ts' })!
    expect(repeatOf('Read', { file_path: '/a.ts', offset: 5 })!.key).not.toBe(base.key)
    expect(repeatOf('Read', { file_path: '/b.ts' })!.key).not.toBe(base.key)
    // A subagent's context holds none of the main loop's answers.
    expect(repeatOf('Read', { file_path: '/a.ts' }, 'agent-1')!.key).not.toBe(base.key)
    expect(repeatOf('Read', { file_path: '/a.ts' }, 'agent-1')!.key).toBe(repeatOf('Read', { file_path: '/a.ts', tool_use_id: 'x' }, 'agent-1')!.key)
  })

  test('searches and read-only commands can repeat; builds, edits, background and odd arguments cannot', async () => {
    expect(repeatOf('Grep', { pattern: 'TODO', path: 'src' })).toMatchObject({ kind: 'search', path: null })
    expect(repeatOf('Glob', { pattern: '**/*.ts' })).toMatchObject({ kind: 'search' })
    expect(repeatOf('Bash', { command: 'git   status\n' })).toMatchObject({ kind: 'shell', label: 'git status' })
    expect(repeatOf('Bash', { command: 'npm test' })).toBeNull()
    expect(repeatOf('Bash', { command: 'git status', run_in_background: true })).toBeNull()
    expect(repeatOf('Edit', { file_path: '/a.ts', old_string: 'a', new_string: 'b' })).toBeNull()
    expect(repeatOf('WebFetch', { url: 'https://x.dev' })).toBeNull()
    expect(repeatOf('Read', { file_path: '/a', pages: ['1'] })).toBeNull()
    expect(repeatOf('Read', {})).toBeNull()
    expect(repeatOf('Read', null)).toBeNull()
  })

  test('a file is told by its time and size, and unknown where the engine would not say', async () => {
    expect(fileSignature({ kind: 'file', size: 12, mtimeMs: 1000 })).toBe('1000:12')
    expect(fileSignature({ kind: 'dir', size: 0, mtimeMs: 1000 })).toBeNull()
    expect(fileSignature({ kind: 'other', size: 0, mtimeMs: 0, isLink: true })).toBeNull()
    expect(fileSignature(undefined)).toBeNull()
  })

  test('tokens are about four characters, and read as the HUD writes them', async () => {
    expect(tokensOf(undefined)).toBe(0)
    expect(tokensOf('')).toBe(0)
    expect(tokensOf('abcde')).toBe(2)
    expect([950, 1000, 1234, 9999, 12_345, 31_000].map(tokensText)).toEqual(['950', '1k', '1.2k', '10k', '12k', '31k'])
  })

  test('the word to Claude says why, what to do, and that it may insist', async () => {
    const read = repeatReason(repeatOf('Read', { file_path: '/repo/a.ts' })!)
    expect(read).toMatch(new RegExp(`^${SAVER_PREFIX}: you already read /repo/a.ts earlier in this turn and the file has not changed since`))
    expect(read).toMatch(/make the same call once more and it will run/)
    expect(repeatReason(repeatOf('Grep', { pattern: 'TODO' })!)).toMatch(/you already ran grep TODO .* nothing has changed since/)
    expect(repeatReason(repeatOf('Bash', { command: 'git status' })!)).toMatch(/you already ran `git status`/)
  })
})

describe('the saver, what it remembers', () => {
  const read = repeatOf('Read', { file_path: '/a.ts' })!
  const grep = repeatOf('Grep', { pattern: 'x' })!

  test('a read repeats while the file is the same; the first repeat is stopped, the next let through', async () => {
    const saver = new Saver()
    saver.remember(read, saver.begin(false), 'v1', 500)
    expect(saver.check(read, 'v1', saver.begin(false))).toEqual({ tokens: 500 })
    // Asked again at once, it is needed: it runs, and is answered anew.
    expect(saver.check(read, 'v1', saver.begin(false))).toBeNull()
    saver.remember(read, saver.begin(false), 'v1', 500)
    expect(saver.check(read, 'v1', saver.begin(false))).toEqual({ tokens: 500 })
  })

  test('a file that changed, or one the engine would not describe, is never a repeat', async () => {
    const saver = new Saver()
    saver.remember(read, saver.begin(false), 'v1', 10)
    expect(saver.check(read, 'v2', saver.begin(false))).toBeNull()
    saver.remember(read, saver.begin(false), 'v1', 10)
    expect(saver.check(read, null, saver.begin(false))).toBeNull()
    saver.remember(read, saver.begin(false), null, 10)
    expect(saver.check(read, null, saver.begin(false))).toBeNull()
  })

  test('a search repeats until something may have changed', async () => {
    const saver = new Saver()
    saver.remember(grep, saver.begin(false), null, 10)
    expect(saver.check(grep, null, saver.begin(false))).toEqual({ tokens: 10 })
    saver.remember(grep, saver.begin(false), null, 10)
    saver.begin(true)
    expect(saver.check(grep, null, saver.begin(false))).toBeNull()
  })

  test('an answer too many calls back is not trusted to still be in the context', async () => {
    const saver = new Saver()
    saver.remember(read, saver.begin(false), 'v1', 10)
    for (let i = 0; i < REPEAT_WINDOW_CALLS; i++) saver.begin(false)
    expect(saver.check(read, 'v1', saver.begin(false))).toBeNull()
    saver.remember(read, saver.begin(false), 'v1', 10)
    for (let i = 0; i < REPEAT_WINDOW_CALLS - 1; i++) saver.begin(false)
    expect(saver.check(read, 'v1', saver.begin(false))).toEqual({ tokens: 10 })
  })

  test('a new turn or a compaction forgets what was answered', async () => {
    const saver = new Saver()
    saver.remember(read, saver.begin(false), 'v1', 10)
    saver.forget()
    expect(saver.check(read, 'v1', saver.begin(false))).toBeNull()
  })
})

describe('the saver, holds', () => {
  test('a run of failures is held at each multiple of the line, until the person lets it go', async () => {
    expect(loopHold('Bash', 2, 0)).toBeNull()
    const first = loopHold('Bash', 3, 0)!
    expect(first).toMatchObject({ kind: 'loop', level: 3, key: 'loop:Bash' })
    expect(first.reason).toBe(`${SAVER_PREFIX}: BASH has failed 3 times in a row. Try a different approach before calling it again.`)
    expect(first.toast).toBe('⏸ HOLD ▸ BASH failed 3× in a row, held for your approval')
    expect(loopHold('Bash', 3, 3)).toBeNull()
    expect(loopHold('Bash', 5, 3)).toBeNull()
    expect(loopHold('Bash', 6, 3)).toMatchObject({ level: 6 })
    expect(loopHold('mcp__slack__slack_send_message', 3, 0)!.reason).toMatch(/SLACK SEND MESSAGE has failed/)
  })

  test('the saver holds a loop only while on, and a success starts the count over', async () => {
    const saver = new Saver()
    const streaks = new FailureStreaks()
    for (let i = 0; i < 3; i++) streaks.note('Bash', true)
    expect(saver.loop('Bash', streaks.run('Bash'))).toBeNull()
    saver.isOn = true
    const hold = saver.loop('Bash', streaks.run('Bash'))!
    expect(hold.kind).toBe('loop')
    expect(saver.arm('t1', hold)).toBe(true)
    expect(saver.arm('t1', hold)).toBe(false)
    saver.settle('t1')
    expect(saver.loop('Bash', 4)).toBeNull()
    streaks.note('Bash', false)
    expect(streaks.run('Bash')).toBe(0)
    expect(saver.loop('Bash', 0)).toBeNull()
    // Failing again from the start is held at three again.
    expect(saver.loop('Bash', 3)).toMatchObject({ level: 3 })
  })

  test('a spent budget is held; let go, it holds again only a tenth of the budget later', async () => {
    expect(budgetHold('budget', 4.99, 5, 0)).toBeNull()
    expect(budgetHold('budget', null, 5, 0)).toBeNull()
    expect(budgetHold('budget', 5, null, 0)).toBeNull()
    const hold = budgetHold('budget', 5.12, 5, 0)!
    expect(hold.reason).toBe(`${SAVER_PREFIX}: the budget is reached ($5.12 of $5.00).`)
    expect(hold.toast).toBe('⏸ HOLD ▸ budget reached ($5.12 of $5.00), held for your approval')
    expect(budgetHold('week', 21, 20, 0)!.reason).toMatch(/the weekly budget is reached/)
    expect(Math.abs(releasedAt(hold as Extract<Hold, { spent: number }>) - 5.62)).toBeLessThan(1e-9)
    expect(budgetHold('budget', 5.5, 5, 5.62)).toBeNull()
    expect(budgetHold('budget', 5.62, 5, 5.62)).not.toBeNull()
    // A raised budget lifts the hold by itself.
    expect(budgetHold('budget', 5.62, 10, 5.62)).toBeNull()
  })

  test('the saver watches the session budget, then the week, and only with the hold on', async () => {
    const saver = new Saver()
    const week = { spent: 30, limit: 20 }
    expect(saver.budget(6, 5, week)).toBeNull()
    saver.isBudgetHold = true
    expect(saver.budget(6, 5, week)).toMatchObject({ kind: 'budget' })
    expect(saver.budget(1, 5, week)).toMatchObject({ kind: 'week' })
    expect(saver.budget(1, null, { spent: 1, limit: null })).toBeNull()
    const hold = saver.budget(6, 5, week)!
    saver.arm('t1', hold)
    saver.settle('t1')
    expect(saver.budget(6.2, 5, { spent: 6.2, limit: null })).toBeNull()
    expect(saver.budget(6.6, 5, { spent: 6.6, limit: null })).toMatchObject({ kind: 'budget' })
  })

  test('a hold turns an allow into an ask, and where no one can be asked into a deny that says so', async () => {
    const hold = loopHold('Bash', 3, 0)!
    expect(holdVerdict({ decision: 'allow' }, hold, true)).toEqual({ decision: 'ask', reason: hold.reason })
    const denied = holdVerdict({ decision: 'allow' }, hold, false)
    expect(denied.decision).toBe('deny')
    expect(denied.reason).toBe(`${hold.reason} Blocked: no one is available to approve it.`)
    expect(holdVerdict({ decision: 'ask', reason: 'Bash needs approval' }, hold, true)).toEqual({ decision: 'ask', reason: `${hold.reason} (Bash needs approval)` })
    expect(holdVerdict({ decision: 'ask' }, hold, true)).toEqual({ decision: 'ask', reason: hold.reason })
    const worded = { decision: 'ask', reason: `${SAVER_PREFIX}: x` } as const
    expect(holdVerdict(worded, hold, true)).toEqual(worded)
  })

  test('is never looser than the verdict it was given, across verdict × hold × canAsk', async () => {
    const rank = { allow: 0, ask: 1, deny: 2 } as const
    const hold = budgetHold('budget', 6, 5, 0)!
    for (const decision of ['allow', 'ask', 'deny'] as const)
      for (const h of [hold, null])
        for (const canAsk of [true, false]) {
          const verdict: Verdict = { decision }
          const out = holdVerdict(verdict, h, canAsk)
          expect(rank[out.decision]).toBeGreaterThanOrEqual(rank[decision])
          if (h === null || decision === 'deny') expect(out).toBe(verdict)
        }
  })
})

describe('the saver, the ledger and the hogs', () => {
  const mark = (tokens: number, detail = '/a.ts', at = 1) => ({ at, tool: 'READ', detail, tokens })

  test('counts the repeats it stopped and the tokens they would have taken, listing the latest', async () => {
    let saved = stopped(undefined, mark(1200))
    saved = stopped(saved, mark(800, '/b.ts', 2))
    expect(saved).toMatchObject({ calls: 2, tokens: 2000, pauses: 0, holds: 0 })
    for (let i = 0; i < SAVED_RECENT + 3; i++) saved = stopped(saved, mark(1, `/f${i}`, 10 + i))
    expect(saved.recent).toHaveLength(SAVED_RECENT)
    expect(saved.recent.at(-1)?.detail).toBe(`/f${SAVED_RECENT + 2}`)
    expect(saved.calls).toBe(SAVED_RECENT + 5)
  })

  test('counts loop pauses and budget holds apart', async () => {
    let saved = paused(undefined, loopHold('Bash', 3, 0)!)
    saved = paused(saved, budgetHold('budget', 6, 5, 0)!)
    saved = paused(saved, budgetHold('week', 30, 20, 0)!)
    expect(saved).toMatchObject({ calls: 0, pauses: 1, holds: 2 })
  })

  test('words the ledger for the totals, the debrief and the command', async () => {
    const saved = { ...EMPTY_SAVED, calls: 7, tokens: 14_200, pauses: 2, holds: 1 }
    expect(savedLabel(saved)).toBe('saved ≈14k tok')
    expect(savedLabel({ ...EMPTY_SAVED, calls: 2 })).toBe('saved 2')
    expect(savedLine(saved)).toBe('saved ▸ 7 repeat calls stopped (≈14k tokens) · 2 loop pauses · 1 budget hold')
    expect(savedLine({ ...EMPTY_SAVED, calls: 1, tokens: 0 })).toBe('saved ▸ 1 repeat call stopped')
    expect(savedLine(EMPTY_SAVED)).toBeNull()
    expect(savedLine(undefined)).toBeNull()
    expect(saverReport(false, undefined)).toMatch(/^Sonar Dock saver: off\./)
    expect(saverReport(true, saved)).toMatch(/^Sonar Dock saver: on\..*\nThis session: 7 repeat calls stopped/s)
    expect(holdReport(true)).toMatch(/budget hold: on/)
    expect(holdReport(false)).toMatch(/budget hold: off/)
  })

  test('keeps the biggest outputs, biggest first, and drops the smallest past the limit', async () => {
    let hogs = hogged(undefined, mark(5000, '/a'))
    hogs = hogged(hogs, mark(9000, '/b'))
    hogs = hogged(hogs, mark(7000, '/c'))
    expect(hogs.map(m => m.detail)).toEqual(['/b', '/c', '/a'])
    for (let i = 0; i < HOGS_LIMIT; i++) hogs = hogged(hogs, mark(10_000 + i, `/big${i}`))
    expect(hogs).toHaveLength(HOGS_LIMIT)
    expect(hogs[0]?.detail).toBe(`/big${HOGS_LIMIT - 1}`)
    expect(hogs.some(m => m.detail === '/a')).toBe(false)
    expect(hogsLabel(hogs)).toBe(`hogs ≈${tokensText(10_000 + HOGS_LIMIT - 1)}`)
    expect(hogsLine(undefined)).toBeNull()
    expect(hogsLine([])).toBeNull()
    expect(hogsLine(hogged(undefined, mark(31_000, '/var/log/big.log')))).toBe('context hogs ▸ READ /var/log/big.log ≈31k')
  })

  test('a big output toasts at most once in a while', async () => {
    const saver = new Saver()
    expect(saver.isHogToastDue(2000, 0)).toBe(false)
    expect(saver.isHogToastDue(20_000, 1000)).toBe(true)
    expect(saver.isHogToastDue(20_000, 2000)).toBe(false)
    expect(saver.isHogToastDue(20_000, 30_000)).toBe(true)
  })

  test('the pane lists the stops and the hogs, newest and biggest first', async () => {
    const stats = { ...INITIAL.stats, saved: stopped(stopped(undefined, mark(1000, '/a', 1)), mark(2000, '/b', 2)), hogs: hogged(hogged(undefined, mark(4000, '/x')), mark(9000, '/y')) }
    expect(inspected(stats, 'saved').rows).toEqual([
      { time: 2, tokens: 2000, text: 'READ  /b' },
      { time: 1, tokens: 1000, text: 'READ  /a' },
    ])
    expect(inspected(stats, 'hogs').rows).toEqual([
      { tokens: 9000, text: 'READ  /y' },
      { tokens: 4000, text: 'READ  /x' },
    ])
    expect(inspected(INITIAL.stats, 'hogs').rows).toEqual([])
  })

  test('the debrief names what was saved and what filled the context, before the close', async () => {
    const stats = { ...INITIAL.stats, turns: 1, ops: 3, kinds: { read: 3 }, saved: stopped(undefined, mark(3000)), hogs: hogged(undefined, mark(31_000, '/big.log')) }
    expect(debriefLines(stats, null, 60_000)).toEqual([
      'DEBRIEF ▸ 1m on watch',
      '1 turn · 3 actions · 0 edits · 0 files touched',
      'read 3',
      'saved ▸ 1 repeat call stopped (≈3k tokens)',
      'context hogs ▸ READ /big.log ≈31k',
      'peak threat nominal',
    ])
  })

  test('a stopped repeat is a rule in the log, not a call', async () => {
    const line = stoppedLine(1000, 'stopped a repeat read: /a.ts', 4)
    expect(line).toMatchObject({ tool: 'SYS', kind: 'saved', state: 'ok', at: 1000 })
    expect(isMarker(line)).toBe(true)
    expect(isCall(line)).toBe(false)
    expect(isMarker({ kind: 'bash' })).toBe(false)
    expect(HOG_FLOOR_TOKENS).toBeGreaterThan(0)
  })
})

// The engine's answers a session leans on, and a tool that answers with `text` of a given length.
function engineWith(on: On, answer: { text: string; isError?: boolean } = { text: 'x'.repeat(8000) }) {
  mock.store(on)
  const toasts: string[] = []
  const statuses: (string | undefined)[] = []
  // What the file system says of every path: a plain file, or one it will not describe, or a failure.
  const file = { mtimeMs: 1000, kind: 'file', isUnknown: false, isBroken: false }
  const reply = { ...answer }
  on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
  on('ui.status', async (_$, e) => (statuses.push(e.text), { value: undefined }) as never)
  on('command.run', async () => ({ text: 'engine' }))
  on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
  on('prompt.submit', async (_$, e) => ({ text: e.text }) as never)
  on('session.state', async (_$, e) => ({ status: e.status }) as never)
  on('fs.stat', async () => {
    if (file.isBroken) throw new Error('no')
    return { value: file.isUnknown ? { kind: 'other', size: 0, mtimeMs: 0, isLink: true } : { kind: file.kind, size: 10, mtimeMs: file.mtimeMs, isLink: false } } as never
  })
  on('tool.call', async () => ({ result: {}, ...reply }) as never)
  on('tool.check', async () => ({ decision: 'allow' }) as never)
  return { toasts, statuses, file, reply }
}

const call = ($: Engine, tool: string, id: string, input: Record<string, unknown>, agentId?: string) => $.tool.call({ tool, tool_use_id: id, ...input, ...(agentId === undefined ? {} : { agentId }) } as never) as Promise<{ deny?: string }>

describe('the saver, in the tool.call hook', () => {
  test('with it off nothing is stopped', async ($, on) => {
    engineWith(on)
    for (const id of ['a', 'b', 'c']) expect((await call($, 'Read', id, { file_path: '/a.ts' })).deny).toBeUndefined()
  })

  test('a read of the same file again is stopped once, with a word to Claude, and counted', async ($, on) => {
    const { toasts, statuses } = engineWith(on)
    // A stopped repeat is a quiet notice: toasted at combat, kept in the pane's notices at any intensity.
    await sonar($, 'intensity combat')
    await sonar($, 'saver on')
    expect(statuses.at(-1)).toMatch(/♻ SAVER/)
    expect((await call($, 'Read', 'r1', { file_path: '/a.ts' })).deny).toBeUndefined()
    const stop = await call($, 'Read', 'r2', { file_path: '/a.ts' })
    expect(stop.deny).toMatch(/^Sonar Dock saver: you already read \/a\.ts earlier in this turn and the file has not changed since/)
    expect(toasts.filter(t => t.includes('SAVED'))).toEqual(['♻ SAVED ▸ repeat read stopped: /a.ts (≈2k tokens)'])
    // Asked a third time at once, it is needed: it runs.
    expect((await call($, 'Read', 'r3', { file_path: '/a.ts' })).deny).toBeUndefined()
    expect((await sonar($, 'saver')).split('\n')[1]).toBe('This session: 1 repeat call stopped (≈2k tokens).')
  })

  test('a stop is no failure: no error, no threat; it shows as a rule in the log, and as a total that opens', async ($, on) => {
    engineWith(on)
    await sonar($, 'saver on')
    await call($, 'Read', 'r1', { file_path: '/a.ts' })
    await call($, 'Read', 'r2', { file_path: '/a.ts' })
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ type: 'Text', text: /stopped a repeat read: \/a\.ts ≈2k tok/ })).toBeDefined()
    expect(await ui.find({ key: 'total:errors' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^Nominal$/ })).toBeDefined()
    expect(await ui.find({ key: 'total:saved' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^≈2k$/ })).toBeUndefined()
    await ui.press({ key: 'total:saved' })
    expect(await ui.find({ type: 'Text', text: /^≈2k$/ })).toBeDefined()
    await ui.unmount()
  })

  test('a file that changed, another range, and another loop each run', async ($, on) => {
    const { file } = engineWith(on)
    await sonar($, 'saver on')
    await call($, 'Read', 'r1', { file_path: '/a.ts' })
    expect((await call($, 'Read', 'r2', { file_path: '/a.ts', offset: 100 })).deny).toBeUndefined()
    expect((await call($, 'Read', 'r3', { file_path: '/a.ts' }, 'agent-1')).deny).toBeUndefined()
    file.mtimeMs = 2000
    expect((await call($, 'Read', 'r4', { file_path: '/a.ts' })).deny).toBeUndefined()
    expect((await call($, 'Read', 'r5', { file_path: '/a.ts' })).deny).toMatch(/already read/)
  })

  test('where the engine would not describe the file, nothing is stopped', async ($, on) => {
    const { file } = engineWith(on)
    file.isUnknown = true
    await sonar($, 'saver on')
    for (const id of ['a', 'b', 'c']) expect((await call($, 'Read', id, { file_path: '/a.ts' })).deny).toBeUndefined()
  })

  test('a search or a read-only command is stopped until something changes, a build never', async ($, on) => {
    engineWith(on)
    await sonar($, 'saver on')
    await call($, 'Grep', 'g1', { pattern: 'TODO' })
    expect((await call($, 'Grep', 'g2', { pattern: 'TODO' })).deny).toMatch(/you already ran grep TODO/)
    await call($, 'Grep', 'g3', { pattern: 'TODO' })
    await call($, 'Edit', 'e1', { file_path: '/a.ts', old_string: 'a', new_string: 'b' })
    expect((await call($, 'Grep', 'g4', { pattern: 'TODO' })).deny).toBeUndefined()
    await call($, 'Bash', 's1', { command: 'git status' })
    expect((await call($, 'Bash', 's2', { command: 'git status' })).deny).toMatch(/you already ran `git status`/)
    for (const id of ['t1', 't2', 't3']) expect((await call($, 'Bash', id, { command: 'npm test' })).deny).toBeUndefined()
  })

  test('a new turn forgets what was answered', async ($, on) => {
    engineWith(on)
    await sonar($, 'saver on')
    await call($, 'Read', 'r1', { file_path: '/a.ts' })
    await $.prompt.submit({ text: 'and now the next thing', origin: { kind: 'composer' } } as never)
    expect((await call($, 'Read', 'r2', { file_path: '/a.ts' })).deny).toBeUndefined()
  })

  test('a failed call is not remembered as answered', async ($, on) => {
    const { reply } = engineWith(on)
    await sonar($, 'saver on')
    reply.isError = true
    await call($, 'Read', 'r1', { file_path: '/missing.ts' })
    reply.isError = false
    expect((await call($, 'Read', 'r2', { file_path: '/missing.ts' })).deny).toBeUndefined()
  })

  test('a trouble in the saver lets the call go', async ($, on) => {
    const { file } = engineWith(on)
    file.isBroken = true
    await sonar($, 'saver on')
    for (const id of ['a', 'b']) expect((await call($, 'Read', id, { file_path: '/a.ts' })).deny).toBeUndefined()
  })
})

describe('the saver, context hogs', () => {
  test('a big output lands in the hogs list, opens from the totals, and toasts once; a small one does not', async ($, on) => {
    const { toasts, reply } = engineWith(on)
    await sonar($, 'intensity combat')
    reply.text = 'x'.repeat(8000)
    await call($, 'Read', 'small', { file_path: '/small.ts' })
    let ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ key: 'total:hogs' })).toBeUndefined()
    await ui.unmount()
    reply.text = 'x'.repeat(80_000)
    await call($, 'Read', 'big', { file_path: '/var/log/big.log' })
    await call($, 'Read', 'big2', { file_path: '/var/log/big2.log' })
    expect(toasts.filter(t => t.includes('HOG'))).toEqual(['◔ HOG ▸ READ log/big.log took ≈20k tokens of the context'])
    ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ key: 'total:hogs' })).toBeDefined()
    await ui.press({ key: 'total:hogs' })
    expect(await ui.find({ type: 'Text', text: /^≈20k$/ })).toBeDefined()
    await ui.unmount()
  })

  test('a subagent\'s output fills a context of its own, so it is not a hog', async ($, on) => {
    const { reply } = engineWith(on)
    reply.text = 'x'.repeat(80_000)
    await call($, 'Read', 'big', { file_path: '/var/log/big.log' }, 'agent-1')
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ key: 'total:hogs' })).toBeUndefined()
    await ui.unmount()
  })
})

describe('the saver, in the tool.check hook', () => {
  const BASH = (id: string, approver?: 'person') => ({ tool: 'Bash', input: { command: 'npm test' }, tool_use_id: id, ...(approver === undefined ? {} : { approver }) })

  test('a run of failures puts the next call to the person, once per run of three, and says so', async ($, on) => {
    const { toasts, reply } = engineWith(on)
    await sonar($, 'saver on')
    reply.isError = true
    for (const id of ['f1', 'f2']) await call($, 'Bash', id, { command: 'npm test' })
    expect(await $.tool.check(BASH('c1', 'person') as never)).toEqual({ decision: 'allow' })
    await call($, 'Bash', 'f3', { command: 'npm test' })
    const held = (await $.tool.check(BASH('c2', 'person') as never)) as { decision: string; reason: string }
    expect(held.decision).toBe('ask')
    expect(held.reason).toBe(`${SAVER_PREFIX}: BASH has failed 3 times in a row. Try a different approach before calling it again.`)
    expect(toasts).toContain('⏸ HOLD ▸ BASH failed 3× in a row, held for your approval')
    // The person lets it run: the hold lifts until the run reaches six.
    await call($, 'Bash', 'c2', { command: 'npm test' })
    expect(await $.tool.check(BASH('c3', 'person') as never)).toEqual({ decision: 'allow' })
    await call($, 'Bash', 'c3', { command: 'npm test' })
    await call($, 'Bash', 'c4', { command: 'npm test' })
    expect(((await $.tool.check(BASH('c5', 'person') as never)) as { decision: string }).decision).toBe('ask')
    expect((await sonar($, 'saver')).split('\n')[1]).toBe('This session: 2 loop pauses.')
  })

  test('a success ends the run, and another tool is not held for this one\'s failures', async ($, on) => {
    const { reply } = engineWith(on)
    await sonar($, 'saver on')
    reply.isError = true
    for (const id of ['f1', 'f2', 'f3']) await call($, 'Bash', id, { command: 'npm test' })
    expect(await $.tool.check({ tool: 'Read', input: { file_path: '/a' }, tool_use_id: 'r1', approver: 'person' } as never)).toEqual({ decision: 'allow' })
    reply.isError = false
    await call($, 'Bash', 'ok', { command: 'ls' })
    expect(await $.tool.check(BASH('c1', 'person') as never)).toEqual({ decision: 'allow' })
  })

  test('with nobody to ask, the call is refused with a reason that tells Claude to change course', async ($, on) => {
    const { reply, toasts } = engineWith(on)
    await sonar($, 'saver on')
    reply.isError = true
    for (const id of ['f1', 'f2', 'f3']) await call($, 'Bash', id, { command: 'npm test' })
    const out = (await $.tool.check(BASH('c1') as never)) as { decision: string; reason: string }
    expect(out.decision).toBe('deny')
    expect(out.reason).toBe(`${SAVER_PREFIX}: BASH has failed 3 times in a row. Try a different approach before calling it again. Blocked: no one is available to approve it.`)
    expect(toasts.filter(t => t.includes('HOLD'))).toEqual([])
  })

  test('with the saver off, or for a query, no failure holds anything', async ($, on) => {
    const { reply } = engineWith(on)
    reply.isError = true
    for (const id of ['f1', 'f2', 'f3']) await call($, 'Bash', id, { command: 'npm test' })
    expect(await $.tool.check(BASH('c1', 'person') as never)).toEqual({ decision: 'allow' })
    await sonar($, 'saver on')
    const { tool_use_id: _id, ...query } = BASH('c2', 'person')
    expect(await $.tool.check(query as never)).toEqual({ decision: 'allow' })
  })

  const spending = (on: On, usd: number) => on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd } } }) as never)

  test('a spent budget puts every call to the person, and the hold is its own setting', async ($, on) => {
    const { toasts, statuses } = engineWith(on)
    spending(on, 5.12)
    expect(await sonar($, 'budget hold')).toBe(holdReport(false))
    expect(await sonar($, 'budget hold maybe')).toMatch(/say \/sonar budget hold on or \/sonar budget hold off/)
    expect(await sonar($, 'budget hold on')).toMatch(/budget hold: on.*\nNo budget is set yet/s)
    expect(statuses.at(-1)).toMatch(/⏸ HOLD/)
    expect(await $.tool.check({ tool: 'Read', input: { file_path: '/a' }, tool_use_id: 'r0', approver: 'person' } as never)).toEqual({ decision: 'allow' })
    await sonar($, 'budget 5')
    const held = (await $.tool.check({ tool: 'Read', input: { file_path: '/a' }, tool_use_id: 'r1', approver: 'person' } as never)) as { decision: string; reason: string }
    expect(held).toMatchObject({ decision: 'ask', reason: `${SAVER_PREFIX}: the budget is reached ($5.12 of $5.00).` })
    expect(toasts).toContain('⏸ HOLD ▸ budget reached ($5.12 of $5.00), held for your approval')
    // Let go, calls run until the spend rises a tenth of the budget more.
    await call($, 'Read', 'r1', { file_path: '/a' })
    expect(await $.tool.check({ tool: 'Read', input: { file_path: '/b' }, tool_use_id: 'r2', approver: 'person' } as never)).toEqual({ decision: 'allow' })
    expect((await sonar($, 'saver')).split('\n')[1]).toBe('This session: 1 budget hold.')
    expect(await sonar($, 'budget hold off')).toBe(holdReport(false))
    expect(statuses.at(-1)).not.toMatch(/HOLD/)
  })

  test('the weekly budget holds too, and with nobody to ask the call is refused', async ($, on) => {
    engineWith(on)
    spending(on, 1)
    await sonar($, 'budget week 0.5')
    await sonar($, 'budget hold on')
    const out = (await $.tool.check({ tool: 'Read', input: { file_path: '/a' }, tool_use_id: 'r1' } as never)) as { decision: string; reason: string }
    expect(out.decision).toBe('deny')
    expect(out.reason).toMatch(/the weekly budget is reached \(\$1\.00 of \$0\.50\)\. Blocked: no one is available/)
  })

  test('a hold kept in the store is in force from the next usage reading', async ($, on) => {
    mock.store(on, { [BUDGET_HOLD_KEY]: true, budget: 1 })
    on('tool.check', async () => ({ decision: 'allow' }) as never)
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 2 } } }) as never)
    on('ui.toast', async () => ({ value: undefined }) as never)
    on('ui.status', async () => ({ value: undefined }) as never)
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    await $.session.measure({ context: {}, rateLimits: [], changed: [] } as never)
    expect(((await $.tool.check({ tool: 'Read', input: { file_path: '/a' }, tool_use_id: 'r1', approver: 'person' } as never)) as { decision: string }).decision).toBe('ask')
  })
})
