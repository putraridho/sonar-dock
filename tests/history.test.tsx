import type { UiOpenResult } from 'claude-code'
import type { On } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { COSTLY_FLOOR_USD, COSTLY_LIMIT, clip, costed, promptOf, turnCost } from '../hooks/domain/costly'
import { debriefLines } from '../hooks/domain/debrief'
import { CONTEXT_TARGET, COMPACTION_DROP, compactNote, compactToast, growthPerTurn, nextPoints, targetOf, turnsLeft } from '../hooks/domain/forecast'
import { HISTORY_LIMIT, entryLine, entryOf, historyLines, historyOf, isActive, upserted, weekLine } from '../hooks/domain/history'
import type { SessionEntry } from '../hooks/domain/history'
import { gaugesOf, inspected } from '../hooks/features/pane/sections'
import { ContextForecast } from '../hooks/runtime/forecast'
import { INITIAL } from '../hooks/runtime/state'

declare const setTimeout: (run: () => void, ms: number) => unknown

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
const near = (actual: number | null, want: number) => expect(Math.abs((actual ?? Infinity) - want)).toBeLessThan(1e-9)

// A store in memory that keeps versions, as the engine's does: a write under a stale version is
// refused, and `rivals` writes by another session are let in first.
function memoryStore(on: On, start: Record<string, unknown> = {}, rivals = 0) {
  const data = new Map<string, unknown>(Object.entries(start))
  const versions = new Map<string, number>()
  let left = rivals
  on('store.get', async (_$, e) => ({ value: data.get(e.key), version: versions.get(e.key) ?? 0 }) as never)
  on('store.set', async (_$, e) => {
    if (left > 0 && e.ifVersion !== undefined) {
      left--
      versions.set(e.key, (versions.get(e.key) ?? 0) + 1)
    }
    const held = versions.get(e.key) ?? 0
    if (e.ifVersion !== undefined && e.ifVersion !== held) return { value: { isSet: false, version: held } } as never
    data.set(e.key, e.value)
    versions.set(e.key, held + 1)
    return { value: e.ifVersion === undefined ? undefined : { isSet: true, version: held + 1 } } as never
  })
  return data
}

const entry = (over: Partial<SessionEntry> = {}): SessionEntry => ({ id: 's1', at: NOW - 2 * HOUR, ms: HOUR, turns: 4, ops: 30, edits: 5, files: 3, errors: 0, peak: 0, usd: 1.5, ...over })

