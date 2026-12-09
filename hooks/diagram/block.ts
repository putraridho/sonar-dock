// Mermaid block diagrams as cells: the blocks in a grid of `columns` columns, left to right and
// wrapping, a block with a span as wide as that many columns and `space` an empty cell. The links
// between blocks are listed under the grid, one to a row.

import { Canvas, clip, textWidth } from './canvas'
import type { Rows } from './canvas'
import { labelLines } from './flowchart'

/** A cell of the grid: a block, or a `space` (no id). */
export type BlockCell = { id: string | null; lines: string[]; span: number }
export type BlockLink = { from: string; to: string; label: string; hasHead: boolean }
export type BlockDiagram = { columns: number; cells: BlockCell[]; links: BlockLink[] }

const HEADER = /^block(?:-beta)?\s*;?\s*$/
const COLUMNS = /^columns\s+(\d+)$/
const GROUP = /^block(?::[\p{L}\p{N}_]+)?(?::\d+)?$/u
const SKIPPED = /^(classDef|class|style|accTitle|accDescr|title)\b/
const ID = /^[\p{L}\p{N}_]+/u
const SPACE = /^space(?::(\d+))?(?![\p{L}\p{N}_])/u
// `-->`, `---`, `-- "text" -->` or `-->|text|`; the operator and the text picked out.
const LINK = /^(?:(?:--|==)\s+(?:"([^"]*)"|(.*?))\s+(-->|==>|---)|(-->|==>|---)(?:\s*\|([^|]*)\|)?)/
// Openers longest first, so `((` is not read as `(`; every shape draws as a plain box.
const SHAPES: ReadonlyArray<readonly [string, string]> = [
  ['(((', ')))'], ['((', '))'], ['([', '])'], ['[(', ')]'], ['[[', ']]'], ['{{', '}}'], ['[/', '/]'], ['[\\', '\\]'],
  ['[/', '\\]'], ['[\\', '/]'], ['<[', ']>'], ['>', ']'], ['[', ']'], ['(', ')'], ['{', '}'],
]
const GAP = 1
const MIN_WIDTH = 5

// One block (`a`, `b["Label"]`, `c(("x"))`, `d:2`) or `space` from the front of `text`, and what follows.
function token(text: string): { cell: BlockCell; rest: string } | null {
  const space = SPACE.exec(text)
  if (space) return { cell: { id: null, lines: [], span: Number(space[1] ?? 1) }, rest: text.slice(space[0].length) }
  const id = ID.exec(text)
  if (!id) return null
  let rest = text.slice(id[0].length)
  let lines = [id[0]]
  const shape = SHAPES.find(([open]) => rest.startsWith(open))
  if (shape) {
    const [open, close] = shape
    const inner = rest.slice(open.length)
    const quoted = /^"[^"]*"/.exec(inner)
    const end = inner.indexOf(close, quoted ? quoted[0].length : 0)
    if (end < 0) return null
    const label = labelLines(inner.slice(0, end))
    if (label.some(Boolean)) lines = label
    rest = inner.slice(end + close.length)
    // A block arrow's direction, `(right)`, is dropped.
    if (open === '<[') rest = rest.replace(/^\([^)]*\)/, '')
  }
  const span = /^:(\d+)/.exec(rest)
  if (span) rest = rest.slice(span[0].length)
  return { cell: { id: id[0], lines, span: Math.max(1, span ? Number(span[1]) : 1) }, rest }
}

