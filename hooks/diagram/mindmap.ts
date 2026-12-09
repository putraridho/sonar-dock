// Mermaid mindmaps as a tree: the root in a box, then its branches down the page, each level of
// depth in its own series color. The shape around a node's text (`((x))`, `[x]`, `{{x}}`,
// `))x((` and the rest) is dropped, as are icons and classes; the indentation says who is whose.

import { Canvas, clip, textWidth } from './canvas'
import type { Rows } from './canvas'
import { SLICE_INKS } from './pie'

export type MindNode = { text: string; children: MindNode[] }

// `id` and a shape around the text: ((x)) (x) [x] {{x}} ))x(( )x(
const SHAPE = /^[^\s()[\]{}]*(?:\(\(|\)\)|\{\{|\(|\[|\))(.*?)(?:\)\)|\(\(|\}\}|\)|\]|\()$/
const ROOT_PAD = 2

const unwrapped = (text: string) =>
  text.replace(/^"([\s\S]*)"$/, '$1').replace(/^`([\s\S]*)`$/, '$1').replace(/<br\s*\/?>/gi, ' ').trim()

export function parseMindmap(source: string): MindNode | null {
  const lines = source.replace(/\t/g, '    ').split('\n').map(l => l.replace(/%%.*$/, '').trimEnd()).filter(l => l.trim())
  if (!/^mindmap\s*$/.test(lines[0] ?? '')) return null
  let root: MindNode | null = null
  const stack: { indent: number; node: MindNode }[] = []
  for (const line of lines.slice(1)) {
    const body = line.trim()
    if (body.startsWith('::')) continue
    const indent = line.length - line.trimStart().length
    const bare = body.replace(/\s*:::\S+$/, '')
    const text = unwrapped(SHAPE.exec(bare)?.[1] ?? bare)
    if (!text) return null
    const node: MindNode = { text, children: [] }
    while (stack.length && stack[stack.length - 1]!.indent >= indent) stack.pop()
    const parent = stack[stack.length - 1]
    if (parent) parent.node.children.push(node)
    else if (root) return null
    else root = node
    stack.push({ indent, node })
  }
  return root
}

export function drawMindmap(root: MindNode, columns = Infinity): Rows {
  const entries: { prefix: string; text: string; depth: number }[] = []
  const walk = (nodes: MindNode[], prefix: string, depth: number) =>
    nodes.forEach((node, i) => {
      const last = i === nodes.length - 1
      entries.push({ prefix: prefix + (last ? '└─ ' : '├─ '), text: node.text, depth })
      walk(node.children, prefix + (last ? '   ' : '│  '), depth + 1)
    })
  walk(root.children, '', 1)

  const title = clip(root.text, Math.max(1, columns - 4))
  const wide = (e: { prefix: string; text: string }) => ROOT_PAD + textWidth(e.prefix) + textWidth(e.text)
  const room = (prefix: string) => Math.max(2, columns - ROOT_PAD - textWidth(prefix))
  const shown = entries.map(e => ({ ...e, text: clip(e.text, room(e.prefix)) }))
  const canvas = new Canvas(Math.max(textWidth(title) + 4, ...shown.map(wide)), 3 + shown.length)

  canvas.box(0, 0, textWidth(title) + 4, 3, '╭╮╰╯')
  canvas.text(2, 1, title, 'label')
  if (shown.length) canvas.put(ROOT_PAD, 2, '┬', 'box')
  shown.forEach((e, i) => {
    canvas.text(ROOT_PAD, 3 + i, e.prefix, 'edge')
    canvas.text(ROOT_PAD + textWidth(e.prefix), 3 + i, e.text, SLICE_INKS[(e.depth - 1) % SLICE_INKS.length]!)
  })
  return canvas.rows()
}