describe('the session history', () => {
  test('an entry is the session in figures, with its longest call if it had one', async () => {
    const stats = { ...INITIAL.stats, turns: 14, ops: 212, edits: 40, errors: 2, files: ['a', 'b'], peak: 2, slow: [{ at: 1, tool: 'BASH', detail: 'npm test', ms: 134_000 }] }
    expect(entryOf(stats, 's1', 1000, 61_000, 3.4)).toEqual({ id: 's1', at: 1000, ms: 60_000, turns: 14, ops: 212, edits: 40, files: 2, errors: 2, peak: 2, usd: 3.4, longest: { tool: 'BASH', ms: 134_000 } })
    expect(entryOf(INITIAL.stats, 's1', 1000, 500, null)).toEqual({ id: 's1', at: 1000, ms: 0, turns: 0, ops: 0, edits: 0, files: 0, errors: 0, peak: 0, usd: null })
    expect(isActive(stats)).toBe(true)
    expect(isActive(INITIAL.stats)).toBe(false)
    expect(isActive({ ...INITIAL.stats, turns: 1 })).toBe(true)
  })

  test('adds a session, replaces it by id or start, and drops the oldest past the limit', async () => {
    const a = entry({ id: 'a', at: 1000 })
    const b = entry({ id: 'b', at: 2000 })
    expect(upserted([], a)).toEqual([a])
    expect(upserted([b], a).map(e => e.id)).toEqual(['a', 'b'])
    // The same id again: refreshed, not duplicated.
    expect(upserted([a, b], { ...a, turns: 9 })).toEqual([{ ...a, turns: 9 }, b])
    // The same start under another id (a /clear keeps the watch going) is the same session.
    expect(upserted([a, b], { ...a, id: 'a2', turns: 9 }).map(e => e.id)).toEqual(['a2', 'b'])
    let list: SessionEntry[] = []
    for (let i = 0; i < HISTORY_LIMIT + 7; i++) list = upserted(list, entry({ id: `s${i}`, at: 10_000 + i }))
    expect(list.length).toBe(HISTORY_LIMIT)
    expect(list[0]!.id).toBe('s7')
    expect(list.at(-1)!.id).toBe(`s${HISTORY_LIMIT + 6}`)
    // A session older than everything kept does not push out a newer one.
    expect(upserted(list, entry({ id: 'old', at: 5 })).some(e => e.id === 'old')).toBe(false)
  })

  test('reads the store defensively: what is not an entry is left out, oldest first', async () => {
    expect(historyOf(undefined)).toEqual([])
    expect(historyOf('nope')).toEqual([])
    const good = entry({ id: 'g', at: 5 })
    const read = historyOf([{ ...entry({ id: 'late', at: 9 }), longest: { tool: 'BASH', ms: 5000 } }, null, 3, { id: 'x' }, { id: 7, at: 1 }, good, { id: 'bare', at: 7, usd: 'free' }])
    expect(read.map(e => e.id)).toEqual(['g', 'bare', 'late'])
    expect(read[1]).toEqual({ id: 'bare', at: 7, ms: 0, turns: 0, ops: 0, edits: 0, files: 0, errors: 0, peak: 0, usd: null })
    expect(read[2]!.longest).toEqual({ tool: 'BASH', ms: 5000 })
  })

  test('one line per session: when, how long, turns, actions, cost, peak', async () => {
    const at = new Date(2026, 11, 9, 14, 5).getTime()
    expect(entryLine(entry({ at, ms: 72 * 60_000, turns: 14, ops: 212, usd: 3.4, peak: 3 }))).toBe('Dec 09 14:05 · 1h 12m · 14 turns · 212 actions · $3.40 · peak high')
    expect(entryLine(entry({ at, ms: 47 * 60_000, turns: 1, ops: 1, usd: null }))).toBe('Dec 09 14:05 · 47m · 1 turn · 1 action · peak nominal')
  })

  test('the week sums the last seven days, and says so when there are none', async () => {
    const list = [entry({ id: 'old', at: NOW - 8 * DAY, usd: 9 }), entry({ id: 'a', at: NOW - 3 * DAY, ms: HOUR, turns: 4, usd: 1.5 }), entry({ id: 'b', at: NOW - HOUR, ms: 90 * 60_000, turns: 6, usd: 2.25 })]
    expect(weekLine(list, NOW)).toBe('This week: 2 sessions · 2h 30m · 10 turns · $3.75')
    expect(weekLine([entry({ usd: null })], NOW)).toBe('This week: 1 session · 1h 00m · 4 turns')
    expect(weekLine([list[0]!], NOW)).toBe('This week: no sessions')
  })

  test('the list reads newest first, ends with the week, and folds the older ones past the shown few', async () => {
    expect(historyLines([], NOW)[0]).toBe('HISTORY ▸ no sessions yet')
    const a = entry({ id: 'a', at: new Date(2026, 11, 8, 9, 0).getTime() })
    const b = entry({ id: 'b', at: new Date(2026, 11, 9, 14, 5).getTime() })
    const lines = historyLines([a, b], NOW)
    expect(lines.length).toBe(5)
    expect(lines[0]).toBe('HISTORY ▸ 2 sessions')
    expect(lines[1]).toMatch(/^Dec 09 14:05 · /)
    expect(lines[2]).toMatch(/^Dec 08 09:00 · /)
    expect(lines[3]).toMatch(/^This week: 2 sessions · /)
    // Two sessions with a cost: a sparkline of it, oldest first (both the same here, so both full).
    expect(lines[4]).toBe('Cost ██ oldest to newest')
    const many = Array.from({ length: 14 }, (_, i) => entry({ id: `s${i}`, at: NOW - i * HOUR }))
    const long = historyLines(many, NOW)
    expect(long.length).toBe(1 + 10 + 1 + 1 + 1)
    expect(long.at(-3)).toBe('+ 4 older')
    expect(long.at(-2)).toMatch(/^This week: 14 sessions/)
    expect(long.at(-1)).toMatch(/^Cost [▁-█]{10} oldest to newest$/)
    // Without two costs there is no sparkline.
    expect(historyLines([a, entry({ id: 'c', usd: null })], NOW).some(l => l.startsWith('Cost'))).toBe(false)
  })
})

