// Mermaid C4 diagrams, read as flowcharts: each person, system, container or component a box
// with its kind tag (`[container: Go]`), its label and its description; boundaries are flattened,
// their name noted in the boxes inside; each relation a labelled line.

import type { FlowEdge, FlowNode, Flowchart } from './flowchart'

export type C4 = Flowchart & { title: string }

const HEADER = /^C4(?:Context|Container|Component|Dynamic|Deployment)\s*;?\s*$/
const TITLE = /^title\s*:?\s+(.+)$/
const CALL = /^([A-Za-z_]\w*)\s*\((.*)$/
const ELEMENT = /^(Person|System|Container|Component)(Db|Queue)?(_Ext)?$/
const BOUNDARY = /^(?:(?:Enterprise|System|Container)_)?Boundary$/
const DEPLOYMENT = /^(?:Deployment_)?Node(?:_[LR])?$/
const RELATION = /^(Bi)?Rel(Index)?(?:_(\w+))?$/
const WRAP = 32

const unquoted = (s: string) => s.trim().replace(/^"([\s\S]*)"$/, '$1').trim()

// A call's arguments from just after its `(`, and what follows the `)`; null if it never closes.
function callArgs(text: string): { args: string[]; rest: string } | null {
  const args: string[] = []
  let current = ''
  let isQuoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!
    if (ch === '"') isQuoted = !isQuoted
    if (ch === ',' && !isQuoted) {
      args.push(current)
      current = ''
    } else if (ch === ')' && !isQuoted) {
      args.push(current)
      return { args: args.map(a => a.trim()), rest: text.slice(i + 1).trim() }
    } else current += ch
  }
  return null
}

// A description over rows of at most `WRAP` columns.
function wrapped(text: string): string[] {
  const out: string[] = []
  let row = ''
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (row && row.length + 1 + word.length > WRAP) {
      out.push(row)
      row = word
    } else row = row ? `${row} ${word}` : word
  }
  if (row) out.push(row)
  return out
}

export function parseC4(source: string): C4 | null {
  const lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  if (!HEADER.test(lines[0] ?? '')) return null
  let title = ''
  const nodes = new Map<string, FlowNode>()
  const edges: FlowEdge[] = []
  const boundaries: string[] = []
  let pending: string | null = null

  const element = (id: string, tag: string, label: string, descr: string, boundary: string | undefined) => {
    const note = boundary ? [`(in ${boundary})`] : []
    nodes.set(id, { id, shape: tag.startsWith('[person') || tag.startsWith('[external person') ? 'round' : 'rect', lines: [tag, label || id, ...wrapped(descr), ...note] })
  }
  // An alias a relation names but no element declares still gets a box.
  const alias = (id: string) => {
    if (!nodes.has(id)) nodes.set(id, { id, shape: 'rect', lines: [id] })
    return id
  }

  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null
    if (line === '}') {
      boundaries.pop()
      pending = null
      continue
    }
    if (line === '{') {
      boundaries.push(pending ?? '')
      pending = null
      continue
    }
    pending = null
    if ((m = TITLE.exec(line))) {
      title = unquoted(m[1]!)
      continue
    }
    if (!(m = CALL.exec(line))) continue
    const call = callArgs(m[2]!)
    if (!call) return null
    const name = m[1]!
    const opens = call.rest.startsWith('{')
    // `$techn="Go"` and the like name an argument; the rest are read by position.
    const named = new Map<string, string>()
    const args: string[] = []
    for (const a of call.args) {
      const n = /^\$(\w+)\s*=\s*([\s\S]*)$/.exec(a)
      if (n) named.set(n[1]!.toLowerCase(), unquoted(n[2]!))
      else args.push(unquoted(a))
    }
    const arg = (i: number, key?: string) => (key && named.get(key)) ?? args[i] ?? ''
    const boundary = boundaries.filter(Boolean).at(-1)

    let e: RegExpExecArray | null
    if ((e = ELEMENT.exec(name))) {
      const [, base, kind, ext] = e
      const hasTech = base === 'Container' || base === 'Component'
      const tech = hasTech ? arg(2, 'techn') : ''
      const descr = arg(hasTech ? 3 : 2, 'descr')
      const words = `${ext ? 'external ' : ''}${base!.toLowerCase()}${kind ? ` ${kind.toLowerCase()}` : ''}${tech ? `: ${tech}` : ''}`
      element(arg(0), `[${words}]`, arg(1, 'label'), descr, boundary)
    } else if (BOUNDARY.test(name) || (DEPLOYMENT.test(name) && opens)) {
      if (opens) boundaries.push(arg(1, 'label') || arg(0))
      else pending = arg(1, 'label') || arg(0)
    } else if (DEPLOYMENT.test(name)) {
      const type = arg(2, 'type')
      element(arg(0), `[node${type ? `: ${type}` : ''}]`, arg(1, 'label'), arg(3, 'descr'), boundary)
    } else if ((e = RELATION.exec(name))) {
      const at = e[2] ? 1 : 0
      const [from, to] = [alias(arg(at)), alias(arg(at + 1))]
      const tech = arg(at + 3, 'techn')
      const label = `${e[2] ? `${arg(0)}. ` : ''}${arg(at + 2, 'label')}${tech ? ` [${tech}]` : ''}`.trim()
      const isBack = Boolean(e[3]?.includes('Back'))
      edges.push({ from: isBack ? to : from, to: isBack ? from : to, label, stroke: 'solid', head: 'arrow', isBoth: Boolean(e[1]) })
    }
  }
  return nodes.size ? { title, direction: 'TD', nodes: [...nodes.values()], edges } : null
}
