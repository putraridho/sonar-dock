// Mermaid quadrant charts as cells: a box split in four by a cross, each quadrant's name dim in
// its corner, each point a dot where its two values (0 to 1) put it with its name beside it, in the
// tool colors in turn; the y axis's low and high ends down the left, the x axis's along the foot.
// Quadrant 1 is top right, 2 top left, 3 bottom left, 4 bottom right, as mermaid numbers them.

import { Canvas, clip, textWidth } from './canvas'
import type { Rows } from './canvas'
import { SLICE_INKS } from './pie'

type Axis = { low: string; high: string }
export type QuadrantChart = {
  title: string
  x: Axis
  y: Axis
  /** The names of quadrants 1 to 4. */
  quadrants: [string, string, string, string]
  points: { name: string; x: number; y: number }[]
}

const HEADER = /^quadrantChart\s*$/
const SKIPPED = /^(classDef|accTitle|accDescr)\b/
const AXIS = /^(x|y)-axis\s+(.+?)(?:\s*-->\s*(.*))?$/
const QUADRANT = /^quadrant-([1-4])\s+(.+)$/
// `Name: [0.3, 0.6]`, maybe `Name:::class: [...]`, and maybe styling after: `radius: 12, color: #ff3300`.
const POINT = /^("[^"]+"|[^:[\]"]+?)(?::::[\w-]+)?\s*:\s*\[\s*([^,\]\s]+)\s*,\s*([^,\]\s]+)\s*\](.*)$/
const STYLING = /^(\s+[\w-]+\s*:\s*[^,\s]+(\s*,\s*[\w-]+\s*:\s*[^,\s]+)*)?\s*$/
const WIDTH = 41
const GUTTER_MAX = 12

const unquoted = (s: string) => s.trim().replace(/^"([\s\S]*)"$/, '$1').trim()
const value = (s: string): number | null => {
  const n = Number(s)
  return s !== '' && Number.isFinite(n) && n >= 0 && n <= 1 ? n : null
}

export function parseQuadrantChart(source: string): QuadrantChart | null {
  const lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  if (!HEADER.test(lines[0] ?? '')) return null
  const chart: QuadrantChart = { title: '', x: { low: '', high: '' }, y: { low: '', high: '' }, quadrants: ['', '', '', ''], points: [] }
  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null
    if (SKIPPED.test(line)) continue
    if ((m = /^title\s+(.+)$/.exec(line))) chart.title = unquoted(m[1]!)
    else if ((m = AXIS.exec(line))) chart[m[1] as 'x' | 'y'] = { low: unquoted(m[2]!), high: unquoted(m[3] ?? '') }
    else if ((m = QUADRANT.exec(line))) chart.quadrants[Number(m[1]) - 1] = unquoted(m[2]!)
    else if ((m = POINT.exec(line))) {
      const [x, y] = [value(m[2]!), value(m[3]!)]
      if (x === null || y === null || !STYLING.test(m[4]!)) return null
      chart.points.push({ name: unquoted(m[1]!), x, y })
    } else return null
  }
  return chart.points.length || chart.quadrants.some(Boolean) ? chart : null
}

const odd = (n: number) => (n % 2 ? n : n - 1)