describe('/sonar history and the kept sessions', () => {
  const ask = ($: { command: { run: (c: never) => Promise<unknown> } }, args: string) => $.command.run({ command: 'sonar', args } as never).then(r => (r as { text: string }).text)
  const turn = (id: string) => ({ answer: 'done', durationMs: 5000, isAborted: false, turnId: id, reason: 'answer' }) as never

  test('lists the kept sessions, newest first, with the week at the end', async ($, on) => {
    const at = new Date(2026, 11, 9, 9, 30).getTime()
    memoryStore(on, { history: [entry({ id: 'old', at: at - 20 * DAY }), entry({ id: 'new', at, ms: 72 * 60_000, turns: 14, ops: 212, usd: 3.4, peak: 2 })] })
    on('command.run', async () => ({ text: 'engine' }))
    const text = await ask($, 'history')
    const lines = text.split('\n')
    expect(lines[0]).toBe('HISTORY ▸ 2 sessions')
    expect(lines[1]).toBe('Dec 09 09:30 · 1h 12m · 14 turns · 212 actions · $3.40 · peak elevated')
    expect(lines[2]).toMatch(/^Nov 19 09:30 · /)
    expect(lines.at(-2)).toMatch(/^This week: /)
    // $1.50 then $3.40: low, then high.
    expect(lines.at(-1)).toBe('Cost ▁█ oldest to newest')
  })

  test('with nothing kept it says so, and a session in progress is listed before it ends', async ($, on) => {
    memoryStore(on)
    on('command.run', async () => ({ text: 'engine' }))
    on('tool.call', async () => ({ result: {} }) as never)
    expect(await ask($, 'history')).toMatch(/^HISTORY ▸ no sessions yet/)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_r', file_path: '/repo/a.ts' } as never)
    const text = await ask($, 'history')
    expect(text).toMatch(/^HISTORY ▸ 1 session\n.* · 0 turns · 1 action · peak nominal\nThis week: 1 session · /)
  })

  test('a turn that completes saves the session, and the next refreshes it, never duplicating', async ($, on) => {
    const kept = memoryStore(on)
    on('turn.complete', async () => ({ text: '' }) as never)
    on('prompt.submit', async (_$, e) => ({ text: e.text }) as never)
    on('tool.call', async () => ({ result: {} }) as never)
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 1.25 } } }) as never)
    await $.prompt.submit({ text: 'first', origin: { kind: 'composer' } } as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_1', file_path: '/repo/a.ts' } as never)
    await $.turn.complete(turn('t1'))
    const first = historyOf(kept.get('history'))
    expect(first.length).toBe(1)
    expect(first[0]).toMatchObject({ turns: 1, ops: 1, usd: 1.25, peak: 0 })
    expect(first[0]!.id).not.toBe('')

    await $.prompt.submit({ text: 'second', origin: { kind: 'composer' } } as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_2', file_path: '/repo/b.ts' } as never)
    await $.turn.complete(turn('t2'))
    const second = historyOf(kept.get('history'))
    expect(second.length).toBe(1)
    expect(second[0]).toMatchObject({ id: first[0]!.id, at: first[0]!.at, turns: 2, ops: 2 })
  })

  test('the session ending saves it under its id, and an idle session leaves nothing', async ($, on) => {
    const kept = memoryStore(on)
    on('session.end', async (_$, e) => ({ sessionId: e.sessionId }))
    on('tool.call', async () => ({ result: {} }) as never)
    const end = { reason: 'prompt_input_exit', sessionId: 'sess-42', resume: { id: 'sess-42' } } as never
    await $.session.end(end)
    expect(kept.get('history')).toBeUndefined()
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_r', file_path: '/repo/a.ts' } as never)
    await $.session.end(end)
    const saved = historyOf(kept.get('history'))
    expect(saved.map(e => e.id)).toEqual(['sess-42'])
    expect(saved[0]).toMatchObject({ ops: 1 })
    // A turn after it, on the same session, refreshes the one entry.
    await $.session.end(end)
    expect(historyOf(kept.get('history')).length).toBe(1)
  })

  test('another session writing in between is not overwritten: the entry is read again and added', async ($, on) => {
    const rival = entry({ id: 'rival', at: 5 })
    const kept = memoryStore(on, { history: [rival] }, 2)
    on('session.end', async (_$, e) => ({ sessionId: e.sessionId }))
    on('tool.call', async () => ({ result: {} }) as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_r', file_path: '/repo/a.ts' } as never)
    await $.session.end({ reason: 'other', sessionId: 'mine', resume: { id: 'mine' } } as never)
    expect(historyOf(kept.get('history')).map(e => e.id)).toEqual(['rival', 'mine'])
  })

  test('a store that will not answer does not stop the turn', async ($, on) => {
    on('store.get', async () => {
      throw new Error('locked')
    })
    on('turn.complete', async () => ({ text: '' }) as never)
    on('tool.call', async () => ({ result: {} }) as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_r', file_path: '/repo/a.ts' } as never)
    await expect($.turn.complete(turn('t1'))).resolves.toBeDefined()
  })
})

