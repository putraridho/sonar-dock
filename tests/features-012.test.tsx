import type { On, UiOpenResult } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { budgetWarning, spendOf, weekReport } from '../hooks/domain/budget'
import { debriefLines } from '../hooks/domain/debrief'
import { GUARD_RULES_LIMIT, parseRuleCommand, ruleAdded, ruleRemoved, rulesOf, rulesReport } from '../hooks/domain/guard'
import { compareLines, historyCsv, historyFileName, historyJson, historyOf, sparkline, weekSpend } from '../hooks/domain/history'
import type { SessionEntry } from '../hooks/domain/history'
import { clampCursor, levelsOf, spike, stripWindow, threatAt, trailed, TRAIL_LIMIT } from '../hooks/domain/replay'
import { playerCommand } from '../hooks/domain/sound'
import { modelName, spendLine, spendRows, spent } from '../hooks/domain/spend'
import { STALL_FLOOR_MS, STALL_UNKNOWN_MS, stallKey, stallLine, stallToast, usualOf } from '../hooks/domain/stall'
import { isTestCommand, testAlert, testNote, testsLine, testStreak, tested, TEST_TREND } from '../hooks/domain/tests'
import { DANGER_STEP, customMatch, threatOf } from '../hooks/domain/threat'
import { APPROVALS_LIMIT, approvalsOf, approved, ruleOf, suggestions, tuneLines, tuneNote } from '../hooks/domain/tune'
import { PermissionAsks } from '../hooks/runtime/asks'
import { SoundBoard } from '../hooks/runtime/sound'
import { SpendMeter } from '../hooks/runtime/spend'
import { StallWatch } from '../hooks/runtime/stall'
import { INITIAL } from '../hooks/runtime/state'
import type { LogLine } from '../types'

declare const setTimeout: (run: () => void, ms: number) => unknown
const tick = () => new Promise<void>(r => void setTimeout(() => r(), 0))
const sleep = (ms: number) => new Promise<void>(r => void setTimeout(() => r(), ms))
const near = (actual: number | null | undefined, want: number) => expect(Math.abs((actual ?? Infinity) - want)).toBeLessThan(1e-9)

