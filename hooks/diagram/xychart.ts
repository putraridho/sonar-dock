// Mermaid xy charts as cells: bars as columns up from a small value axis, each to an eighth of a
// row (▁ to █), the labels under them; a line series is a dot at each value's height. Series
// take the tool colors in turn. A chart too wide for the screen, or one marked `horizontal`,
// draws as a row per category, like the pie's bars.

import { Canvas, clip, textWidth } from './canvas'
import type { Rows } from './canvas'
import { SLICE_INKS } from './pie'

type Series = { kind: 'bar' | 'line'; name: string; values: number[] }
type Range = readonly [lo: number, hi: number]
export type XyChart = {
  title: string
  isHorizontal: boolean
  xLabel: string
  categories: string[] | null
  xRange: Range | null
  yLabel: string
  yRange: Range | null
  series: Series[]
}

const HEADER = /^xychart(?:-beta)?(\s+horizontal)?\s*$/
const NUMBER = '-?(?:\\d+\\.?\\d*|\\.\\d+)'
const RANGE = new RegExp(`^(${NUMBER})\\s*-->\\s*(${NUMBER})$`)
const SERIES = /^(bar|line)\s*(?:"([^"]*)"\s*)?\[(.*)\]$/
const HEIGHT = 9
const EIGHTHS = ' ▁▂▃▄▅▆▇█'
const LABEL_MAX = 12
const BAR_WIDTH = 36

const unquoted = (s: string) => s.trim().replace(/^"([\s\S]*)"$/, '$1').trim()

// An axis line after its keyword: maybe a title, then maybe `[a, b, c]` or `lo --> hi`.
function parseAxis(rest: string): { label: string; categories: string[] | null; range: Range | null } | null {
  let label = ''
  let tail = rest.trim()
  const title = /^"[^"]*"|^[^\s[\]"\d-][^\s[\]"]*/.exec(tail)
  if (title) {
    label = unquoted(title[0])
    tail = tail.slice(title[0].length).trim()
  }
  if (!tail) return { label, categories: null, range: null }
  const list = /^\[(.*)\]$/.exec(tail)
  if (list) {
    const categories = list[1]!.split(',').map(unquoted)
    return categories.every(Boolean) ? { label, categories, range: null } : null
  }
  const range = RANGE.exec(tail)
  if (!range) return null
  const [lo, hi] = [Number(range[1]), Number(range[2])]
  return lo < hi ? { label, categories: null, range: [lo, hi] } : null
}

export function parseXyChart(source: string): XyChart | null {
  const lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  const head = HEADER.exec(lines[0] ?? '')
  if (!head) return null
  const chart: XyChart = { title: '', isHorizontal: Boolean(head[1]), xLabel: '', categories: null, xRange: null, yLabel: '', yRange: null, series: [] }
  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null
    if ((m = /^title\s+(.+)$/.exec(line))) chart.title = unquoted(m[1]!)
    else if ((m = /^x-axis\b\s*(.*)$/.exec(line))) {
      const axis = parseAxis(m[1]!)
      if (!axis) return null
      chart.xLabel = axis.label
      chart.categories = axis.categories
      chart.xRange = axis.range
    } else if ((m = /^y-axis\b\s*(.*)$/.exec(line))) {
      const axis = parseAxis(m[1]!)
      if (!axis || axis.categories) return null
      chart.yLabel = axis.label
      chart.yRange = axis.range
    } else if ((m = SERIES.exec(line))) {
      const values = m[3]!.split(',').map(v => (v.trim() ? Number(v) : NaN))
      if (!values.length || values.some(v => !Number.isFinite(v))) return null
      chart.series.push({ kind: m[1] as Series['kind'], name: m[2] || m[1]!, values })
    } else return null
  }
  return chart.series.length ? chart : null
}

const fmt = (n: number) => String(Number.isInteger(n) ? n : +n.toFixed(2))