describe('the context forecast maths', () => {
  test('growth is the mean of the recent rises, and none while the context holds still', async () => {
    expect(growthPerTurn([])).toBe(null)
    expect(growthPerTurn([40])).toBe(null)
    expect(growthPerTurn([40, 50, 60])).toBe(10)
    expect(growthPerTurn([40, 44, 46])).toBe(3)
    // A turn that shrank the context counts as none, not as a negative.
    near(growthPerTurn([40, 50, 48, 58]), 20 / 3)
    expect(growthPerTurn([40, 40.2, 40.4])).toBe(null)
    expect(growthPerTurn([60, 50])).toBe(null)
  })

  test('the points keep the recent turns, and a big drop starts them over', async () => {
    let points: number[] = []
    for (const p of [10, 20, 30, 40, 50, 60, 70]) points = nextPoints(points, p)
    expect(points).toEqual([20, 30, 40, 50, 60, 70])
    expect(nextPoints(points, 70 - COMPACTION_DROP + 1)).toEqual([...points.slice(1), 61])
    expect(nextPoints(points, 70 - COMPACTION_DROP)).toEqual([60])
    expect(nextPoints([], 33)).toEqual([33])
  })

  test('turns left count to the target, rounded up; none without growth; zero once there', async () => {
    expect(turnsLeft(60, 10, 95)).toBe(4)
    expect(turnsLeft(61, 10, 95)).toBe(4)
    expect(turnsLeft(86, 10, 95)).toBe(1)
    expect(turnsLeft(95, 10, 95)).toBe(0)
    expect(turnsLeft(97, null, 95)).toBe(0)
    expect(turnsLeft(60, null, 95)).toBe(null)
  })

  test('the target is the compaction threshold over the window, else 95', async () => {
    expect(targetOf(undefined, 200_000)).toBe(CONTEXT_TARGET)
    expect(targetOf(167_000, undefined)).toBe(CONTEXT_TARGET)
    expect(targetOf(0, 200_000)).toBe(CONTEXT_TARGET)
    near(targetOf(167_000, 200_000), 83.5)
    expect(targetOf(10_000, 200_000)).toBe(50)
    expect(targetOf(250_000, 200_000)).toBe(100)
  })

  test('the gauge note and the toast read in turns, and the note waits until it is near', async () => {
    expect(compactNote(4)).toBe('compact ~4 turns')
    expect(compactNote(1)).toBe('compact ~1 turn')
    expect(compactNote(0)).toBe('compact now')
    expect(compactNote(21)).toBe('')
    expect(compactNote(null)).toBe('')
    expect(compactToast(2)).toBe('Context ~2 turns from compaction')
    expect(compactToast(1)).toBe('Context ~1 turn from compaction')
    expect(compactToast(0)).toBe('Context at the compaction line')
  })

  test('the Context gauge carries the forecast, in amber, in place of the cost', async () => {
    const res = { limits: [], contextPercent: 70, costUsd: 1.5 }
    expect(gaugesOf(res, 0)).toEqual([{ name: 'Context', pct: 70, note: '$1.50' }])
    expect(gaugesOf(res, 0, () => null, 3)).toEqual([{ name: 'Context', pct: 70, note: 'compact ~3 turns', isForecast: true }])
    expect(gaugesOf(res, 0, () => null, 40)[0]!.note).toBe('$1.50')
  })
})