const PANE = {
  plugin: 'sonar-dock',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'sonar-dock',
  props: { title: 'Sonar Dock', isFocused: false, bodyColumns: 64, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  viewport: { columns: 140, rows: 80 },
} as const

const HOUR = 3_600_000
const DAY = 24 * HOUR
const NOW = new Date(2026, 11, 9, 16, 0).getTime()

const sonar = ($: Engine, args: string) => $.command.run({ command: 'sonar', args } as never).then(r => (r as { text: string }).text)

// The engine's answers a session leans on: the store, toasts, the status line, the pane.
function quiet(on: On, store: Record<string, unknown> = {}) {
  mock.store(on, store)
  const toasts: string[] = []
  on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
  on('ui.status', async () => ({ value: undefined }) as never)
  on('command.run', async () => ({ text: 'engine' }))
  on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
  on('session.state', async (_$, e) => ({ status: e.status }) as never)
  return toasts
}

const entry = (over: Partial<SessionEntry> = {}): SessionEntry => ({ id: 's1', at: NOW - 2 * HOUR, ms: HOUR, turns: 4, ops: 30, edits: 5, files: 3, errors: 0, peak: 0, usd: 1.5, ...over })

describe('tune: allow rules from approvals', () => {
  test('a call reads as the rule that covers it, and none where a rule would be unsafe', async () => {
    expect(ruleOf('Bash', { command: 'npm test' })).toBe('Bash(npm test:*)')
    expect(ruleOf('Bash', { command: 'git status --short' })).toBe('Bash(git status:*)')
    expect(ruleOf('Bash', { command: 'npm run build -- --watch' })).toBe('Bash(npm run build:*)')
    expect(ruleOf('Bash', { command: 'ls -la src' })).toBe('Bash(ls:*)')
    expect(ruleOf('Bash', { command: 'FOO=1 cd /repo && pytest -q' })).toBe('Bash(pytest:*)')
    // Compound, broad, and red alert commands are never offered.
    for (const command of ['npm test && rm x', 'cat a | grep b', 'echo hi > f', 'python script.py', 'curl x', 'rm -rf build', 'sudo ls', 'echo $(whoami)']) expect(ruleOf('Bash', { command })).toBe(null)
    expect(ruleOf('WebFetch', { url: 'https://Docs.Example.com/a?b' })).toBe('WebFetch(domain:docs.example.com)')
    expect(ruleOf('mcp__slack__read_channel', {})).toBe('mcp__slack__read_channel')
    expect(ruleOf('Edit', { file_path: '/a.ts' })).toBe(null)
    // The person's own guard rules count as alerts too.
    expect(ruleOf('Bash', { command: 'terraform plan' })).toBe('Bash(terraform plan:*)')
    expect(ruleOf('Bash', { command: 'terraform plan' }, ['terraform'])).toBe(null)
  })

  test('counts approvals, keeps the latest past the limit, and suggests from three', async () => {
    let list = approved({}, 'Bash(npm test:*)', 1)
    list = approved(list, 'Bash(npm test:*)', 2)
    expect(list['Bash(npm test:*)']).toEqual({ n: 2, at: 2 })
    expect(suggestions(list)).toEqual([])
    list = approved(list, 'Bash(npm test:*)', 3)
    list = approved(approved(approved(approved(list, 'WebSearch', 4), 'WebSearch', 5), 'WebSearch', 6), 'WebSearch', 7)
    expect(suggestions(list)).toEqual([
      { rule: 'WebSearch', n: 4 },
      { rule: 'Bash(npm test:*)', n: 3 },
    ])
    let many = {}
    for (let i = 0; i < APPROVALS_LIMIT + 5; i++) many = approved(many, `r${i}`, i)
    expect(Object.keys(many).length).toBe(APPROVALS_LIMIT)
    expect(Object.keys(many)).not.toContain('r0')
    expect(approvalsOf({ a: { n: 2, at: 1 }, b: 'x', c: { n: 0, at: 1 }, d: { n: 1 } })).toEqual({ a: { n: 2, at: 1 } })
    expect(approvalsOf([1, 2])).toEqual({})
  })

  test('the answer lists the rules with a settings snippet; with none it says what it waits for', async () => {
    expect(tuneLines({})[0]).toBe('TUNE ▸ nothing to suggest yet')
    expect(tuneLines({ a: { n: 1, at: 1 } })[1]).toBe('1 rule counted, none approved 3 times yet.')
    const lines = tuneLines({ 'Bash(npm test:*)': { n: 5, at: 1 }, WebSearch: { n: 3, at: 2 } })
    expect(lines[0]).toBe('TUNE ▸ 2 rules you approve often')
    expect(lines[1]).toBe('  Bash(npm test:*)  approved 5×')
    const json = lines.slice(lines.indexOf('```json') + 1, lines.lastIndexOf('```')).join('\n')
    expect(JSON.parse(json)).toEqual({ permissions: { allow: ['Bash(npm test:*)', 'WebSearch'] } })
    expect(tuneNote({ WebSearch: { n: 3, at: 2 } })).toBe('tune ▸ 1 rule approved often · /sonar tune')
    expect(tuneNote({})).toBe(null)
  })

  test('calls the person approved are counted across the session, and /sonar tune suggests them', async ($, on) => {
    quiet(on)
    on('tool.check', async () => ({ decision: 'ask' }) as never)
    on('tool.call', async () => ({ result: { stdout: 'ok' } }) as never)
    const approve = async (id: string, command: string) => {
      await $.tool.check({ tool: 'Bash', input: { command }, tool_use_id: id, approver: 'person' } as never)
      await $.tool.call({ tool: 'Bash', tool_use_id: id, command } as never)
      await tick()
    }
    for (const id of ['t1', 't2', 't3']) await approve(id, 'npm test')
    await approve('t4', 'git status')
    // A call that was never asked about does not count.
    await $.tool.call({ tool: 'Bash', tool_use_id: 't5', command: 'git status' } as never)
    await tick()
    const text = await sonar($, 'tune')
    expect(text).toMatch(/^TUNE ▸ 1 rule you approve often\n {2}Bash\(npm test:\*\) {2}approved 3×/)
    expect(text).not.toContain('git status')
    expect(await sonar($, 'debrief')).toContain('tune ▸ 1 rule approved often')
    expect(await sonar($, 'tune clear')).toMatch(/cleared/)
    expect(await sonar($, 'tune')).toMatch(/^TUNE ▸ nothing to suggest yet/)
  })
})

describe('spend: where the money went', () => {
  test('model ids read short, and a step is split among its tool kinds', async () => {
    expect(modelName('claude-sonnet-5-5')).toBe('sonnet 5.5')
    expect(modelName('claude-opus-5-5-20261001')).toBe('opus 5.5')
    expect(modelName('claude-haiku-5')).toBe('haiku 5')
    expect(modelName('gpt-x')).toBe('gpt-x')
    let s = spent(undefined, 0.3, 'claude-sonnet-5-5', 'main', ['Bash', 'Bash', 'Read'])
    near(s.kinds.bash, 0.2)
    near(s.kinds.read, 0.1)
    s = spent(s, 0.5, 'claude-haiku-5-5', 'A1', [])
    near(s.kinds.reply, 0.5)
    expect(s.models).toEqual({ 'sonnet 5.5': 0.3, 'haiku 5.5': 0.5 })
    expect(s.loops).toEqual({ main: 0.3, A1: 0.5 })
    // Nothing spent is nothing counted.
    expect(spent(s, 0, 'm', 'main', [])).toBe(s)
  })

  test('rows put the kinds first, then models and loops only where there are two', async () => {
    const one = spent(undefined, 1, 'claude-sonnet-5-5', 'main', ['Bash'])
    expect(spendRows(one, 8).map(r => r.group)).toEqual(['kind'])
    const two = spent(spent(one, 0.5, 'claude-haiku-5-5', 'A1', ['Read']), 0.25, 'claude-haiku-5-5', 'A1', [])
    const rows = spendRows(two, 8)
    expect(rows.map(r => `${r.group}:${r.name}`)).toEqual(['kind:shell', 'kind:read', 'kind:reply', 'model:sonnet 5.5', 'model:haiku 5.5', 'loop:main', 'loop:A1'])
    expect(spendRows(two, 5).length).toBe(5)
    expect(spendRows(two, 5).filter(r => r.group === 'kind').length).toBe(1)
    expect(spendLine(two)).toBe('spend ▸ shell $1.00 · read $0.50 · reply $0.25 · sonnet 5.5 $1.00 · haiku 5.5 $0.75')
    expect(spendLine(undefined)).toBe(null)
  })

  test('the meter charges each step what the total rose by since the last', async () => {
    const meter = new SpendMeter()
    expect(meter.take(1)).toBe(null)
    near(meter.take(1.25), 0.25)
    expect(meter.take(null)).toBe(null)
    near(meter.take(1.5), 0.25)
  })

  test('a model step is charged after it arrives, and the pane lists it under spend', async ($, on) => {
    quiet(on)
    on('tool.call', async () => ({ result: {} }) as never)
    let usd = 1
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd } } }) as never)
    on('turn.step', async function* (_$, e) {
      return { turnId: e.turnId, index: e.index, answer: '', toolUses: e.index === 0 ? [{ name: 'Bash', input: {} }] : [], stopReason: 'end_turn', usage: { input_tokens: 1, output_tokens: 1, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, model: 'claude-sonnet-5-5' } } as never
    })
    const step = async (index: number) => {
      const stream = $.turn.step({ turnId: 'turn1', index, model: 'claude-sonnet-5-5', messageCount: 1 } as never)
      for await (const _chunk of stream) void _chunk
      await stream.result
      await tick()
      await tick()
    }
    await $.tool.call({ tool: 'Bash', tool_use_id: 'b1', command: 'ls' } as never)
    await step(0) // the first reading is the baseline
    usd = 1.4
    await step(0)
    usd = 1.5
    await step(1)
    expect(await sonar($, 'debrief')).toContain('spend ▸ shell $0.40 · reply $0.10')
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    await ui.press({ key: 'total:spend' })
    expect(await ui.find({ type: 'Text', text: 'shell' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '$0.40' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: '80%' })).toBeDefined()
    await ui.unmount()
  })
})