// What each category is called: the list, or the x range spread over as many points as there are.
function labelsOf(chart: XyChart, n: number): string[] {
  if (chart.categories) return Array.from({ length: n }, (_, i) => chart.categories![i] ?? '')
  const [lo, hi] = chart.xRange ?? [1, n]
  return Array.from({ length: n }, (_, i) => fmt(n > 1 ? lo + (i * (hi - lo)) / (n - 1) : lo))
}

// The value axis: as given, else from zero (or below, if values go there) to the highest value.
function yRangeOf(chart: XyChart): Range {
  if (chart.yRange) return chart.yRange
  const all = chart.series.flatMap(s => s.values)
  const [lo, hi] = [Math.min(0, ...all), Math.max(0, ...all)]
  return hi > lo ? [lo, hi] : [lo, lo + 1]
}

export function drawXyChart(chart: XyChart, columns = Infinity): Rows {
  const n = Math.max(...chart.series.map(s => s.values.length), chart.categories?.length ?? 0)
  const labels = labelsOf(chart, n)
  const range = yRangeOf(chart)
  const ticks = [fmt(range[1]), fmt((range[0] + range[1]) / 2), fmt(range[0])]
  const axisW = Math.max(...ticks.map(textWidth))
  const bars = chart.series.filter(s => s.kind === 'bar').length
  const wideW = Math.max(...labels.map(textWidth), 1)

  const unit = (v: number) => Math.min(1, Math.max(0, (v - range[0]) / (range[1] - range[0])))
  const names = chart.series.length > 1
  const legend = chart.series.map((s, i) => [`${s.kind === 'bar' ? '█' : '●'} ${s.name}`, SLICE_INKS[i % SLICE_INKS.length]!] as const)
  const drawLegend = (canvas: Canvas, y: number) => {
    let x = 0
    for (const [text, ink] of legend) {
      canvas.text(x, y, text, ink)
      x += textWidth(text) + 3
    }
  }
  const legendW = legend.reduce((w, [t]) => w + textWidth(t) + 3, -3)

  if (!chart.isHorizontal) {
    // The widest it can be and still fit: two cells to a bar and whole labels, then narrower; labels cut shorter than that read worse than rows.
    const fits = [[2, LABEL_MAX], [1, LABEL_MAX], [1, 8], [1, 5]].map(([bw, lm]) => {
      const group = Math.max(1, bars * bw!)
      const slot = Math.max(group, Math.min(wideW, lm!)) + 1
      return { bw: bw!, group, slot, labelMax: lm!, width: axisW + 2 + n * slot }
    })
    const fit = fits.find(f => f.width <= columns)
    if (fit) {
      const { bw, group, slot, labelMax } = fit
      const top = chart.yLabel ? 1 : 0
      const baseY = top + HEIGHT
      const x0 = axisW + 2
      const canvas = new Canvas(Math.max(axisW + 2 + n * slot, legendW, textWidth(chart.yLabel), textWidth(chart.xLabel)), baseY + 2 + (chart.xLabel ? 1 : 0) + (names ? 1 : 0))
      if (chart.yLabel) canvas.text(0, 0, clip(chart.yLabel, Math.max(1, columns)), 'note')
      for (let r = 0; r < HEIGHT; r++) {
        const tick = r === 0 ? ticks[0]! : r === (HEIGHT - 1) / 2 ? ticks[1]! : r === HEIGHT - 1 ? ticks[2]! : ''
        canvas.text(axisW - textWidth(tick), top + r, tick, 'edge')
        canvas.put(axisW + 1, top + r, tick ? '┤' : '│', 'edge')
      }
      canvas.put(axisW + 1, baseY, '└', 'edge')
      for (let x = x0; x < x0 + n * slot; x++) canvas.put(x, baseY, '─', 'edge')
      for (let i = 0; i < n; i++) {
        const left = x0 + i * slot
        const label = clip(labels[i]!, slot - 1)
        canvas.text(left + Math.floor((slot - 1 - textWidth(label)) / 2), baseY + 1, label, 'label')
        const start = left + Math.floor((slot - 1 - group) / 2)
        let k = 0
        chart.series.forEach((s, si) => {
          const v = s.values[i]
          if (v === undefined) return
          const ink = SLICE_INKS[si % SLICE_INKS.length]!
          if (s.kind === 'line') {
            canvas.put(start + Math.floor((group - 1) / 2), top + HEIGHT - 1 - Math.round(unit(v) * (HEIGHT - 1)), '●', ink)
            return
          }
          const eighths = v > range[0] ? Math.max(1, Math.round(unit(v) * HEIGHT * 8)) : 0
          for (let r = 0; r < Math.ceil(eighths / 8); r++) {
            const cell = eighths - r * 8 >= 8 ? '█' : EIGHTHS[eighths - r * 8]!
            for (let c = 0; c < bw; c++) canvas.put(start + k * bw + c, baseY - 1 - r, cell, ink)
          }
          k++
        })
      }
      if (chart.xLabel) canvas.text(x0, baseY + 2, clip(chart.xLabel, Math.max(1, columns - x0)), 'note')
      if (names) drawLegend(canvas, baseY + 2 + (chart.xLabel ? 1 : 0))
      return canvas.rows()
    }
  }

  // A row per series per category: the label on the first, the bar, the value after it. The
  // categories now run down the page, so their axis title goes above and the values' below.
  const [catTitle, valueTitle] = [chart.xLabel, chart.yLabel]
  const labelW = Math.min(wideW, LABEL_MAX)
  const valueW = Math.max(...chart.series.flatMap(s => s.values.map(v => textWidth(fmt(v)))))
  const barW = Math.max(8, Math.min(BAR_WIDTH, columns - labelW - 3 - valueW - 1))
  const x0 = labelW + 2
  const per = chart.series.length
  const top = catTitle ? 1 : 0
  const base = top + n * per
  const canvas = new Canvas(Math.max(x0 + barW + 1 + valueW, legendW, textWidth(catTitle), textWidth(valueTitle)), base + 2 + (valueTitle ? 1 : 0) + (names ? 1 : 0))
  if (catTitle) canvas.text(0, 0, clip(catTitle, Math.max(1, columns)), 'note')
  for (let i = 0; i < n; i++) {
    const label = clip(labels[i]!, labelW)
    canvas.text(labelW - textWidth(label), top + i * per, label, 'label')
    chart.series.forEach((s, si) => {
      const y = top + i * per + si
      const v = s.values[i]
      const ink = SLICE_INKS[si % SLICE_INKS.length]!
      canvas.put(labelW + 1, y, '│', 'edge')
      if (v === undefined) return
      if (s.kind === 'line') canvas.put(x0 + Math.round(unit(v) * (barW - 1)), y, '●', ink)
      else {
        const eighths = v > range[0] ? Math.max(1, Math.round(unit(v) * barW * 8)) : 0
        canvas.text(x0, y, '█'.repeat(Math.floor(eighths / 8)) + (eighths % 8 ? EIGHTHS[eighths % 8]! : ''), ink)
      }
      canvas.text(x0 + barW + 1, y, fmt(v), 'note')
    })
  }
  canvas.put(labelW + 1, base, '└', 'edge')
  for (let x = x0; x < x0 + barW; x++) canvas.put(x, base, '─', 'edge')
  canvas.text(x0, base + 1, fmt(range[0]), 'edge')
  canvas.text(x0 + barW - textWidth(fmt(range[1])), base + 1, fmt(range[1]), 'edge')
  if (valueTitle) canvas.text(x0, base + 2, clip(valueTitle, Math.max(1, columns - x0)), 'note')
  if (names) drawLegend(canvas, base + 2 + (valueTitle ? 1 : 0))
  return canvas.rows()
}
