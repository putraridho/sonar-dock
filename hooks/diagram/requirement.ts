// Mermaid requirement diagrams, read as flowcharts: each requirement or element a box with its
// kind and name over a rule, then its fields; each relation a dotted line labelled `«satisfies»`,
// the arrow at the end it points to.

import { DIVIDER } from './flowchart'
import type { Direction, FlowEdge, FlowNode, Flowchart } from './flowchart'

const HEADER = /^requirementDiagram\s*;?\s*$/
const DIRECTION = /^direction\s+(TB|TD|BT|LR|RL)\s*$/i
const NAME = '"[^"]+"|[\\p{L}\\p{N}_][\\p{L}\\p{N}_.-]*'
const KINDS = 'requirement|functionalRequirement|interfaceRequirement|performanceRequirement|physicalRequirement|designConstraint|element'
// `functionalRequirement name {`, with the brace maybe on the next line, or closing at once.
const OPEN = new RegExp(`^(${KINDS})\\s+(${NAME})\\s*(?::::[\\w-]+)?\\s*(\\{)?\\s*(\\})?$`, 'u')
const TYPES = 'contains|copies|derives|satisfies|verifies|refines|traces'
// `a - satisfies -> b`, and `b <- satisfies - a`, which is the same relation.
const FORWARD = new RegExp(`^(${NAME})\\s+-\\s+(${TYPES})\\s+->\\s+(${NAME})$`, 'u')
const BACKWARD = new RegExp(`^(${NAME})\\s+<-\\s+(${TYPES})\\s+-\\s+(${NAME})$`, 'u')
const FIELD = /^(\w+)\s*:\s*(.*)$/
const SKIPPED = /^(classDef|class|style|accTitle|accDescr|title)\b/
const FIELDS: Readonly<Record<string, readonly string[]>> = {
  requirement: ['id', 'text', 'risk', 'verifymethod'],
  element: ['type', 'docref'],
}
const WRAP = 40

const unquoted = (s: string) => s.trim().replace(/^"([\s\S]*)"$/, '$1').trim()

// `key: words` over as many rows as it takes to stay within `WRAP`, the rest indented under the words.
function wrapped(key: string, value: string): string[] {
  const head = `${key}: `
  const out: string[] = []
  let row = ''
  for (const word of value.split(/\s+/).filter(Boolean)) {
    if (row && head.length + row.length + 1 + word.length > WRAP) {
      out.push(row)
      row = word
    } else row = row ? `${row} ${word}` : word
  }
  out.push(row)
  return out.map((r, i) => `${i ? ' '.repeat(head.length) : head}${r}`.trimEnd())
}

type Box = { kind: string; name: string; fields: [string, string][] }

export function parseRequirements(source: string): Flowchart | null {
  const lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  if (!HEADER.test(lines[0] ?? '')) return null
  let direction: Direction = 'TD'
  const boxes = new Map<string, Box>()
  const edges: FlowEdge[] = []
  const box = (raw: string, kind = '') => {
    const id = unquoted(raw)
    const known = boxes.get(id)
    if (!known) boxes.set(id, { kind, name: id, fields: [] })
    else if (kind) known.kind = kind
    return id
  }
  const relate = (from: string, type: string, to: string) =>
    edges.push({ from: box(from), to: box(to), label: `«${type}»`, stroke: 'dotted', head: 'arrow', isBoth: false })

  let open: string | null = null
  let pending: string | null = null
  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null
    if (open !== null) {
      if (line.startsWith('}')) open = null
      else if ((m = FIELD.exec(line))) {
        const b = boxes.get(open)!
        const allowed = FIELDS[b.kind === 'element' ? 'element' : 'requirement']!
        if (allowed.includes(m[1]!)) b.fields.push([m[1]!, unquoted(m[2]!)])
      }
      continue
    }
    if (pending !== null) {
      if (line === '{') open = pending
      pending = null
      if (open !== null) continue
    }
    if (SKIPPED.test(line)) continue
    if ((m = DIRECTION.exec(line))) {
      const dir = m[1]!.toUpperCase()
      direction = dir === 'TB' ? 'TD' : (dir as Direction)
    } else if ((m = OPEN.exec(line))) {
      const id = box(m[2]!, m[1])
      if (m[3] && !m[4]) open = id
      else if (!m[3]) pending = id
    } else if ((m = FORWARD.exec(line))) relate(m[1]!, m[2]!, m[3]!)
    else if ((m = BACKWARD.exec(line))) relate(m[3]!, m[2]!, m[1]!)
  }
  if (open !== null) return null

  const nodes: FlowNode[] = [...boxes.entries()].map(([id, b]) => {
    const fields = b.fields.flatMap(([key, value]) => wrapped(key === 'verifymethod' ? 'verify' : key, value))
    return { id, shape: 'class', lines: [...(b.kind ? [`«${b.kind}»`] : []), b.name, ...(fields.length ? [DIVIDER, ...fields] : [])] }
  })
  return nodes.length ? { direction, nodes, edges } : null
}