describe('the test pulse', () => {
  test('knows test runners when it sees them', async () => {
    for (const cmd of ['npm test', 'npm run test -- --watch', 'pnpm test', 'yarn test', 'bun test', 'npx vitest run', 'pytest -q', 'python -m pytest tests', 'go test ./...', 'cargo test', 'make test', 'bundle exec rspec', './gradlew test', 'claude plugin test .', 'cd repo && npm test'])
      expect(isTestCommand(cmd)).toBe(true)
    for (const cmd of ['npm install', 'git status', 'echo test', 'cat test.txt', 'npm run build', 'ls tests']) expect(isTestCommand(cmd)).toBe(false)
  })

  test('keeps a trend and a tally, and a run of three failures sounds once', async () => {
    let p = tested(undefined, 1, true, 'npm test')
    expect(p).toEqual({ runs: 1, passed: 1, recent: [{ at: 1, ok: true, cmd: 'npm test' }] })
    p = tested(tested(p, 2, false, 'npm test'), 3, false, 'npm test')
    expect(testStreak(p)).toEqual({ ok: false, n: 2 })
    expect(testAlert(p)).toBe(null)
    p = tested(p, 4, false, 'npm test')
    expect(testAlert(p)).toEqual({ name: 'TESTS FAILING ×3', step: 1 })
    expect(testAlert(tested(p, 5, false, 'npm test'))).toBe(null)
    expect(testNote(p)).toBe('failing ×3 · 1/4 passed')
    expect(testsLine(p)).toBe('tests 4 runs · 1 passed · last failed')
    expect(testsLine(undefined)).toBe(null)
    for (let i = 0; i < TEST_TREND + 5; i++) p = tested(p, 10 + i, true, 'npm test')
    expect(p.recent.length).toBe(TEST_TREND)
    expect(testNote(p)).toBe(`passing ×${TEST_TREND} · ${1 + TEST_TREND + 5}/${4 + TEST_TREND + 5} passed`)
  })

  test('a denied suite is not a run, failing ones sound at three, and the pane shows the pulse', async ($, on) => {
    const toasts = quiet(on)
    let outcome: 'pass' | 'fail' | 'deny' = 'fail'
    on('tool.call', async () => (outcome === 'deny' ? { deny: 'no' } : outcome === 'fail' ? { result: { stderr: '1 failed' }, isError: true } : { result: { stdout: 'ok' } }) as never)
    const run = (id: string, command = 'pytest -q') => $.tool.call({ tool: 'Bash', tool_use_id: id, command } as never)
    outcome = 'pass'
    await run('p1')
    outcome = 'fail'
    await run('f1')
    await run('f2', 'npm test')
    outcome = 'deny'
    await run('d1')
    outcome = 'fail'
    // The denied call is Bash's third failure in a row (a run of failures, not of suites); the third
    // failing suite comes after it, and sounds on its own call.
    expect(toasts.filter(t => t.includes('REPEATED FAILURE'))).toEqual(['⚠ REPEATED FAILURE ▸ BASH ×3'])
    expect(toasts.filter(t => t.includes('TESTS FAILING'))).toEqual([])
    await run('f3')
    expect(toasts.filter(t => t.includes('TESTS FAILING'))).toEqual(['⚠ TESTS FAILING ×3'])
    expect(toasts.filter(t => t.includes('REPEATED FAILURE')).length).toBe(1)
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ type: 'Text', text: 'Tests' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /failing ×3 · 1\/4 passed/ })).toBeDefined()
    await ui.unmount()
    expect(await sonar($, 'debrief')).toContain('tests 4 runs · 1 passed · last failed')
  })

  test('a suite failing three times sounds as tests failing where the shell had no run of its own', async ($, on) => {
    const toasts = quiet(on)
    let isOk = false
    on('tool.call', async () => (isOk ? { result: {} } : { result: { stderr: 'x' }, isError: true }) as never)
    const call = (id: string, command: string) => $.tool.call({ tool: 'Bash', tool_use_id: id, command } as never)
    await call('a', 'npm test')
    isOk = true
    await call('b', 'ls')
    isOk = false
    await call('c', 'npm test')
    isOk = true
    await call('d', 'ls')
    isOk = false
    await call('e', 'npm test')
    expect(toasts.filter(t => t.includes('TESTS FAILING'))).toEqual(['⚠ TESTS FAILING ×3'])
  })
})