describe('the context forecast', () => {
  test('forecasts from the recent turns, warns once within two, and rearms after a compaction', async () => {
    const f = new ContextForecast()
    expect(f.turnsLeft(50)).toBe(null)
    for (const p of [40, 50, 60]) f.note(p)
    expect(f.turnsLeft(60)).toBe(4)
    expect(f.soon(60)).toBe(null)
    f.note(70)
    expect(f.soon(70)).toBe(null)
    f.note(80)
    expect(f.turnsLeft(80)).toBe(2)
    expect(f.soon(80)).toBe(2)
    // Once only.
    expect(f.soon(80)).toBe(null)
    f.note(90)
    expect(f.soon(90)).toBe(null)
    // A compaction: the pace is forgotten, and the warning rearmed.
    f.reset()
    expect(f.turnsLeft(30)).toBe(null)
    for (const p of [30, 50, 70, 85]) f.note(p)
    expect(f.soon(85)).toBe(1)
  })

  test('a drop in the percent is a compaction without being told', async () => {
    const f = new ContextForecast()
    for (const p of [40, 55, 70, 85]) f.note(p)
    expect(f.soon(85)).toBe(1)
    f.note(20)
    expect(f.turnsLeft(20)).toBe(null)
    for (const p of [35, 50, 65, 80]) f.note(p)
    expect(f.soon(80)).toBe(1)
  })

  test('a reading it lacks changes nothing, and the target moves the line', async () => {
    const f = new ContextForecast()
    f.note(null)
    expect(f.turnsLeft(null)).toBe(null)
    expect(f.hasTarget).toBe(false)
    f.setTarget(160_000, 200_000)
    expect(f.hasTarget).toBe(true)
    for (const p of [40, 50, 60]) f.note(p)
    expect(f.turnsLeft(60)).toBe(2)
  })

  test('far from the line it says no more than that it grows', async () => {
    const f = new ContextForecast()
    for (const p of [10, 11, 12]) f.note(p)
    expect(f.turnsLeft(12)).toBe(83)
    expect(compactNote(f.turnsLeft(12))).toBe('')
  })
})