export function parseBlocks(source: string): BlockDiagram | null {
  const lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  if (!HEADER.test(lines[0] ?? '')) return null
  let columns = 0
  let depth = 0
  const cells: BlockCell[] = []
  const links: BlockLink[] = []
  const known = new Map<string, BlockCell>()

  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null
    if (SKIPPED.test(line)) continue
    // A nested group is flattened into the grid; its own columns are not read.
    if (line === 'end') depth = Math.max(0, depth - 1)
    else if (GROUP.test(line)) depth++
    else if ((m = COLUMNS.exec(line))) {
      if (depth === 0) columns = Math.max(1, Number(m[1]))
    } else {
      const found: BlockCell[] = []
      const made: BlockLink[] = []
      let pending: { label: string; hasHead: boolean } | null = null
      let prev: string | null = null
      let s = line
      while (s) {
        const link = LINK.exec(s)
        if (link) {
          if (!prev || pending) return null
          pending = { label: labelLines(link[1] ?? link[2] ?? link[5] ?? '').join(' '), hasHead: (link[3] ?? link[4]) !== '---' }
          s = s.slice(link[0].length).trimStart()
          continue
        }
        const t = token(s)
        if (!t) return null
        found.push(t.cell)
        if (pending) {
          if (!t.cell.id) return null
          made.push({ from: prev!, to: t.cell.id, ...pending })
          pending = null
        }
        prev = t.cell.id
        s = t.rest.trimStart()
      }
      if (pending) return null
      for (const cell of found) {
        const first = cell.id ? known.get(cell.id) : undefined
        // In a link line an id already placed is only named; a new one takes a cell.
        if (first && made.length) {
          if (cell.lines.join(' ') !== cell.id) first.lines = cell.lines
          continue
        }
        cells.push(cell)
        if (cell.id && !first) known.set(cell.id, cell)
      }
      links.push(...made)
    }
  }
  if (!cells.some(c => c.id)) return null
  return { columns: columns || Math.max(1, cells.length), cells, links }
}

// Draws the grid, narrowing its columns (and cutting labels) to fit `columns`; the links under it.
export function drawBlocks(diagram: BlockDiagram, columns = Infinity): Rows {
  const n = diagram.columns
  const placed: { cell: BlockCell; span: number; col: number; row: number }[] = []
  let col = 0
  let row = 0
  for (const cell of diagram.cells) {
    const span = Math.min(cell.span, n)
    if (col + span > n) {
      col = 0
      row++
    }
    placed.push({ cell, span, col, row })
    col += span
    if (col >= n) {
      col = 0
      row++
    }
  }
  const rowCount = Math.max(...placed.map(p => p.row)) + 1
  const heights = Array.from({ length: rowCount }, (_, r) => Math.max(1, ...placed.filter(p => p.row === r).map(p => p.cell.lines.length)) + 2)

  // One width for every column: wide enough for the longest label over its span, or what fits.
  const natural = Math.max(MIN_WIDTH, ...placed.filter(p => p.cell.id).map(p => Math.ceil((Math.max(...p.cell.lines.map(textWidth)) + 4 - (p.span - 1) * GAP) / p.span)))
  const fit = Number.isFinite(columns) ? Math.floor((columns - (n - 1) * GAP) / n) : natural
  const cw = Math.max(3, Math.min(natural, fit))
  const gridW = n * cw + (n - 1) * GAP

  const name = (id: string) => (diagram.cells.find(c => c.id === id)?.lines ?? [id]).join(' ')
  const nameMax = Number.isFinite(columns) ? Math.max(4, Math.floor((columns - 8) / 3)) : Infinity
  const listed = diagram.links.map(l => ({ from: clip(name(l.from), nameMax), to: clip(name(l.to), nameMax), arrow: l.hasHead ? '──▶' : '───', label: l.label }))
  const listW = (l: (typeof listed)[number]) => textWidth(l.from) + 1 + 3 + 1 + textWidth(l.to) + (l.label ? 2 + textWidth(l.label) : 0)
  const wide = Math.max(gridW, ...listed.map(listW))
  const height = heights.reduce((a, b) => a + b, 0)
  const canvas = new Canvas(wide, height + (listed.length ? 1 + listed.length : 0))

  const tops = heights.map((_, r) => heights.slice(0, r).reduce((a, b) => a + b, 0))
  for (const { cell, span, col, row } of placed) {
    if (!cell.id) continue
    const x = col * (cw + GAP)
    const w = span * cw + (span - 1) * GAP
    canvas.box(x, tops[row]!, w, heights[row]!, '┌┐└┘')
    const top = tops[row]! + 1 + Math.floor((heights[row]! - 2 - cell.lines.length) / 2)
    cell.lines.forEach((line, j) => {
      const text = clip(line, w - 4)
      canvas.text(x + Math.floor((w - textWidth(text)) / 2), top + j, text, 'label')
    })
  }
  listed.forEach((l, i) => {
    const y = height + 1 + i
    let x = 0
    canvas.text(x, y, l.from, 'label')
    x += textWidth(l.from) + 1
    canvas.text(x, y, l.arrow, 'edge')
    x += 4
    canvas.text(x, y, l.to, 'label')
    x += textWidth(l.to)
    if (l.label) canvas.text(x + 2, y, clip(l.label, Math.max(1, columns - x - 2)), 'note')
  })
  return canvas.rows()
}