export function drawQuadrantChart(chart: QuadrantChart, columns = Infinity): Rows {
  const hasY = Boolean(chart.y.low || chart.y.high)
  const gutter = hasY ? Math.min(GUTTER_MAX, Math.max(textWidth(chart.y.low), textWidth(chart.y.high)), Math.max(4, Math.floor(columns / 4))) + 1 : 0
  // Odd sizes put the cross, and a point at one half, in the middle.
  const w = Math.max(15, odd(Math.min(WIDTH, Number.isFinite(columns) ? columns - gutter : WIDTH)))
  const h = Math.max(9, odd(Math.min(17, Math.round(w * 0.42))))
  const [cx, cy] = [(w - 1) / 2, (h - 1) / 2]
  const canvas = new Canvas(gutter + w, h + 1)
  const at = (x: number) => gutter + x

  // The frame and the cross.
  canvas.box(at(0), 0, w, h, '╭╮╰╯', 'edge')
  for (let x = 1; x < w - 1; x++) canvas.put(at(x), cy, '─', 'edge')
  for (let y = 1; y < h - 1; y++) canvas.put(at(cx), y, '│', 'edge')
  for (const [x, y, ch] of [[0, cy, '├'], [w - 1, cy, '┤'], [cx, 0, '┬'], [cx, h - 1, '┴'], [cx, cy, '┼']] as const) canvas.put(at(x), y, ch, 'edge')

  // What is drawn inside, so a name does not land on another.
  const taken = new Set<string>()
  const take = (x: number, y: number, n: number) => {
    for (let i = 0; i < n; i++) taken.add(`${x + i},${y}`)
  }
  // Inside the box, and clear of anything drawn, with a cell to spare either side.
  const isFree = (x: number, y: number, n: number) => x >= 1 && x + n <= w - 1 && y >= 1 && y <= h - 2 && [...Array(n + 2).keys()].every(i => !taken.has(`${x - 1 + i},${y}`))
  const isCrossed = (x: number, y: number, n: number) => y === cy || (x <= cx && cx < x + n)

  // Quadrant names in their corners: 1 top right, 2 top left, 3 bottom left, 4 bottom right.
  const half = (w - 3) / 2 - 1
  chart.quadrants.forEach((name, k) => {
    const shown = clip(name, half)
    if (!name) return
    const x = k === 0 || k === 3 ? w - 2 - textWidth(shown) : 1
    const y = k < 2 ? 1 : h - 2
    canvas.text(at(x), y, shown, 'edge')
    take(x, y, textWidth(shown))
  })

  // The points, then their names: right of the dot, else left, on its row, then the rows beside it.
  const spots = chart.points.map(p => ({ ...p, px: 1 + Math.round(p.x * (w - 3)), py: 1 + Math.round((1 - p.y) * (h - 3)) }))
  spots.forEach((p, i) => {
    canvas.put(at(p.px), p.py, '●', SLICE_INKS[i % SLICE_INKS.length]!)
    take(p.px, p.py, 1)
  })
  spots.forEach((p, i) => {
    const ink = SLICE_INKS[i % SLICE_INKS.length]!
    const name = clip(p.name, Math.max(3, w - 4))
    const n = textWidth(name)
    const options = [0, 1, -1].flatMap(dy => [[p.px + 2, p.py + dy], [p.px - 1 - n, p.py + dy]] as const)
    const fits = options.filter(([x, y]) => isFree(x, y, n))
    const spot = fits.find(([x, y]) => !isCrossed(x, y, n)) ?? fits[0]
    if (spot) {
      canvas.text(at(spot[0]), spot[1], name, ink)
      take(spot[0], spot[1], n)
      return
    }
    // No room for all of it: what fits on its row, if that is enough to read.
    for (const [start, dir] of [[p.px + 2, 1], [p.px - 2, -1]] as const) {
      let run = 0
      while (isFree(dir > 0 ? start : start - run, p.py, run + 1)) run++
      if (run < 3) continue
      const shown = clip(p.name, run)
      const x = dir > 0 ? start : start - textWidth(shown) + 1
      canvas.text(at(x), p.py, shown, ink)
      take(x, p.py, textWidth(shown))
      return
    }
  })

  // The axes: the y axis's ends at the top and bottom of the left edge, the x axis's along the foot.
  if (hasY) {
    canvas.text(0, 1, ' '.repeat(gutter - 1 - textWidth(clip(chart.y.high, gutter - 1))) + clip(chart.y.high, gutter - 1), 'label')
    canvas.text(0, h - 2, ' '.repeat(gutter - 1 - textWidth(clip(chart.y.low, gutter - 1))) + clip(chart.y.low, gutter - 1), 'label')
  }
  if (chart.x.low || chart.x.high) {
    const room = Math.max(3, Math.floor((w - 3) / 2))
    const [low, high] = [clip(chart.x.low, room), clip(chart.x.high, room)]
    canvas.text(at(0), h, low, 'label')
    if (high) {
      canvas.text(at(w - textWidth(high)), h, high, 'label')
      const rule = w - textWidth(low) - textWidth(high) - 2
      if (rule >= 2) canvas.text(at(textWidth(low) + 1), h, `${'─'.repeat(rule - 1)}▶`, 'edge')
    }
  }
  return canvas.rows()
}
