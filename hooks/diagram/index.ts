// Mermaid in a reply: the fenced blocks picked out of the markdown, and each drawn in cells
// where its kind is one Sonar Dock draws (flowcharts, sequence, state, class and ER diagrams,
// pies, gantt charts, timelines, mindmaps, user journeys, xy charts, git graphs, quadrant charts,
// block diagrams, requirement diagrams, C4 diagrams and sankeys).

import { drawBlocks, parseBlocks } from './block'
import { parseC4 } from './c4'
import { rowWidth } from './canvas'
import type { Rows } from './canvas'
import { parseClasses } from './classes'
import { parseEr } from './er'
import { drawFlowchart, parseFlowchart } from './flowchart'
import type { Flowchart } from './flowchart'
import { drawGantt, parseGantt } from './gantt'
import { drawGitGraph, parseGitGraph } from './gitgraph'
import { drawJourney, parseJourney } from './journey'
import { drawMindmap, parseMindmap } from './mindmap'
import { drawPie, parsePie } from './pie'
import { drawQuadrantChart, parseQuadrantChart } from './quadrant'
import { parseRequirements } from './requirement'
import { drawSankey, parseSankey } from './sankey'
import { drawSequence, parseSequence } from './sequence'
import { parseState } from './state'
import { drawTimeline, parseTimeline } from './timeline'
import { drawXyChart, parseXyChart } from './xychart'

export type { Ink, Rows, Run } from './canvas'

export type Segment = { kind: 'markdown'; text: string } | { kind: 'diagram'; title: string; rows: Rows; source: string }

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*mermaid[ \t]*\n([\s\S]*?)\n {0,3}\1[ \t]*$/gm

// A diagram's cells, narrowest fitting first: a left-to-right chart too wide turns top-down.
export function drawMermaid(source: string, columns = Infinity): { title: string; rows: Rows } | null {
  const charts: readonly [string, (source: string) => Flowchart | null][] = [
    ['flowchart', parseFlowchart],
    ['state', parseState],
    ['class', parseClasses],
    ['er', parseEr],
    ['requirement', parseRequirements],
  ]
  for (const [title, parse] of charts) {
    const chart = parse(source)
    if (chart) return { title, rows: fitted(chart, columns) }
  }
  const seq = parseSequence(source)
  if (seq) return { title: 'sequence', rows: drawSequence(seq) }
  const pie = parsePie(source)
  if (pie) return { title: pie.title ? `pie · ${pie.title}` : 'pie', rows: drawPie(pie) }
  const gantt = parseGantt(source)
  if (gantt) return { title: gantt.title ? `gantt · ${gantt.title}` : 'gantt', rows: drawGantt(gantt, Number.isFinite(columns) ? columns : undefined) }
  const timeline = parseTimeline(source)
  if (timeline) return { title: timeline.title ? `timeline · ${timeline.title}` : 'timeline', rows: drawTimeline(timeline) }
  const mindmap = parseMindmap(source)
  if (mindmap) return { title: 'mindmap', rows: drawMindmap(mindmap, columns) }
  const journey = parseJourney(source)
  if (journey) return { title: journey.title ? `journey · ${journey.title}` : 'journey', rows: drawJourney(journey, columns) }
  const xy = parseXyChart(source)
  if (xy) return { title: xy.title ? `xychart · ${xy.title}` : 'xychart', rows: drawXyChart(xy, columns) }
  const git = parseGitGraph(source)
  if (git) return { title: 'git', rows: drawGitGraph(git, columns) }
  const quadrant = parseQuadrantChart(source)
  if (quadrant) return { title: quadrant.title ? `quadrant · ${quadrant.title}` : 'quadrant', rows: drawQuadrantChart(quadrant, columns) }
  const block = parseBlocks(source)
  if (block) return { title: 'block', rows: drawBlocks(block, columns) }
  const c4 = parseC4(source)
  if (c4) return { title: c4.title ? `c4 · ${c4.title}` : 'c4', rows: fitted(c4, columns) }
  const sankey = parseSankey(source)
  if (sankey) return { title: 'sankey', rows: drawSankey(sankey, columns) }
  return null
}

function fitted(chart: Flowchart, columns: number): Rows {
  const rows = drawFlowchart(chart)
  const width = Math.max(0, ...rows.map(rowWidth))
  if (width > columns && (chart.direction === 'LR' || chart.direction === 'RL')) {
    const tall = drawFlowchart(chart, chart.direction === 'LR' ? 'TD' : 'BT')
    if (Math.max(0, ...tall.map(rowWidth)) < width) return tall
  }
  return rows
}

export function hasMermaid(text: string): boolean {
  return new RegExp(FENCE.source, 'm').test(text)
}

// The reply in order: markdown between the diagrams; a block it cannot draw stays markdown.
export function splitMermaid(text: string, columns?: number): Segment[] {
  const out: Segment[] = []
  let from = 0
  const keep = (to: number) => {
    const words = text.slice(from, to).replace(/^\s*\n|\n\s*$/g, '')
    if (words.trim()) out.push({ kind: 'markdown', text: words })
  }
  for (const m of text.matchAll(FENCE)) {
    let drawn: ReturnType<typeof drawMermaid> = null
    try {
      drawn = drawMermaid(m[2]!, columns)
    } catch {
      drawn = null
    }
    if (!drawn || drawn.rows.length === 0) continue
    keep(m.index!)
    out.push({ kind: 'diagram', title: drawn.title, rows: drawn.rows, source: m[2]! })
    from = m.index! + m[0].length
  }
  keep(text.length)
  return out
}
