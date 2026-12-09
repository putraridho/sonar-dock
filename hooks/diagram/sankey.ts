// Mermaid sankey diagrams as rows: a row per flow, grouped by source: the source's name, an arrow
// forking to each target, the target's name, a bar scaled to the largest flow and the value. Each
// source takes a tool color, as the pie's slices do.

import { Canvas, clip, textWidth } from './canvas'
import type { Rows } from './canvas'
import { SLICE_INKS } from './pie'

export type Flow = { source: string; target: string; value: number }
export type Sankey = { flows: Flow[] }

const HEADER = /^sankey(?:-beta)?\s*;?\s*$/
const NUMBER = /^(?:\d+\.?\d*|\.\d+)$/
const BAR_WIDTH = 24
const MIN_BAR = 4
const NAME_MAX = 20
const MIN_NAME = 6

// A CSV line's fields: quoted ones close on `"`, with `""` for a quote inside; null when a quote never closes.
function fields(line: string): string[] | null {
  const out: string[] = []
  let i = 0
  for (;;) {
    while (line[i] === ' ') i++
    let field = ''
    if (line[i] === '"') {
      i++
      for (;;) {
        if (i >= line.length) return null
        if (line[i] === '"') {
          if (line[i + 1] === '"') {
            field += '"'
            i += 2
            continue
          }
          i++
          break
        }
        field += line[i++]
      }
      while (line[i] === ' ') i++
      if (i < line.length && line[i] !== ',') return null
    } else {
      const comma = line.indexOf(',', i)
      const stop = comma < 0 ? line.length : comma
      field = line.slice(i, stop).trim()
      i = stop
    }
    out.push(field)
    if (i >= line.length) return out
    i++
  }
}

export function parseSankey(source: string): Sankey | null {
  const lines = source.split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('%%'))
  if (!HEADER.test(lines[0] ?? '')) return null
  const flows: Flow[] = []
  for (const line of lines.slice(1)) {
    const f = fields(line)
    if (!f || f.length !== 3 || !f[0] || !f[1] || !NUMBER.test(f[2]!)) return null
    const value = Number(f[2])
    if (value > 0) flows.push({ source: f[0], target: f[1], value })
  }
  return flows.length ? { flows } : null
}

const eighths = (n: number) => '█'.repeat(Math.floor(n / 8)) + (n % 8 ? ' ▏▎▍▌▋▊▉'[n % 8]! : '')

// The flows by source, in the order each source first appears; narrower bars and names to fit `columns`.
export function drawSankey(sankey: Sankey, columns = Infinity): Rows {
  const groups = new Map<string, Flow[]>()
  for (const f of sankey.flows) groups.set(f.source, [...(groups.get(f.source) ?? []), f])
  const biggest = Math.max(...sankey.flows.map(f => f.value))
  const valueW = Math.max(...sankey.flows.map(f => textWidth(String(f.value))))

  const widest = (key: 'source' | 'target', max: number) => Math.max(...sankey.flows.map(f => Math.min(max, textWidth(f[key]))))
  let nameMax = NAME_MAX
  let sourceW = widest('source', nameMax)
  let targetW = widest('target', nameMax)
  const fixed = () => sourceW + 7 + targetW + valueW
  while (nameMax > MIN_NAME && fixed() + MIN_BAR > columns) {
    nameMax--
    sourceW = widest('source', nameMax)
    targetW = widest('target', nameMax)
  }
  const barW = Math.max(MIN_BAR, Math.min(BAR_WIDTH, columns - fixed()))

  const canvas = new Canvas(fixed() + barW, sankey.flows.length + groups.size - 1)
  let y = 0
  let g = 0
  for (const [source, flows] of groups) {
    const ink = SLICE_INKS[g++ % SLICE_INKS.length]!
    flows.forEach((f, i) => {
      if (i === 0) canvas.text(0, y, clip(source, nameMax), ink)
      const arrow = flows.length === 1 ? '──▶' : i === 0 ? '─┬▶' : i === flows.length - 1 ? ' ╰▶' : ' ├▶'
      canvas.text(sourceW + 1, y, arrow, 'edge')
      canvas.text(sourceW + 5, y, clip(f.target, nameMax), 'label')
      const bar = eighths(Math.max(1, Math.round((f.value / biggest) * barW * 8)))
      canvas.text(sourceW + 6 + targetW, y, bar, ink)
      canvas.text(sourceW + 7 + targetW + barW, y, String(f.value), 'note')
      y++
    })
    y++
  }
  return canvas.rows()
}