describe('the costliest turns', () => {
  const turn = (usd: number, at = usd * 1000, prompt = `p${usd}`) => ({ at, usd, prompt, ops: 3 })

  test('a turn costs the spend less what it started at, and a cent-ish floor keeps free ones out', async () => {
    near(turnCost(3.5, 2.66), 0.84)
    expect(turnCost(null, 1)).toBe(null)
    expect(turnCost(1, null)).toBe(null)
    expect(turnCost(2, 2)).toBe(null)
    expect(turnCost(1.001, 1)).toBe(null)
    near(turnCost(1 + COSTLY_FLOOR_USD, 1), COSTLY_FLOOR_USD)
    // A reset ledger (a smaller spend than at the start) is nothing.
    expect(turnCost(1, 5)).toBe(null)
  })

  test('keeps the costliest first, ties in order, and drops the cheapest past the limit', async () => {
    let list = costed([], turn(0.5))
    list = costed(list, turn(0.9))
    list = costed(list, turn(0.5, 9999, 'again'))
    expect(list.map(t => t.prompt)).toEqual(['p0.9', 'p0.5', 'again'])
    for (let i = 0; i < COSTLY_LIMIT + 3; i++) list = costed(list, turn(2 + i / 10))
    expect(list.length).toBe(COSTLY_LIMIT)
    near(list[0]!.usd, 2 + (COSTLY_LIMIT + 2) / 10)
    expect(list.some(t => t.prompt === 'p0.9')).toBe(false)
    expect(costed(list, turn(0.1))).toEqual(list)
  })

  test('a turn recorded again replaces itself', async () => {
    const list = costed(costed([], turn(0.5, 100)), turn(0.7, 100))
    expect(list).toEqual([turn(0.7, 100)])
  })

  test('the prompt is the turn\'s own line in the log, cut short, or nothing', async () => {
    const lines = [
      { kind: 'prompt', at: 100, detail: 'refactor the parser' },
      { kind: 'bash', at: 100, detail: 'npm test' },
      { kind: 'prompt', at: 200, detail: 'x'.repeat(200) },
    ]
    expect(promptOf(lines, 100)).toBe('refactor the parser')
    expect(promptOf(lines, 200).length).toBe(80)
    expect(promptOf(lines, 200).endsWith('…')).toBe(true)
    expect(promptOf(lines, 300)).toBe('')
    expect(clip('abc', 3)).toBe('abc')
    expect(clip('abcd', 3)).toBe('ab…')
  })

  test('the list reads costliest first with cost, prompt and calls; old stats have none', async () => {
    const stats = { ...INITIAL.stats, costly: [{ at: 5000, usd: 0.84, prompt: 'refactor the parser', ops: 12 }, { at: 9000, usd: 0.2, prompt: '', ops: 1 }] }
    expect(inspected(stats, 'costly').rows).toEqual([
      { time: 5000, usd: 0.84, text: 'refactor the parser', reason: '12 ops' },
      { time: 9000, usd: 0.2, text: '(no prompt of yours)', reason: '1 op' },
    ])
    expect(inspected(INITIAL.stats, 'costly').rows).toEqual([])
  })

  test('the debrief names the priciest turn after the longest call, with its prompt cut short', async () => {
    const stats = {
      ...INITIAL.stats,
      turns: 2,
      ops: 4,
      kinds: { bash: 4 },
      slow: [{ at: 1, tool: 'BASH', detail: 'npm test', ms: 134_000 }],
      costly: [{ at: 5000, usd: 0.84, prompt: 'refactor the parser', ops: 12 }],
    }
    expect(debriefLines(stats, 3.2, 60_000)).toEqual(['DEBRIEF ▸ 1m on watch', '2 turns · 4 actions · 0 edits · 0 files touched', 'shell 4', 'longest 2m 14s ▸ BASH npm test', 'priciest turn $0.84 ▸ "refactor the parser"', 'peak threat nominal · $3.20'])
    const long = { ...stats, costly: [{ at: 1, usd: 12, prompt: 'rewrite every module in the repository so that it uses the new logging scheme', ops: 90 }] }
    expect(debriefLines(long, null, 0).find(l => l.startsWith('priciest'))).toBe('priciest turn $12.00 ▸ "rewrite every module in the repository …"')
    expect(debriefLines({ ...stats, costly: [{ at: 1, usd: 0.3, prompt: '', ops: 1 }] }, null, 0).find(l => l.startsWith('priciest'))).toBe('priciest turn $0.30')
    expect(debriefLines({ ...stats, costly: undefined }, null, 0).some(l => l.startsWith('priciest'))).toBe(false)
  })
})

