import type { UiOpenResult } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'

import { budgetLine, budgetOf, budgetReport, budgetWarning, parseBudget, spendOf } from '../hooks/domain/budget'
import { COMPACT_KIND, compactionLine, isCall, ruleWith } from '../hooks/domain/calls'
import { debriefLines } from '../hooks/domain/debrief'
import { FAILURE_STREAK, nextStreak, repeatedFailure } from '../hooks/domain/threat'
import { linesThatFit } from '../hooks/features/pane/sections'
import { BudgetWatch } from '../hooks/runtime/budget'
import { INITIAL } from '../hooks/runtime/state'
import { FailureStreaks } from '../hooks/runtime/streaks'

const PANE = {
  plugin: 'sonar-dock',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'sonar-dock',
  props: { title: 'Sonar Dock', isFocused: false, bodyColumns: 64, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  viewport: { columns: 140, rows: 80 },
} as const

const HISTORY = [{ role: 'user', text: 'hello', toolUses: [] }] as never
const measure = (usd?: number) => ({ context: {}, rateLimits: [], ...(usd === undefined ? {} : { cost: { usd } }), changed: ['cost'] }) as never

describe('the cost budget', () => {
  test('reads an amount as 5, $5 or 4.50, and off, and nothing', async () => {
    expect(parseBudget('5')).toEqual({ kind: 'set', usd: 5 })
    expect(parseBudget('$5')).toEqual({ kind: 'set', usd: 5 })
    expect(parseBudget(' $ 4.50 ')).toEqual({ kind: 'set', usd: 4.5 })
    expect(parseBudget('.5')).toEqual({ kind: 'set', usd: 0.5 })
    expect(parseBudget('2.345')).toEqual({ kind: 'set', usd: 2.35 })
    expect(parseBudget('off')).toEqual({ kind: 'off' })
    expect(parseBudget('OFF')).toEqual({ kind: 'off' })
    expect(parseBudget('')).toEqual({ kind: 'show' })
    for (const bad of ['0', '$0.00', '-3', 'five', '5 dollars', '1e3', '$']) expect(parseBudget(bad)).toEqual({ kind: 'invalid' })
  })

  test('keeps only a positive number from the store', async () => {
    expect(budgetOf(5)).toBe(5)
    for (const stored of [undefined, null, 0, -1, '5', NaN, Infinity]) expect(budgetOf(stored)).toBe(null)
  })

  test('warns at 80% and at the whole budget', async () => {
    expect(budgetLine(3.99, 5)).toBe(0)
    expect(budgetLine(4, 5)).toBe(80)
    expect(budgetLine(4.99, 5)).toBe(80)
    expect(budgetLine(5, 5)).toBe(100)
    expect(budgetWarning(100, 5.12, 5)).toBe('⚠ BUDGET ▸ $5.12 of $5.00 spent')
    expect(budgetWarning(80, 4.1, 5)).toBe('⚠ BUDGET ▸ $4.10 of $5.00 spent (82%)')
  })

  test('warns once per line, and again after the budget grows or is cleared', async () => {
    const watch = new BudgetWatch()
    expect(watch.crossed(1, 5)).toBe(null)
    expect(watch.crossed(4.2, 5)).toBe('⚠ BUDGET ▸ $4.20 of $5.00 spent (84%)')
    expect(watch.crossed(4.6, 5)).toBe(null)
    expect(watch.crossed(5.12, 5)).toBe('⚠ BUDGET ▸ $5.12 of $5.00 spent')
    expect(watch.crossed(6, 5)).toBe(null)
    // A bigger budget puts the spend back under its lines.
    expect(watch.crossed(6, 20)).toBe(null)
    expect(watch.crossed(16, 20)).toContain('(80%)')
    // No budget, or no cost reported, rearms it.
    expect(watch.crossed(30, null)).toBe(null)
    expect(watch.crossed(30, 25)).toBe('⚠ BUDGET ▸ $30.00 of $25.00 spent')
    expect(watch.crossed(null, 25)).toBe(null)
    // A jump past both lines warns once, at the higher.
    const jump = new BudgetWatch()
    expect(jump.crossed(9, 5)).toBe('⚠ BUDGET ▸ $9.00 of $5.00 spent')
    expect(jump.crossed(9.5, 5)).toBe(null)
  })

  test('answers with the budget and the spend, and the debrief shows the cost against it', async () => {
    expect(budgetReport(null, 3.2)).toMatch(/^none set\./)
    expect(budgetReport(5, null)).toBe('$5.00, with no spend reported yet.')
    expect(budgetReport(5, 3.2)).toBe('$3.20 of $5.00 spent (64%).')
    expect(spendOf(3.2, null)).toBe('$3.20')
    expect(spendOf(3.2, 5)).toBe('$3.20 of $5.00')
    const stats = { ...INITIAL.stats, turns: 1, ops: 2 }
    expect(debriefLines(stats, 3.2, 0, 5).at(-1)).toBe('peak threat nominal · $3.20 of $5.00')
    expect(debriefLines(stats, 3.2, 0).at(-1)).toBe('peak threat nominal · $3.20')
  })

  test('/sonar budget sets, shows and clears it, and the measure toasts as the spend crosses', async ($, on) => {
    mock.store(on)
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    const toasts: string[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    const ask = async (args: string) => ((await $.command.run({ command: 'sonar', args } as never)) as { text: string }).text
    const budgetToasts = () => toasts.filter(t => t.includes('BUDGET'))

    expect(await ask('budget')).toBe('Sonar Dock budget: none set. /sonar budget <amount> sets one for the session.')
    expect(await ask('budget abc')).toMatch(/give an amount above zero/)
    await $.session.measure(measure(1))
    expect(await ask('budget $5')).toBe('Sonar Dock budget: $1.00 of $5.00 spent (20%).')
    expect(await ask('budget')).toBe('Sonar Dock budget: $1.00 of $5.00 spent (20%).')

    await $.session.measure(measure(3))
    expect(budgetToasts()).toEqual([])
    await $.session.measure(measure(4.2))
    await $.session.measure(measure(4.4))
    await $.session.measure(measure(5.12))
    await $.session.measure(measure(5.5))
    expect(budgetToasts()).toEqual(['⚠ BUDGET ▸ $4.20 of $5.00 spent (84%)', '⚠ BUDGET ▸ $5.12 of $5.00 spent'])

    expect(await ask('budget off')).toBe('Sonar Dock budget cleared.')
    expect(await ask('budget')).toMatch(/none set/)
    await $.session.measure(measure(9))
    expect(budgetToasts().length).toBe(2)
  })

  test('a budget kept from an earlier session is in force, and the debrief shows it', async ($, on) => {
    mock.store(on, { budget: 2 })
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    const toasts: string[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('tool.call', async () => ({ result: {} }) as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_r', file_path: '/repo/a.ts' } as never)
    await $.session.measure(measure(2.5))
    expect(toasts).toContain('⚠ BUDGET ▸ $2.50 of $2.00 spent')
    const debrief = (await $.command.run({ command: 'sonar', args: 'debrief' } as never)) as { text: string }
    expect(debrief.text).toContain('$2.50 of $2.00')
  })
})

describe('repeated failures', () => {
  test('a run grows on a failure and ends on a success', async () => {
    expect(nextStreak(0, true)).toBe(1)
    expect(nextStreak(2, true)).toBe(3)
    expect(nextStreak(2, false)).toBe(0)
  })

  test('the alert names the tool and the count, once, as the run reaches the line', async () => {
    expect(FAILURE_STREAK).toBe(3)
    expect(repeatedFailure('Bash', 2)).toBe(null)
    expect(repeatedFailure('Bash', 3)).toEqual({ name: 'REPEATED FAILURE ▸ BASH ×3', step: 1 })
    expect(repeatedFailure('Bash', 4)).toBe(null)
    expect(repeatedFailure('mcp__plugin_slack_slack__slack_send_message', 3)?.name).toBe('REPEATED FAILURE ▸ SLACK SEND MESSAGE ×3')
  })

  test('are kept per tool, and a success from that tool resets its run', async () => {
    const streaks = new FailureStreaks()
    expect(streaks.note('Bash', true)).toBe(null)
    expect(streaks.note('Read', true)).toBe(null)
    expect(streaks.note('Bash', true)).toBe(null)
    expect(streaks.note('Read', false)).toBe(null)
    expect(streaks.note('Bash', true)?.name).toBe('REPEATED FAILURE ▸ BASH ×3')
    expect(streaks.note('Bash', true)).toBe(null)
    expect(streaks.note('Bash', false)).toBe(null)
    expect(streaks.note('Bash', true)).toBe(null)
    expect(streaks.note('Bash', true)).toBe(null)
    expect(streaks.note('Bash', true)?.name).toBe('REPEATED FAILURE ▸ BASH ×3')
  })

  test('three failed calls in a row raise the threat one level, set the alert and toast; a success in between does not', async ($, on) => {
    const toasts: string[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    let fail = true
    on('tool.call', { tool: 'Bash' }, async () => (fail ? { deny: 'nope' } : { result: {} }) as never)
    const bash = (id: string) => $.tool.call({ tool: 'Bash', tool_use_id: id, command: 'npm test', description: 'Run the tests' } as never)
    const repeats = () => toasts.filter(t => t.includes('REPEATED'))

    await bash('toolu_1')
    await bash('toolu_2')
    fail = false
    await bash('toolu_3')
    fail = true
    await bash('toolu_4')
    await bash('toolu_5')
    expect(repeats()).toEqual([])
    const calm = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await calm.find({ type: 'Text', text: /repeated failure/ })).toBeUndefined()
    await calm.unmount()

    await bash('toolu_6')
    expect(repeats()).toEqual(['⚠ REPEATED FAILURE ▸ BASH ×3'])
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ type: 'Text', text: /repeated failure ▸ bash ×3/ })).toBeDefined()
    await ui.unmount()
    await bash('toolu_7')
    expect(repeats().length).toBe(1)
  })
})

describe('the compaction marker', () => {
  test('is a log line of its own kind, and not a call', async () => {
    const line = compactionLine(1000)
    expect(line).toMatchObject({ tool: 'SYS', detail: 'context compacted', kind: COMPACT_KIND, state: 'ok', at: 1000 })
    expect(isCall(line)).toBe(false)
    expect(isCall({ kind: 'bash' })).toBe(true)
    expect(isCall({})).toBe(true)
  })

  test('draws as a rule with its words, to the width', async () => {
    expect(ruleWith('context compacted', 40)).toBe('── context compacted ───────────────────')
    expect(ruleWith('context compacted', 40).length).toBe(40)
    expect(ruleWith('context compacted', 5)).toBe('── context compacted ')
  })

  test('takes a row in the log like any line', async () => {
    const list = [compactionLine(1), { id: 'a', at: 2, tool: 'BASH', detail: 'npm test', state: 'ok' as const, kind: 'bash' }]
    expect(linesThatFit(list, 5, 60).length).toBe(2)
  })

  test('compacting leaves the rule in the feed, with no call counted, and not for a veto', async ($, on) => {
    let skip: string | undefined
    on('session.compact', async () => (skip === undefined ? { messages: HISTORY } : { skip }) as never)
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('tool.call', async () => ({ result: {} }) as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_r', file_path: '/repo/a.ts' } as never)
    const quiet = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await quiet.find({ type: 'Text', text: /context compacted/ })).toBeUndefined()
    await quiet.unmount()

    skip = 'off'
    await $.session.compact({ trigger: 'manual', messages: HISTORY })
    skip = undefined
    const vetoed = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await vetoed.find({ type: 'Text', text: /context compacted/ })).toBeUndefined()
    await vetoed.unmount()

    await $.session.compact({ trigger: 'manual', messages: HISTORY })
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ type: 'Text', text: /── context compacted ─+/ })).toBeDefined()
    // Totals draw the count and its word apart: the rule is not an action.
    expect(await ui.find({ type: 'Text', text: /^ action$/ })).toBeDefined()
    await ui.unmount()
  })
})