describe('stalls', () => {
  test('calls are alike by their command, and the usual is the median of their runs', async () => {
    expect(stallKey('Bash', { command: 'npm test -- --ci' })).toBe('npm test')
    expect(stallKey('Bash', { command: 'ls -la' })).toBe('ls')
    expect(stallKey('WebFetch', {})).toBe('WebFetch')
    expect(stallKey('mcp__slack__read_channel', {})).toBe('read_channel')
    expect(usualOf([1, 2])).toBe(null)
    expect(usualOf([10, 30, 20])).toBe(20)
    expect(usualOf([10, 20, 30, 40])).toBe(25)
    expect(stallLine(null)).toBe(STALL_UNKNOWN_MS)
    expect(stallLine(1000)).toBe(STALL_FLOOR_MS)
    expect(stallLine(20_000)).toBe(100_000)
    expect(stallToast('npm test', 240_000, 20_000)).toBe('⏳ STALL ▸ npm test has run 4m 0s, usually 20s')
    expect(stallToast('WebFetch', 300_000, null)).toBe('⏳ STALL ▸ WebFetch has run 5m 0s')
  })

  test('a call past its line is named once, its wait on the person left out', async () => {
    const watch = new StallWatch()
    for (const [i, ms] of [20_000, 18_000, 22_000].entries()) {
      watch.begin(`s${i}`, 'npm test', 0)
      watch.end(`s${i}`, ms, true)
    }
    // A failed run is not part of the usual.
    watch.begin('bad', 'npm test', 0)
    watch.end('bad', 1, false)
    watch.begin('live', 'npm test', 0)
    expect(watch.check(99_000, () => 0)).toEqual([])
    // Waiting on the person for 30 seconds holds the line back.
    expect(watch.check(120_000, () => 30_000)).toEqual([])
    expect(watch.check(120_000, () => 0)).toEqual(['⏳ STALL ▸ npm test has run 2m 0s, usually 20s'])
    expect(watch.check(500_000, () => 0)).toEqual([])
    watch.end('live', 500_000, true)
    watch.begin('new', 'cargo build', 0)
    expect(watch.check(STALL_UNKNOWN_MS - 1, () => 0)).toEqual([])
    expect(watch.check(STALL_UNKNOWN_MS, () => 0)).toEqual(['⏳ STALL ▸ cargo build has run 5m 0s'])
  })

  test('the asks keep how long a call has waited, and whether it was asked', async () => {
    const asks = new PermissionAsks()
    asks.begin('t1', 1000)
    expect(asks.waiting('t1', 4000)).toBe(3000)
    asks.end(5000)
    expect(asks.waiting('t1', 9000)).toBe(4000)
    expect(asks.takeAsked('t1')).toBe(true)
    expect(asks.takeAsked('t1')).toBe(false)
    expect(asks.takeAsked('t2')).toBe(false)
  })
})

