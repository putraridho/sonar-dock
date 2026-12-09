import type { UiOpenResult } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { churnOf, churnText } from '../hooks/domain/churn'
import { debriefLines, debriefMarkdown } from '../hooks/domain/debrief'
import { warmed } from '../hooks/domain/heat'
import { heatRows } from '../hooks/features/pane/sections'
import { INITIAL } from '../hooks/runtime/state'

const PANE = {
  plugin: 'sonar-dock',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'sonar-dock',
  props: { title: 'Sonar Dock', isFocused: false, bodyColumns: 64, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  viewport: { columns: 140, rows: 80 },
} as const

describe('churnOf', () => {
  test('an Edit counts the lines now there that were not, and the lines gone', async () => {
    expect(churnOf('Edit', { old_string: 'a\nb\nc', new_string: 'a\nB\nc\nd' })).toEqual({ add: 2, del: 1 })
    expect(churnOf('Edit', { old_string: 'x', new_string: 'x\ny\nz' })).toEqual({ add: 2, del: 0 })
    expect(churnOf('Edit', { old_string: 'x\ny\nz', new_string: '' })).toEqual({ add: 0, del: 3 })
    expect(churnOf('Edit', { old_string: '', new_string: 'new\n' })).toEqual({ add: 1, del: 0 })
  })

  test('a line moved, or a repeated line, is counted as a multiset; replace_all counts once', async () => {
    expect(churnOf('Edit', { old_string: 'a\nb\nc', new_string: 'c\nb\na' })).toEqual({ add: 0, del: 0 })
    expect(churnOf('Edit', { old_string: 'x\nx', new_string: 'x\nx\nx' })).toEqual({ add: 1, del: 0 })
    expect(churnOf('Edit', { old_string: 'foo', new_string: 'bar', replace_all: true })).toEqual({ add: 1, del: 1 })
  })

  test('a MultiEdit sums its edits', async () => {
    const edits = [{ old_string: 'a', new_string: 'b' }, { old_string: 'c\nd', new_string: 'c' }, { old_string: '', new_string: 'p\nq' }]
    expect(churnOf('MultiEdit', { edits })).toEqual({ add: 3, del: 2 })
    expect(churnOf('MultiEdit', { edits: [] })).toEqual({ add: 0, del: 0 })
    expect(churnOf('MultiEdit', { edits: [{ old_string: 'a' }] })).toBe(null)
  })

  test('a Write counts its lines as added, and a notebook cell its new source', async () => {
    expect(churnOf('Write', { content: 'a\nb\nc\n' })).toEqual({ add: 3, del: 0 })
    expect(churnOf('Write', { content: '' })).toEqual({ add: 0, del: 0 })
    expect(churnOf('NotebookEdit', { new_source: 'import os\nprint(os)' })).toEqual({ add: 2, del: 0 })
  })

  test('another tool, or an input it cannot read, is null', async () => {
    expect(churnOf('Read', { file_path: '/a' })).toBe(null)
    expect(churnOf('Bash', { command: 'ls' })).toBe(null)
    expect(churnOf('Edit', { old_string: 'a' })).toBe(null)
    expect(churnOf('Edit', null)).toBe(null)
    expect(churnOf('Write', {})).toBe(null)
    expect(churnOf('NotebookEdit', { new_source: 4 })).toBe(null)
  })

  test('reads as +added −removed, leaving out a side that is zero', async () => {
    expect(churnText(12, 3)).toBe('+12 −3')
    expect(churnText(12, 0)).toBe('+12')
    expect(churnText(0, 3)).toBe('−3')
    expect(churnText(0, 0)).toBe('')
  })
})

describe('recording churn', () => {
  test('heat keeps the lines per file, and leaves them off when there are none', async () => {
    let heat = warmed({}, 'a.ts', 'e', { add: 2, del: 1 })
    heat = warmed(heat, 'a.ts', 'e', { add: 3, del: 0 })
    heat = warmed(heat, 'a.ts', 'r')
    expect(heat).toEqual({ 'a.ts': { e: 2, r: 1, a: 5, d: 1 } })
    expect(warmed({}, 'b.ts', 'e', { add: 0, del: 0 })).toEqual({ 'b.ts': { e: 1, r: 0 } })
    expect(warmed({}, 'c.ts', 'e', null)).toEqual({ 'c.ts': { e: 1, r: 0 } })
  })

  test('a successful edit adds to its file and to the session; a failed one and a read add nothing', async ($, on) => {
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('tool.call', async (_$, e) => ((e as { tool_use_id: string }).tool_use_id === 'toolu_bad' ? ({ isError: true, result: 'no match' } as never) : ({ result: {} } as never)))
    await $.tool.call({ tool: 'Edit', tool_use_id: 'toolu_1', file_path: '/repo/src/auth.ts', old_string: 'a\nb', new_string: 'a\nB\nC' } as never)
    await $.tool.call({ tool: 'Write', tool_use_id: 'toolu_2', file_path: '/repo/src/auth.ts', content: 'x\ny\n' } as never)
    await $.tool.call({ tool: 'Edit', tool_use_id: 'toolu_bad', file_path: '/repo/src/auth.ts', old_string: 'zzz', new_string: 'a\nb\nc\nd' } as never)
    await $.tool.call({ tool: 'Read', tool_use_id: 'toolu_3', file_path: '/repo/src/auth.ts' } as never)
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    await ui.press({ key: 'total:files' })
    // 2 added and 1 removed by the edit, then 2 added by the write.
    expect(await ui.find({ type: 'Text', text: /^\+4$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^−1$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^2e · 1r$/ })).toBeDefined()
    await ui.unmount()
  })

  test('the debrief says the session total once there is one', async ($, on) => {
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('command.run', async () => ({ text: 'engine' }))
    on('store.set', async () => ({ value: undefined }) as never)
    on('tool.call', async () => ({ result: {} }) as never)
    await $.command.run({ command: 'sonar', args: '' } as Parameters<typeof $.command.run>[0])
    await $.tool.call({ tool: 'Edit', tool_use_id: 'toolu_1', file_path: '/repo/a.ts', old_string: 'a\nb', new_string: 'a\nB\nC' } as never)
    const answer = (await $.command.run({ command: 'sonar', args: 'debrief' } as Parameters<typeof $.command.run>[0])) as { text: string }
    expect(answer.text).toContain('1 file touched · +2 −1 lines')
  })
})

describe('showing churn', () => {
  const stats = {
    ...INITIAL.stats,
    turns: 2,
    ops: 5,
    edits: 3,
    files: ['src/a.ts', 'src/b.ts', 'src/c.ts'],
    heat: { 'src/a.ts': { e: 1, r: 1, a: 12, d: 3 }, 'src/b.ts': { e: 3, r: 0, a: 40 }, 'src/c.ts': { e: 1, r: 0 } },
    churn: { a: 412, d: 96 },
  }

  test('the counts line carries the session total, only when it is not zero', async () => {
    expect(debriefLines(stats, null, 0)[1]).toBe('2 turns · 5 actions · 3 edits · 3 files touched · +412 −96 lines')
    expect(debriefLines({ ...stats, churn: { a: 7, d: 0 }, errors: 1 }, null, 0)[1]).toBe('2 turns · 5 actions · 3 edits · 3 files touched · +7 lines · 1 error')
    expect(debriefLines({ ...stats, churn: undefined }, null, 0)[1]).toBe('2 turns · 5 actions · 3 edits · 3 files touched')
    expect(debriefLines({ ...stats, churn: { a: 0, d: 0 } }, null, 0)[1]).not.toContain('lines')
  })

  test('the markdown lists each file with its churn after its counts', async () => {
    const md = debriefMarkdown(stats, ['DEBRIEF ▸ 1m on watch'], 0)
    expect(md).toContain('- `src/b.ts` — 3 edits, 0 reads, +40 lines')
    expect(md).toContain('- `src/a.ts` — 1 edit, 1 read, +12 −3 lines')
    expect(md).toContain('- `src/c.ts` — 1 edit, 0 reads\n')
  })

  test('the heat rows carry each file’s lines', async () => {
    const rows = heatRows(stats).rows
    expect(rows.map(r => [r.path, r.a, r.d])).toEqual([['src/b.ts', 40, 0], ['src/a.ts', 12, 3], ['src/c.ts', 0, 0]])
  })

  test('the heat chart draws +added green and −removed red beside the counts', async ($, on) => {
    on('tool.call', async () => ({ result: {} }) as never)
    await $.tool.call({ tool: 'Edit', tool_use_id: 'toolu_1', file_path: '/repo/src/auth.ts', old_string: 'a\nb\nc', new_string: 'a\nB' } as never)
    const ui = await $.ui.mount(PANE as Parameters<typeof $.ui.mount>[0])
    await ui.press({ key: 'total:files' })
    const added = await ui.find({ type: 'Text', text: /^\+1$/ })
    const removed = await ui.find({ type: 'Text', text: /^−2$/ })
    expect(added).toBeDefined()
    expect(removed).toBeDefined()
    expect((added as { props?: { color?: string } }).props?.color).not.toBe((removed as { props?: { color?: string } }).props?.color)
    await ui.unmount()
  })
})