describe('the engine records costly turns and forecasts the context', () => {
  const finished = (id: string) => ({ answer: 'done', durationMs: 5000, isAborted: false, turnId: id, reason: 'answer' }) as never
  const sleep = () => new Promise<void>(resolve => void setTimeout(resolve, 3))

  test('a turn that spent money lands in the stats with its prompt, and the totals open the list', async ($, on) => {
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('turn.complete', async () => ({ text: '' }) as never)
    on('prompt.submit', async (_$, e) => ({ text: e.text }) as never)
    on('tool.call', async () => ({ result: {} }) as never)
    memoryStore(on)
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    let spent = 2
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: spent } } }) as never)
    // The measure after the prompt's start is what the turn's cost is counted from.
    await $.session.measure({ context: {}, rateLimits: [], cost: { usd: spent }, changed: ['cost'] } as never)
    await $.prompt.submit({ text: 'refactor the parser', origin: { kind: 'composer' } } as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_a', file_path: '/repo/a.ts' } as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_b', file_path: '/repo/b.ts' } as never)
    spent = 2.84
    await $.turn.complete(finished('t1'))

    await sleep()
    await $.session.measure({ context: {}, rateLimits: [], cost: { usd: spent }, changed: ['cost'] } as never)
    await $.prompt.submit({ text: 'what time is it', origin: { kind: 'composer' } } as never)
    spent = 2.844
    await $.turn.complete(finished('t2'))

    await $.session.measure({ context: {}, rateLimits: [], cost: { usd: spent }, changed: ['cost'] } as never)
    await sleep()
    await $.prompt.submit({ text: 'add tests', origin: { kind: 'composer' } } as never)
    spent = 3.1
    await $.turn.complete(finished('t3'))

    const pane = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await pane.find({ key: 'total:costly' })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^\$0\.84$/ })).toBeUndefined()
    await pane.press({ key: 'total:costly' })
    // The costliest first; the cheap turn between them is under the floor and absent. (The activity
    // log holds every prompt, so a prompt's own text says nothing of the list.)
    expect(await pane.find({ type: 'Text', text: /^\$0\.84$/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /^\$0\.26$/ })).toBeDefined()
    expect(await pane.find({ type: 'Text', text: /2 ops/ })).toBeDefined()
    await pane.unmount()
  })

  test('a turn with no known start cost, or a subagent\'s turn, records nothing', async ($, on) => {
    on('turn.complete', async () => ({ text: '' }) as never)
    on('prompt.submit', async (_$, e) => ({ text: e.text }) as never)
    on('tool.call', async () => ({ result: {} }) as never)
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [], cost: { usd: 9 } } }) as never)
    // No measure has come, so the cost at the start is unknown.
    await $.prompt.submit({ text: 'unmeasured', origin: { kind: 'composer' } } as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_a', file_path: '/repo/a.ts' } as never)
    await $.turn.complete(finished('t1'))
    await $.turn.complete({ answer: '', durationMs: 5000, isAborted: false, turnId: 'sub', reason: 'answer', agentId: 'agent-1' } as never)
    const pane = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await pane.find({ key: 'total:costly' })).toBeUndefined()
    await pane.unmount()
  })

  test('the context forecast toasts once at two turns, and again only after a compaction', async ($, on) => {
    const toasts: string[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('turn.complete', async () => ({ text: '' }) as never)
    on('prompt.submit', async (_$, e) => ({ text: e.text }) as never)
    memoryStore(on)
    on('session.compact', async () => ({ messages: [{ role: 'user', text: 'hello', toolUses: [] }] }) as never)
    let percent = 40
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, percent }, rateLimits: [] } }) as never)
    let n = 0
    const finish = async (p: number) => {
      percent = p
      await $.prompt.submit({ text: `prompt ${++n}`, origin: { kind: 'composer' } } as never)
      await $.turn.complete(finished(`t${n}`))
    }
    const forecasts = () => toasts.filter(t => t.startsWith('Context ~'))

    for (const p of [40, 50, 60, 70]) await finish(p)
    expect(forecasts()).toEqual([])
    await finish(80)
    expect(forecasts()).toEqual(['Context ~2 turns from compaction'])
    await finish(90)
    expect(forecasts().length).toBe(1)

    // Compacted: the session's hook starts the forecast over; it warns again as it fills again.
    await $.session.compact({ trigger: 'manual', messages: [{ role: 'user', text: 'hello', toolUses: [] }] } as never)
    for (const p of [20, 30, 40, 50, 60, 70]) await finish(p)
    expect(forecasts().length).toBe(1)
    await finish(80)
    expect(forecasts()).toEqual(['Context ~2 turns from compaction', 'Context ~2 turns from compaction'])
  })

  test('the Context gauge in the pane says how many turns remain', async ($, on) => {
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('turn.complete', async () => ({ text: '' }) as never)
    on('prompt.submit', async (_$, e) => ({ text: e.text }) as never)
    memoryStore(on)
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    let percent = 40
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000, percent }, rateLimits: [] } }) as never)
    let n = 0
    for (const p of [40, 50, 60]) {
      percent = p
      await $.prompt.submit({ text: `prompt ${++n}`, origin: { kind: 'composer' } } as never)
      await $.turn.complete(finished(`t${n}`))
    }
    await $.session.measure({ context: { percent }, rateLimits: [], changed: ['context'] } as never)
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ type: 'Text', text: /compact ~4 turns/ })).toBeDefined()
    await ui.unmount()
  })
})
