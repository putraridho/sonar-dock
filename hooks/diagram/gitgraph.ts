// Mermaid git graphs as cells, top to bottom whatever the header's direction: a column per branch
// under its name, each in its own ink; a commit a dot in its branch's column (◆ highlighted, ✕
// reverted), one per row in the order they were made, its id and `[tag]` beside it; a branch
// leaving its parent, and a merge or cherry-pick coming in, as box-drawing lines on a row between.

import { Canvas, DOWN, LEFT, RIGHT, SOLID, UP, clip, textWidth } from './canvas'
import type { Ink, Rows } from './canvas'
import { SLICE_INKS } from './pie'

type CommitType = 'NORMAL' | 'HIGHLIGHT' | 'REVERSE'
type Commit = {
  id: string
  tag: string
  type: CommitType
  /** What a commit with no id of its own says: a merge names its branch, a cherry-pick its source. */
  note: string
  /** Its branch, by the order the branches were made in. */
  branch: number
  /** The commits it follows, by index: the branch's last, and for a merge or cherry-pick the one brought in. */
  parents: number[]
}
export type GitGraph = { direction: 'LR' | 'TB' | 'BT'; branches: { name: string; order: number }[]; commits: Commit[] }

const HEADER = /^gitGraph(?:\s+(LR|TB|BT))?\s*:?$/
const COMMAND = /^(commit|branch|checkout|switch|merge|cherry-pick)(?:\s+(.*))?$/
const NAME = /^("[^"]+"|[^\s"]+)\s*(.*)$/
const ATTRIBUTE = /\s*(\w+)\s*:\s*(?:"([^"]*)"|(\S+))/y
const TYPES: readonly string[] = ['NORMAL', 'HIGHLIGHT', 'REVERSE']
const MAIN = 'main'
const MIN_GAP = 4
const LABEL_ROOM = 12

// `id: "x" tag: v1` as a record, or null if anything else is in it or a key is not one of `allowed`.
function attributes(text: string, allowed: readonly string[]): Record<string, string> | null {
  const found: Record<string, string> = {}
  ATTRIBUTE.lastIndex = 0
  let at = 0
  while (at < text.length) {
    ATTRIBUTE.lastIndex = at
    const m = ATTRIBUTE.exec(text)
    if (!m || !allowed.includes(m[1]!)) return null
    found[m[1]!] = m[2] ?? m[3]!
    at = ATTRIBUTE.lastIndex
  }
  return found
}

const unquoted = (s: string) => s.replace(/^"([\s\S]*)"$/, '$1')

export function parseGitGraph(source: string): GitGraph | null {
  let lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  // A front matter block of config ahead of the header.
  if (lines[0] === '---') {
    const end = lines.indexOf('---', 1)
    if (end < 0) return null
    lines = lines.slice(end + 1)
  }
  const head = HEADER.exec(lines[0] ?? '')
  if (!head) return null
  const graph: GitGraph = { direction: (head[1] as GitGraph['direction'] | undefined) ?? 'LR', branches: [{ name: MAIN, order: 0 }], commits: [] }
  // Each branch's last commit (-1 before it has one), and the branch checked out.
  const heads = [-1]
  let current = 0
  const ids = new Map<string, number>()
  const branchNamed = (raw: string) => graph.branches.findIndex(b => b.name === unquoted(raw))

  const add = (commit: Omit<Commit, 'branch' | 'parents'>, parents: number[]): void => {
    graph.commits.push({ ...commit, branch: current, parents })
    heads[current] = graph.commits.length - 1
  }

  let isInOptions = false
  for (const line of lines.slice(1)) {
    // The older `options` block (a JSON object up to `end`) is left out.
    if (isInOptions) {
      isInOptions = line !== 'end'
      continue
    }
    if (line === 'options') {
      isInOptions = true
      continue
    }
    if (/^(accTitle|accDescr)\b/.test(line)) continue
    const m = COMMAND.exec(line)
    if (!m) return null
    const [command, rest = ''] = [m[1]!, (m[2] ?? '').trim()]
    if (command === 'commit') {
      const a = attributes(rest, ['id', 'tag', 'type', 'msg'])
      const type = (a?.type ?? 'NORMAL').toUpperCase()
      if (!a || !TYPES.includes(type) || (a.id !== undefined && ids.has(a.id))) return null
      if (a.id !== undefined) ids.set(a.id, graph.commits.length)
      add({ id: a.id ?? '', tag: a.tag ?? '', type: type as CommitType, note: '' }, heads[current]! >= 0 ? [heads[current]!] : [])
    } else if (command === 'branch') {
      const named = NAME.exec(rest)
      if (!named || branchNamed(named[1]!) >= 0) return null
      const order = /^order\s*:\s*(-?\d+)$/.exec(named[2]!)
      if (named[2] && !order) return null
      graph.branches.push({ name: unquoted(named[1]!), order: order ? Number(order[1]) : graph.branches.length })
      heads.push(heads[current]!)
      current = graph.branches.length - 1
    } else if (command === 'checkout' || command === 'switch') {
      const named = NAME.exec(rest)
      const to = named && !named[2] ? branchNamed(named[1]!) : -1
      if (to < 0) return null
      current = to
    } else if (command === 'merge') {
      const named = NAME.exec(rest)
      const from = named ? branchNamed(named[1]!) : -1
      const a = named ? attributes(named[2]!, ['id', 'tag', 'type']) : null
      const type = (a?.type ?? 'NORMAL').toUpperCase()
      if (!named || !a || from < 0 || from === current || heads[from]! < 0 || heads[current]! < 0 || !TYPES.includes(type) || (a.id !== undefined && ids.has(a.id))) return null
      if (a.id !== undefined) ids.set(a.id, graph.commits.length)
      add({ id: a.id ?? '', tag: a.tag ?? '', type: type as CommitType, note: `merge ${graph.branches[from]!.name}` }, [heads[current]!, heads[from]!])
    } else {
      const a = attributes(rest, ['id', 'tag', 'parent'])
      const picked = a?.id === undefined ? undefined : ids.get(a.id)
      if (!a || picked === undefined || graph.commits[picked]!.branch === current || heads[current]! < 0) return null
      add({ id: '', tag: a.tag ?? '', type: 'NORMAL', note: `cherry-pick ${a.id}` }, [heads[current]!, picked])
    }
  }
  return graph.commits.length ? graph : null
}

