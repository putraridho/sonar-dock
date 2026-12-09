// Mermaid entity-relationship diagrams, read as flowcharts: each entity a box with its name over
// a rule, then a row per attribute (type, name, keys); each relationship a line whose label
// carries the verb and the cardinality at both ends, `places (1 : 0..n)`, dotted if non-identifying.

import { DIVIDER } from './flowchart'
import type { Direction, FlowEdge, FlowNode, Flowchart } from './flowchart'
import { textWidth } from './canvas'
import type { Stroke } from './canvas'

const HEADER = /^erDiagram\s*;?\s*$/
const DIRECTION = /^direction\s+(TB|TD|BT|LR|RL)\s*$/i
const NAME = '"[^"]+"|[\\p{L}\\p{N}_][\\p{L}\\p{N}_-]*'
// `Name`, `Name["Label"]` or `Name [Label]`, then maybe a `{` that opens its attributes.
const ENTITY = new RegExp(`^(${NAME})\\s*(?:\\[\\s*"?([^"\\]]*?)"?\\s*\\])?\\s*(\\{)?\\s*(\\})?$`, 'u')
const MARK = '\\|o|o\\||\\|\\||\\}o|o\\{|\\}\\||\\|\\{'
// `A ||--o{ B : places`: each end's mark, the line (`--` identifying, `..` not), the verb.
const RELATION = new RegExp(`^(${NAME})\\s*(${MARK})(--|\\.\\.)(${MARK})\\s*(${NAME})\\s*(?::\\s*(.*))?$`, 'u')
const SKIPPED = /^(classDef|class|style|click|link|callback|accTitle|accDescr|title)\s/

const unquoted = (s: string) => s.trim().replace(/^"([\s\S]*)"$/, '$1').trim()
// A mark's reading: a brace means many, an `o` means a floor of none.
const COUNT = (mark: string) => (mark.includes('{') || mark.includes('}') ? (mark.includes('o') ? '0..n' : '1..n') : mark.includes('o') ? '0..1' : '1')

type Entity = { name: string; rows: [type: string, name: string, keys: string][] }

export function parseEr(source: string): Flowchart | null {
  const lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  if (!HEADER.test(lines[0] ?? '')) return null
  let direction: Direction = 'TD'
  const entities = new Map<string, Entity>()
  const edges: FlowEdge[] = []
  const entity = (raw: string, alias?: string) => {
    const id = unquoted(raw)
    const known = entities.get(id)
    if (!known) entities.set(id, { name: alias?.trim() || id, rows: [] })
    else if (alias?.trim()) known.name = alias.trim()
    return id
  }
  // `string name PK, FK "comment"`: the type, the name and the keys; the comment is left out.
  const attribute = (id: string, text: string) => {
    const [type, name, ...rest] = text.replace(/\s*"[^"]*"\s*$/, '').split(/[\s,]+/).filter(Boolean)
    if (type && name) entities.get(id)!.rows.push([type, name, rest.filter(k => /^(PK|FK|UK)$/i.test(k)).join(', ')])
  }

  let open: string | null = null
  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null
    if (open !== null) {
      if (line.startsWith('}')) open = null
      else attribute(open, line)
      continue
    }
    if (SKIPPED.test(line)) continue
    if ((m = DIRECTION.exec(line))) {
      const dir = m[1]!.toUpperCase()
      direction = dir === 'TB' ? 'TD' : (dir as Direction)
    } else if ((m = RELATION.exec(line))) {
      const stroke: Stroke = m[3] === '..' ? 'dotted' : 'solid'
      const verb = unquoted(m[6] ?? '')
      const label = `${verb ? `${verb} ` : ''}(${COUNT(m[2]!)} : ${COUNT(m[4]!)})`
      edges.push({ from: entity(m[1]!), to: entity(m[5]!), label, stroke, head: 'none', isBoth: false })
    } else if ((m = ENTITY.exec(line))) {
      const id = entity(m[1]!, m[2])
      if (m[3] && !m[4]) open = id
    }
  }

  const pad = (text: string, width: number) => text + ' '.repeat(Math.max(0, width - textWidth(text)))
  const nodes: FlowNode[] = [...entities.entries()].map(([id, e]) => {
    const typeW = Math.max(0, ...e.rows.map(r => textWidth(r[0])))
    const nameW = Math.max(0, ...e.rows.map(r => textWidth(r[1])))
    const rows = e.rows.map(([type, name, keys]) => `${pad(type, typeW)} ${keys ? `${pad(name, nameW)} ${keys}` : name}`)
    return { id, shape: 'class', lines: [e.name, ...(rows.length ? [DIVIDER, ...rows] : [])] }
  })
  return nodes.length ? { direction, nodes, edges } : null
}