describe('replay', () => {
  const line = (id: string, at: number, state: LogLine['state'] = 'ok'): LogLine => ({ id, at, tool: 'BASH', detail: id, state, kind: 'bash' })

  test('the trail keeps changes of level, and reads the level at any moment', async () => {
    let trail = trailed(undefined, 100, 0)
    expect(trail).toEqual([])
    trail = trailed(trailed(trailed(trail, 100, 3), 150, 3), 200, 2)
    expect(trail).toEqual([
      { at: 100, level: 3 },
      { at: 200, level: 2 },
    ])
    expect(threatAt(trail, 50)).toBe(0)
    expect(threatAt(trail, 100)).toBe(3)
    expect(threatAt(trail, 199)).toBe(3)
    expect(threatAt(trail, 500)).toBe(2)
    let long = trailed(undefined, 0, 1)
    for (let i = 1; i < TRAIL_LIMIT + 10; i++) long = trailed(long, i, (i % 2) + 1)
    expect(long.length).toBe(TRAIL_LIMIT)
  })

  test('spikes are a rise in the level or a failure; the strip keeps the cursor in view', async () => {
    const lines = [line('a', 10), line('b', 20), line('c', 30, 'err'), line('d', 40), line('e', 50)]
    const levels = levelsOf(lines, [{ at: 15, level: 3 }])
    expect(levels).toEqual([0, 3, 3, 3, 3])
    expect(spike(lines, levels, 0, 1)).toBe(1)
    expect(spike(lines, levels, 1, 1)).toBe(2)
    expect(spike(lines, levels, 2, 1)).toBe(4)
    expect(spike(lines, levels, 4, -1)).toBe(2)
    expect(spike(lines, levels, 1, -1)).toBe(0)
    expect(stripWindow(5, 2, 10)).toEqual({ from: 0, to: 5 })
    expect(stripWindow(100, 50, 20)).toEqual({ from: 40, to: 60 })
    expect(stripWindow(100, 99, 20)).toEqual({ from: 80, to: 100 })
    expect(clampCursor(9, 5)).toBe(4)
    expect(clampCursor(-2, 5)).toBe(0)
  })

  test('the pane replays the log: steps, jumps to the alert, reads the threat then, and closes', async ($, on) => {
    quiet(on)
    on('tool.call', async () => ({ result: {} }) as never)
    // Apart in time, so the alert's moment falls between the first line and the second.
    await $.tool.call({ tool: 'Read', tool_use_id: 'r1', file_path: '/repo/a.ts' } as never)
    await sleep(5)
    await $.tool.call({ tool: 'Bash', tool_use_id: 'b1', command: 'rm -rf build', description: 'Clean' } as never)
    await sleep(5)
    await $.tool.call({ tool: 'Read', tool_use_id: 'r2', file_path: '/repo/b.ts' } as never)
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    await ui.press({ key: 'replay:open' })
    expect(await ui.find({ type: 'Text', text: 'Replay' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /3\/3$/ })).toBeDefined()
    await ui.press({ key: 'replay:back-spike' })
    expect(await ui.find({ type: 'Text', text: /2\/3$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'High' })).toBeDefined()
    await ui.press({ key: 'replay:back' })
    expect(await ui.find({ type: 'Text', text: /1\/3$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: 'Nominal' })).toBeDefined()
    await ui.press({ key: 'replay:back' })
    expect(await ui.find({ type: 'Text', text: /1\/3$/ })).toBeDefined()
    await ui.press({ key: 'replay:next' })
    expect(await ui.find({ type: 'Text', text: /2\/3$/ })).toBeDefined()
    await ui.press({ key: 'replay:close' })
    expect(await ui.find({ type: 'Text', text: 'Replay' })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: 'Activity' })).toBeDefined()
    await ui.unmount()
  })

  test('/sonar replay opens the pane at the log\'s last line, and says when there is nothing', async ($, on) => {
    quiet(on)
    on('tool.call', async () => ({ result: {} }) as never)
    expect(await sonar($, 'replay')).toMatch(/nothing in the log/)
    await $.tool.call({ tool: 'Read', tool_use_id: 'r1', file_path: '/repo/a.ts' } as never)
    expect(await sonar($, 'replay')).toMatch(/^Sonar Dock replay: step through the log/)
  })
})

