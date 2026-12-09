import type { UiOpenResult } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { debriefFileName, debriefLines, debriefMarkdown } from '../hooks/domain/debrief'
import { SLOW_FLOOR_MS, SLOW_LIMIT, slowed } from '../hooks/domain/slow'
import { inspected } from '../hooks/features/pane/sections'
import { PermissionAsks } from '../hooks/runtime/asks'
import { INITIAL } from '../hooks/runtime/state'

declare const setTimeout: (run: () => void, ms: number) => unknown

const SEC = 1000
const call = (ms: number, detail = `call ${ms}`) => ({ at: 1000, tool: 'BASH', detail, ms })
const PANE = {
  plugin: 'sonar-dock',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'sonar-dock',
  props: { title: 'Sonar Dock', isFocused: false, bodyColumns: 64, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  viewport: { columns: 140, rows: 80 },
} as const

describe('the slowest calls', () => {
  test('keeps the longest first, ties in order, and drops the shortest past the limit', async () => {
    let slow = slowed([], call(5 * SEC, 'five'))
    slow = slowed(slow, call(9 * SEC, 'nine'))
    slow = slowed(slow, call(5 * SEC, 'five again'))
    expect(slow.map(m => m.detail)).toEqual(['nine', 'five', 'five again'])
    for (let i = 0; i < SLOW_LIMIT + 5; i++) slow = slowed(slow, call((20 + i) * SEC))
    expect(slow.length).toBe(SLOW_LIMIT)
    expect(slow[0]!.ms).toBe((20 + SLOW_LIMIT + 4) * SEC)
    expect(slow.some(m => m.detail === 'nine')).toBe(false)
    // A call shorter than everything kept does not enter a full list.
    expect(slowed(slow, call(6 * SEC))).toEqual(slow)
  })

  test('a call under the floor is not slow', async () => {
    expect(slowed([], call(SLOW_FLOOR_MS - 1))).toEqual([])
    expect(slowed([], call(SLOW_FLOOR_MS)).length).toBe(1)
  })

  test('the slowest list reads longest first, with duration, tag and detail', async () => {
    const stats = { ...INITIAL.stats, slow: [call(134 * SEC, 'npm test'), call(3 * SEC, 'ls')] }
    expect(inspected(stats, 'slow').rows).toEqual([
      { ms: 134 * SEC, tool: 'BASH', text: 'npm test' },
      { ms: 3 * SEC, tool: 'BASH', text: 'ls' },
    ])
    expect(inspected(INITIAL.stats, 'slow').rows).toEqual([])
  })

  test('a call that takes time lands in the stats, and the totals open its list', async ($, on) => {
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('tool.call', async () => {
      await new Promise<void>(resolve => void setTimeout(resolve, SLOW_FLOOR_MS + 100))
      return { result: { stdout: '', stderr: '' } } as never
    })
    await $.tool.call({ tool: 'Bash', tool_use_id: 'toolu_slow', command: 'npm test', description: 'Run the tests' } as never)
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    expect(await ui.find({ key: 'total:slow' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^1s$/ })).toBeUndefined()
    await ui.press({ key: 'total:slow' })
    expect(await ui.find({ type: 'Text', text: /^1s$/ })).toBeDefined()
    await ui.unmount()
  })
})

describe('the debrief with a longest call', () => {
  test('names the longest call before the close, and only when there is one', async () => {
    const stats = { ...INITIAL.stats, turns: 1, ops: 2, kinds: { bash: 2 }, slow: [call(134 * SEC, 'npm test'), call(3 * SEC, 'ls')] }
    expect(debriefLines(stats, null, 60_000)).toEqual([
      'DEBRIEF ▸ 1m on watch',
      '1 turn · 2 actions · 0 edits · 0 files touched',
      'shell 2',
      'longest 2m 14s ▸ BASH npm test',
      'peak threat nominal',
    ])
    expect(debriefLines({ ...stats, slow: undefined }, null, 60_000).some(l => l.startsWith('longest'))).toBe(false)
  })
})

describe('the debrief as markdown', () => {
  const at = new Date(2026, 11, 9, 14, 5).getTime()
  const stats = {
    ...INITIAL.stats,
    turns: 2,
    ops: 5,
    edits: 2,
    errors: 1,
    kinds: { bash: 3, edit: 2 },
    files: ['src/a.ts', 'src/b.ts'],
    heat: { 'src/a.ts': { e: 1, r: 1 }, 'src/b.ts': { e: 3, r: 0 } },
    slow: [call(134 * SEC, 'npm test'), call(2 * SEC, 'echo `x`')],
    failed: [{ at: new Date(2026, 11, 9, 14, 1).getTime(), tool: 'BASH', detail: 'npm run build', reason: 'exit 1' }],
  }
  const lines = debriefLines(stats, 1.5, 30 * 60_000)

  test('names the file by local date and time, and numbers a repeat', async () => {
    expect(debriefFileName(at)).toBe('sonar-debrief-2026-12-09-1405.md')
    expect(debriefFileName(at, 2)).toBe('sonar-debrief-2026-12-09-1405-2.md')
  })

  test('a dated heading, the lines as a list, then the slowest calls, the files and the errors', async () => {
    const md = debriefMarkdown(stats, lines, at)
    expect(md.startsWith('# Sonar Dock debrief — 2026-12-09\n\n- DEBRIEF ▸ 30m on watch\n- 2 turns')).toBe(true)
    expect(md).toContain("## Slowest calls\n\n- 2m 14s ▸ BASH `npm test`\n- 2s ▸ BASH `echo 'x'`")
    // Hottest file first, with its counts.
    expect(md).toContain('## Files edited\n\n- `src/b.ts` — 3 edits, 0 reads\n- `src/a.ts` — 1 edit, 1 read')
    expect(md).toContain('## Errors\n\n- 14:01 BASH `npm run build` — exit 1')
    expect(md.endsWith('\n')).toBe(true)
  })

  test('leaves out a section with nothing in it, and a file with no counts says nothing of them', async () => {
    const md = debriefMarkdown({ ...INITIAL.stats, turns: 1, ops: 1, files: ['old.ts'], heat: undefined }, ['DEBRIEF ▸ 1m on watch'], at)
    expect(md).not.toContain('## Slowest calls')
    expect(md).not.toContain('## Errors')
    expect(md).toContain('## Files edited\n\n- `old.ts`\n')
  })
})

describe('/sonar debrief --save', () => {
  test('writes the markdown to the working directory and answers with the path', async ($, on) => {
    const written: { path: string; text: string }[] = []
    on('session.cwd', async () => ({ value: '/work/project/' }) as never)
    on('fs.write', async (_$, e) => {
      written.push({ path: e.path, text: e.text })
      return { value: { isSet: true, version: 1 } } as never
    })
    for (const args of ['debrief --save', 'debrief save']) {
      const answer = (await $.command.run({ command: 'sonar', args } as Parameters<typeof $.command.run>[0])) as { text: string }
      expect(answer.text).toMatch(/^Debrief saved to \/work\/project\/sonar-debrief-\d{4}-\d{2}-\d{2}-\d{4}\.md$/)
    }
    expect(written.length).toBe(2)
    expect(written[0]!.path).toMatch(/^\/work\/project\/sonar-debrief-/)
    expect(written[0]!.text).toMatch(/^# Sonar Dock debrief — \d{4}-\d{2}-\d{2}\n\n- DEBRIEF ▸ /)
  })

  test('a name that is taken gets the next number; a refused write is reported', async ($, on) => {
    const tried: string[] = []
    let isRefused = false
    on('session.cwd', async () => ({ value: '/work/project' }) as never)
    on('fs.write', async (_$, e) => {
      if (isRefused) return { deny: 'EACCES' } as never
      tried.push(e.path)
      return { value: { isSet: tried.length > 1, version: 1 } } as never
    })
    const answer = (await $.command.run({ command: 'sonar', args: 'debrief --save' } as Parameters<typeof $.command.run>[0])) as { text: string }
    expect(tried.length).toBe(2)
    expect(answer.text).toMatch(/-2\.md$/)

    isRefused = true
    const refused = (await $.command.run({ command: 'sonar', args: 'debrief --save' } as Parameters<typeof $.command.run>[0])) as { text: string }
    expect(refused.text).toMatch(/^Could not save the debrief: .*EACCES/)
  })

  test('plain /sonar debrief writes nothing', async ($, on) => {
    let writes = 0
    on('fs.write', async () => {
      writes++
      return { value: { isSet: true, version: 1 } } as never
    })
    const answer = (await $.command.run({ command: 'sonar', args: 'debrief' } as Parameters<typeof $.command.run>[0])) as { text: string }
    expect(answer.text).toMatch(/^DEBRIEF ▸ /)
    expect(writes).toBe(0)
  })
})

describe('permission waits', () => {
  test('a call that waited on the person is timed without the wait', async () => {
    const asks = new PermissionAsks()
    asks.begin('t1', 1_000)
    asks.end(31_000)
    expect(asks.take('t1', 40_000)).toBe(30_000)
    // Taken once: a second take finds nothing.
    expect(asks.take('t1', 40_000)).toBe(0)
    // A wait still open when the call ends closes there; another call's wait closes the first.
    asks.begin('t2', 0)
    asks.begin('t3', 5_000)
    expect(asks.take('t2', 9_000)).toBe(5_000)
    expect(asks.take('t3', 9_000)).toBe(4_000)
    expect(asks.take('never', 9_000)).toBe(0)
  })
})