// The cells of a line joined as it is drawn: which ways it runs, and in whose ink.
type Piece = { bits: number; ink: Ink }

export function drawGitGraph(graph: GitGraph, columns = Infinity): Rows {
  // Branches left to right by their order, made-first first among equals.
  const byOrder = graph.branches.map((_, i) => i).sort((a, b) => graph.branches[a]!.order - graph.branches[b]!.order || a - b)
  const lanes = byOrder.length
  const laneOf = (commit: number) => byOrder.indexOf(graph.commits[commit]!.branch)
  const inkOf = (lane: number): Ink => SLICE_INKS[lane % SLICE_INKS.length]!

  // The room between two columns: the longest name and a little, or less as the columns run short.
  const names = byOrder.map(b => graph.branches[b]!.name)
  const longest = Math.max(...names.map(textWidth))
  let gap = lanes > 1 ? longest + 2 : 0
  if (lanes > 1 && Number.isFinite(columns)) gap = Math.min(gap, Math.floor((columns - LABEL_ROOM - 1) / (lanes - 1)))
  if (lanes > 1) gap = Math.max(MIN_GAP, gap)
  const xOf = (lane: number) => lane * gap
  const labelX = xOf(lanes - 1) + 3

  // Rows: the names, then each commit on a row of its own, with one before it for the lines of a
  // branch leaving or a merge arriving.
  const row: number[] = []
  const via: (number | undefined)[] = []
  let y = 1
  graph.commits.forEach((c, i) => {
    if (c.parents.some(p => laneOf(p) !== laneOf(i))) via[i] = y++
    row[i] = y++
  })

  const pieces = new Map<string, Piece>()
  const join = (x: number, at: number, bits: number, ink: Ink) => {
    const key = `${x},${at}`
    const piece = pieces.get(key)
    if (piece) piece.bits |= bits
    else pieces.set(key, { bits, ink })
  }
  // A column runs from its first commit to its last.
  for (let lane = 0; lane < lanes; lane++) {
    const mine = graph.commits.map((_, i) => i).filter(i => laneOf(i) === lane).map(i => row[i]!)
    for (let at = Math.min(...mine); at <= Math.max(...mine); at++) join(xOf(lane), at, (at > Math.min(...mine) ? UP : 0) | (at < Math.max(...mine) ? DOWN : 0), inkOf(lane))
  }
  // From a parent down to the row before its child, across, and down into the child.
  const route = (parent: number, child: number, ink: Ink) => {
    const [xs, ys, xt, yt, yc] = [xOf(laneOf(parent)), row[parent]!, xOf(laneOf(child)), row[child]!, via[child]!]
    if (xs === xt) return
    for (let at = ys; at <= yc; at++) join(xs, at, (at > ys ? UP : 0) | (at < yc ? DOWN : 0), ink)
    for (let x = Math.min(xs, xt); x <= Math.max(xs, xt); x++) join(x, yc, (x > Math.min(xs, xt) ? LEFT : 0) | (x < Math.max(xs, xt) ? RIGHT : 0), ink)
    for (let at = yc; at <= yt; at++) join(xt, at, (at > yc ? UP : 0) | (at < yt ? DOWN : 0), ink)
  }
  graph.commits.forEach((c, i) => {
    c.parents.forEach((p, k) => route(p, i, inkOf(k === 0 ? laneOf(i) : laneOf(p))))
  })

  const labels = graph.commits.map(c => ({ id: c.id || c.note, isNote: !c.id, tag: c.tag ? `[${c.tag}]` : '' }))
  const labelW = Math.max(0, ...labels.map(l => textWidth(l.id) + (l.tag ? 1 + textWidth(l.tag) : 0)))
  const canvas = new Canvas(Math.max(labelX + labelW, xOf(lanes - 1) + textWidth(names[lanes - 1]!), 1), y)
  for (const [key, piece] of pieces) {
    const [x, at] = key.split(',').map(Number) as [number, number]
    canvas.put(x, at, SOLID[piece.bits] ?? '┼', piece.ink)
  }

  names.forEach((name, lane) => canvas.text(xOf(lane), 0, clip(name, lane < lanes - 1 ? gap - 1 : Number.isFinite(columns) ? Math.max(1, columns - xOf(lane)) : Infinity), inkOf(lane)))

  graph.commits.forEach((c, i) => {
    const lane = laneOf(i)
    canvas.put(xOf(lane), row[i]!, c.type === 'HIGHLIGHT' ? '◆' : c.type === 'REVERSE' ? '✕' : '●', inkOf(lane))
    // The id, then the tag, cut to the columns that are left.
    let room = Number.isFinite(columns) ? Math.max(1, columns - labelX) : Infinity
    let x = labelX
    const { id, isNote, tag } = labels[i]!
    for (const [text, ink] of [[id, isNote ? 'edge' : inkOf(lane)], [tag, 'note']] as const) {
      if (!text || room <= 0) continue
      const shown = clip(text, room)
      canvas.text(x, row[i]!, shown, ink)
      x += textWidth(shown) + 1
      room -= textWidth(shown) + 1
    }
  })
  return canvas.rows()
}