describe('guard rules of your own', () => {
  test('reads add, remove and rules, quoted or not, and refuses what it cannot keep', async () => {
    expect(parseRuleCommand('add terraform apply')).toEqual({ kind: 'add', rule: 'terraform apply' })
    expect(parseRuleCommand('add "kubectl delete"')).toEqual({ kind: 'add', rule: 'kubectl delete' })
    expect(parseRuleCommand('ADD /prod-db/i')).toEqual({ kind: 'add', rule: '/prod-db/i' })
    expect(parseRuleCommand('remove 2')).toEqual({ kind: 'remove', target: '2' })
    expect(parseRuleCommand('rm terraform apply')).toEqual({ kind: 'remove', target: 'terraform apply' })
    expect(parseRuleCommand('rules')).toEqual({ kind: 'list' })
    expect(parseRuleCommand('add')).toMatchObject({ kind: 'invalid' })
    expect(parseRuleCommand('add /([/')).toMatchObject({ kind: 'invalid' })
    expect(parseRuleCommand(`add ${'x'.repeat(201)}`)).toMatchObject({ kind: 'invalid' })
    for (const other of ['on', 'off', '', 'address']) expect(parseRuleCommand(other)).toBe(null)
  })

  test('the list is kept without repeats, to its limit, and removed by text or number', async () => {
    expect(rulesOf(['a', 'a', 3, '', 'b'])).toEqual(['a', 'b'])
    expect(rulesOf('a')).toEqual([])
    expect(ruleAdded(['a'], 'A')).toEqual({ rules: ['a'], isNew: false, isFull: false })
    expect(ruleAdded(['a'], 'b')).toEqual({ rules: ['a', 'b'], isNew: true, isFull: false })
    const full = Array.from({ length: GUARD_RULES_LIMIT }, (_, i) => `r${i}`)
    expect(ruleAdded(full, 'new').isFull).toBe(true)
    expect(ruleRemoved(['a', 'b'], '2')).toEqual({ rules: ['a'], removed: 'b' })
    expect(ruleRemoved(['a', 'b'], 'A')).toEqual({ rules: ['b'], removed: 'a' })
    expect(ruleRemoved(['a'], '5').removed).toBe(null)
    expect(rulesReport([])).toMatch(/^No rules of your own/)
    expect(rulesReport(['terraform apply'])).toBe('Your rules (1 rule, each a red alert):\n  1. terraform apply')
  })

  test('a rule matches a command, a file path or a tool, as text or as a regular expression', async () => {
    expect(customMatch('terraform apply', 'cd infra && Terraform Apply -auto-approve')).toBe(true)
    expect(customMatch('/prod-\\d+/', 'psql prod-42')).toBe(true)
    expect(customMatch('/PROD/i', 'deploy prod')).toBe(true)
    expect(customMatch('/PROD/', 'deploy prod')).toBe(false)
    expect(customMatch('x', '')).toBe(false)
    expect(threatOf('Bash', { command: 'terraform apply' }, ['terraform apply'])).toEqual({ name: 'RULE ▸ TERRAFORM APPLY', step: DANGER_STEP })
    expect(threatOf('Edit', { file_path: '/repo/infra/prod.tf' }, ['infra/prod'])).toEqual({ name: 'RULE ▸ INFRA/PROD', step: DANGER_STEP })
    expect(threatOf('mcp__slack__send_message', {}, ['mcp__slack'])).toEqual({ name: 'RULE ▸ MCP__SLACK', step: DANGER_STEP })
    // A built-in red alert keeps its own name; a caution gives way to the person's rule.
    expect(threatOf('Bash', { command: 'rm -rf build' }, ['build'])?.name).toBe('RECURSIVE DELETE')
    expect(threatOf('Bash', { command: 'git push origin main' }, ['git push'])?.name).toBe('RULE ▸ GIT PUSH')
    expect(threatOf('Bash', { command: 'git push origin main' })?.name).toBe('PUSH TO MAIN')
    expect(threatOf('Bash', { command: 'ls' }, ['terraform'])).toBe(null)
  })

  test('/sonar guard add makes a red alert, held for approval with guard on, and is kept in the store', async ($, on) => {
    const toasts = quiet(on)
    on('tool.check', async () => ({ decision: 'allow' }) as never)
    on('tool.call', async () => ({ result: {} }) as never)
    expect(await sonar($, 'guard add "terraform apply"')).toMatch(/^Sonar Dock guard: Added: terraform apply\. It sounds a red alert; \/sonar guard on also holds it/)
    expect(await sonar($, 'guard add terraform apply')).toMatch(/is already a rule/)
    expect(await sonar($, 'guard rules')).toBe('Your rules (1 rule, each a red alert):\n  1. terraform apply')
    await $.tool.call({ tool: 'Bash', tool_use_id: 'tf1', command: 'terraform apply -auto-approve' } as never)
    expect(toasts).toContain('⚠ RED ALERT ▸ RULE ▸ TERRAFORM APPLY DETECTED')
    await sonar($, 'guard on')
    expect(await sonar($, 'guard')).toMatch(/guard: on.*\nYour rules \(1 rule/s)
    expect(await $.tool.check({ tool: 'Bash', input: { command: 'terraform apply' }, tool_use_id: 'tf2', approver: 'person' } as never)).toEqual({ decision: 'ask', reason: 'Sonar Dock guard: RULE ▸ TERRAFORM APPLY', plugin: 'sonar-dock' })
    expect(await sonar($, 'guard remove 1')).toMatch(/^Sonar Dock guard: removed terraform apply\.\nNo rules of your own/)
    expect(await $.tool.check({ tool: 'Bash', input: { command: 'terraform apply' }, tool_use_id: 'tf3', approver: 'person' } as never)).toEqual({ decision: 'allow' })
    expect(await sonar($, 'guard remove nope')).toMatch(/no rule nope/)
  })

  test('rules kept in the store are in force from the next usage reading', async ($, on) => {
    quiet(on, { guard: true, 'guard-rules': ['kubectl delete'] })
    on('tool.check', async () => ({ decision: 'allow' }) as never)
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    await $.session.measure({ context: {}, rateLimits: [], changed: [] } as never)
    expect(((await $.tool.check({ tool: 'Bash', input: { command: 'kubectl delete pod x' }, tool_use_id: 'k1', approver: 'person' } as never)) as { decision: string }).decision).toBe('ask')
  })
})

describe('compare, the sparkline and the export', () => {
  test('a sparkline runs from the lowest to the highest, an unknown a dot', async () => {
    expect(sparkline([1, 2, 3, 4, 5, 6, 7, 8])).toBe('▁▂▃▄▅▆▇█')
    expect(sparkline([2, null, 2])).toBe('█·█')
    expect(sparkline([null])).toBe('·')
  })

  test('history entries keep their churn, and read it back', async () => {
    const stats = { ...INITIAL.stats, ops: 1, churn: { a: 12, d: 3 } }
    const [kept] = historyOf([{ ...entry(), a: 12, d: 3 }])
    expect(kept).toMatchObject({ a: 12, d: 3 })
    expect(historyOf([entry()])[0]).not.toHaveProperty('a')
    expect(stats.churn).toEqual({ a: 12, d: 3 })
  })

  test('compare sets this session beside the last and the week, with how far it is from the average', async () => {
    const current = entry({ id: 'now', at: NOW - HOUR, usd: 3, turns: 10, ops: 100, errors: 2, a: 40, d: 10 })
    const last = entry({ id: 'last', at: NOW - 5 * HOUR, usd: 1, turns: 4, ops: 50, errors: 0, a: 10, d: 0 })
    const older = entry({ id: 'older', at: NOW - 2 * DAY, usd: 3, turns: 6, ops: 70, errors: 1 })
    const ancient = entry({ id: 'ancient', at: NOW - 30 * DAY, usd: 100 })
    const lines = compareLines(current, [ancient, older, last, current], NOW)
    expect(lines[0]).toBe("COMPARE ▸ this session, the last (Dec 09 11:00) and the week's average")
    expect(lines[1]).toMatch(/^ +now +last +week avg \(2\)$/)
    expect(lines.find(l => l.startsWith('cost'))).toMatch(/^cost +\$3\.00 +\$1\.00 +\$2\.00 +▲ 50%$/)
    expect(lines.find(l => l.startsWith('turns'))).toMatch(/^turns +10 +4 +5 +▲ 100%$/)
    expect(lines.find(l => l.startsWith('errors'))).toMatch(/^errors +2 +0 +0\.5 +▲ 300%$/)
    expect(lines.find(l => l.startsWith('lines +'))).toMatch(/^lines \+ +40 +10 +10 +▲ 300%$/)
    expect(compareLines(current, [current], NOW)[0]).toBe('COMPARE ▸ no earlier session to compare with')
  })

  test('/sonar compare reads the history kept', async ($, on) => {
    quiet(on, { history: [entry({ id: 'prev', at: Date.now() - 2 * HOUR })] })
    on('tool.call', async () => ({ result: {} }) as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'r1', file_path: '/repo/a.ts' } as never)
    const text = await sonar($, 'compare')
    expect(text).toMatch(/^COMPARE ▸ this session, the last/)
    expect(text).toMatch(/\nactions +1 +30 +30 +▼ 97%/)
  })

  test('the history exports as CSV and JSON, under a name no file has', async () => {
    const list = [entry({ id: 'a,b', at: Date.UTC(2026, 11, 9, 10), usd: 1.23456, a: 5, d: 1, longest: { tool: 'BASH', ms: 61_000 } }), entry({ id: 'c', usd: null })]
    const csv = historyCsv(list).split('\n')
    expect(csv[0]).toBe('id,started,minutes,turns,actions,edits,files,errors,peak,usd,lines_added,lines_removed,longest_tool,longest_seconds')
    expect(csv[1]).toBe('"a,b",2026-12-09T10:00:00.000Z,60,4,30,5,3,0,nominal,1.2346,5,1,BASH,61')
    expect(csv[2]).toMatch(/^c,.*,nominal,,,,,$/)
    expect(JSON.parse(historyJson(list))[0]).toMatchObject({ id: 'a,b', started: '2026-12-09T10:00:00.000Z', usd: 1.23456 })
    expect(historyFileName(new Date(2026, 11, 9, 14, 5).getTime(), 'csv')).toBe('sonar-history-2026-12-09-1405.csv')
    expect(historyFileName(new Date(2026, 11, 9, 14, 5).getTime(), 'json', 2)).toBe('sonar-history-2026-12-09-1405-2.json')
  })

  test('/sonar history export writes the file in the working directory', async ($, on) => {
    quiet(on, { history: [entry({ at: Date.now() - HOUR })] })
    const written: { path: string; text: string }[] = []
    on('session.cwd', async () => ({ value: '/work/project' }) as never)
    on('fs.write', async (_$, e) => (written.push({ path: e.path, text: e.text }), { value: { isSet: true, version: 1 } }) as never)
    expect(await sonar($, 'history export')).toMatch(/^History saved to \/work\/project\/sonar-history-\d{4}-\d{2}-\d{2}-\d{4}\.csv$/)
    expect(await sonar($, 'history export json')).toMatch(/\.json$/)
    expect(written[0]!.text).toMatch(/^id,started,/)
    expect(JSON.parse(written[1]!.text)).toHaveLength(1)
  })
})

describe('the weekly budget', () => {
  test('sums the week before this session, and words its report and warning', async () => {
    const list = [entry({ id: 'a', at: NOW - DAY, usd: 4 }), entry({ id: 'b', at: NOW - 8 * DAY, usd: 50 }), entry({ id: 'me', at: NOW - HOUR, usd: 9 }), entry({ id: 'c', at: NOW - 2 * DAY, usd: null })]
    expect(weekSpend(list, NOW, 'me', null)).toBe(4)
    expect(weekSpend(list, NOW, null, NOW - HOUR)).toBe(4)
    expect(weekReport(null, 3)).toMatch(/^none set/)
    expect(weekReport(20, 15)).toBe('$15.00 of $20.00 spent in the last seven days (75%).')
    expect(budgetWarning(80, 17, 20, 'WEEK BUDGET')).toBe('⚠ WEEK BUDGET ▸ $17.00 of $20.00 spent (85%)')
    expect(spendOf(3.2, 5, { spent: 12.3, budget: 20 })).toBe('$3.20 of $5.00 · week $12.30 of $20.00')
    expect(debriefLines({ ...INITIAL.stats, ops: 1 }, 3.2, 60_000, null, { week: { spent: 12.3, budget: 20 } }).at(-1)).toBe('peak threat nominal · $3.20 · week $12.30 of $20.00')
  })

  test('/sonar budget week sets, shows and clears it, and a usage reading warns at 80% and at the limit', async ($, on) => {
    const toasts = quiet(on, { history: [entry({ id: 'earlier', at: Date.now() - DAY, usd: 15 })] })
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    expect(await sonar($, 'budget week')).toMatch(/^Sonar Dock weekly budget: none set/)
    expect(await sonar($, 'budget week x')).toMatch(/give an amount above zero/)
    expect(await sonar($, 'budget week 20')).toBe('Sonar Dock weekly budget: $15.00 of $20.00 spent in the last seven days (75%).')
    const measure = (usd: number) => $.session.measure({ context: {}, rateLimits: [], cost: { usd }, changed: [] } as never)
    await measure(0.5)
    expect(toasts.filter(t => t.includes('WEEK'))).toEqual([])
    await measure(2)
    await measure(2.5)
    await measure(5)
    expect(toasts.filter(t => t.includes('WEEK'))).toEqual(['⚠ WEEK BUDGET ▸ $17.00 of $20.00 spent (85%)', '⚠ WEEK BUDGET ▸ $20.00 of $20.00 spent'])
    expect(await sonar($, 'budget')).toMatch(/\nWeekly: \$20\.00 of \$20\.00 spent in the last seven days/)
    expect(await sonar($, 'budget week off')).toBe('Sonar Dock weekly budget cleared.')
  })
})

describe('sound off macOS', () => {
  test('Linux and WSL play through paplay or aplay, Windows through its SoundPlayer, macOS and remote through the engine', async () => {
    expect(playerCommand('linux', '/mods/sonar/sounds/ping.wav')).toEqual(['sh', '-c', 'paplay "$1" 2>/dev/null || aplay -q "$1"', 'sonar-dock', '/mods/sonar/sounds/ping.wav'])
    expect(playerCommand('wsl', '/m/s.wav')?.[0]).toBe('sh')
    expect(playerCommand('windows', "C:\\it's\\ping.wav")).toEqual(['powershell', '-NoProfile', '-NonInteractive', '-Command', "(New-Object Media.SoundPlayer 'C:\\it''s\\ping.wav').PlaySync()"])
    expect(playerCommand('macos', '/m/s.wav')).toBe(null)
    expect(playerCommand('unknown', '/m/s.wav')).toBe(null)
    expect(playerCommand(undefined, '/m/s.wav')).toBe(null)
    expect(playerCommand('linux', '/m/s.wav', true)).toBe(null)
  })

  test('the board plays through the engine until it knows where it runs', async () => {
    const board = new SoundBoard()
    expect(board.command('sounds/ping.wav')).toBe(null)
    board.where = { platform: 'linux', root: '/mods/sonar', isRemote: false }
    expect(board.command('sounds/ping.wav')?.at(-1)).toBe('/mods/sonar/sounds/ping.wav')
    board.where = { platform: 'macos', root: '/mods/sonar', isRemote: false }
    expect(board.command('sounds/ping.wav')).toBe(null)
  })
})
