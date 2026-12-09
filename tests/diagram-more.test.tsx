import { describe, expect, test } from 'claude-code/testing'

import { drawMermaid, splitMermaid } from '../hooks/diagram'
import type { Rows } from '../hooks/diagram'
import { parseBlocks } from '../hooks/diagram/block'
import { parseC4 } from '../hooks/diagram/c4'
import { rowWidth } from '../hooks/diagram/canvas'
import { parseRequirements } from '../hooks/diagram/requirement'
import { parseSankey } from '../hooks/diagram/sankey'

const lines = (rows: Rows) => rows.map(r => r.map(x => x.text).join(''))
const widest = (rows: Rows) => Math.max(...rows.map(rowWidth))

// Every square box in the rows: its right edge under its top-right corner all the way down, its
// bottom-right corner where the left one's row ends. Returns how many boxes there were.
function boxesAlign(rows: Rows): number {
  const text = lines(rows).map(l => [...l])
  let count = 0
  text.forEach((row, y) => {
    row.forEach((ch, x) => {
      if (ch !== '┌') return
      const right = row.indexOf('┐', x + 1)
      expect(right).toBeGreaterThan(x)
      let h = y + 1
      while (text[h]?.[x] !== '└') {
        expect('│├').toContain(text[h]?.[x] ?? '?')
        expect('│┤').toContain(text[h]?.[right] ?? '?')
        h++
      }
      expect(text[h]![right]).toBe('┘')
      expect(row.slice(x, right + 1).every(c => c !== ' ')).toBe(true)
      count++
    })
  })
  return count
}

describe('block diagrams', () => {
  const source = 'block-beta\n  columns 3\n  a["Frontend"] b:2\n  space c(("Cache")) d\n  e["A long block label"]:3\n  a --> b\n  a -- "calls" --> c\n  c --- d'

  test('parses the columns, the blocks with their spans and shapes, spaces, and the links', async () => {
    const diagram = parseBlocks(source)!
    expect(diagram.columns).toBe(3)
    expect(diagram.cells.map(c => [c.id, c.lines.join(' '), c.span])).toEqual([
      ['a', 'Frontend', 1], ['b', 'b', 2], [null, '', 1], ['c', 'Cache', 1], ['d', 'd', 1], ['e', 'A long block label', 3],
    ])
    expect(diagram.links).toEqual([
      { from: 'a', to: 'b', label: '', hasHead: true },
      { from: 'a', to: 'c', label: 'calls', hasHead: true },
      { from: 'c', to: 'd', label: '', hasHead: false },
    ])
  })

  test('a grid of boxes, left to right and wrapping; a span is as wide as its columns', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('block')
    expect(boxesAlign(drawn.rows)).toBe(5)
    const at = (word: string) => text.findIndex(l => l.includes(word))
    expect(at('Frontend')).toBe(at(' b '))
    expect(at('Cache')).toBe(at(' d '))
    expect(at('Frontend')).toBeLessThan(at('Cache'))
    expect(at('Cache')).toBeLessThan(at('A long block label'))
    // The space leaves the cell under Frontend empty; the third row's block spans the whole grid.
    expect(text[at('Cache')]!.indexOf('Cache')).toBeGreaterThan(text[at('Frontend')]!.indexOf('Frontend'))
    expect(text[at('Cache') - 1]!.startsWith(' ')).toBe(true)
    expect(text[at('A long block label')]!.indexOf('│')).toBe(0)
    expect(text[at(' b ')]!.indexOf('b')).toBeGreaterThan(text[at('Frontend')]!.indexOf('│', 1))
  })

  test('the links are listed under the grid, with their words, and a plain line has no head', async () => {
    const text = lines(drawMermaid(source)!.rows)
    expect(text).toContain('Frontend ──▶ b')
    expect(text).toContain('Frontend ──▶ Cache  calls')
    expect(text).toContain('Cache ─── d')
    const last = text.findIndex(l => l.includes('└') && l.includes('┘'))
    expect(text.findIndex(l => l.startsWith('Frontend ──▶'))).toBeGreaterThan(last)
  })

  test('without columns the blocks go in one row; nested groups are flattened; styling is skipped', async () => {
    const one = drawMermaid('block-beta\n  a b c')!
    expect(lines(one.rows).filter(l => l.includes('│')).length).toBe(1)
    const nested = drawMermaid('block-beta\n  columns 2\n  block:g\n    columns 5\n    x y\n  end\n  z\n  classDef k fill:#f9f\n  class x k\n  style y fill:#fff')!
    expect(boxesAlign(nested.rows)).toBe(3)
    expect(lines(nested.rows).join('\n')).not.toContain('fill')
  })

  test('the columns narrow the boxes and cut the labels', async () => {
    for (const columns of [24, 30, 40]) {
      const drawn = drawMermaid(source, columns)!
      expect(widest(drawn.rows)).toBeLessThanOrEqual(columns)
      expect(boxesAlign(drawn.rows)).toBe(5)
    }
    expect(lines(drawMermaid(source, 30)!.rows).join('\n')).toContain('…')
  })

  test('malformed input stays as code', async () => {
    for (const bad of ['block-beta', 'block-beta\n  columns 2', 'block-beta\n  a["open', 'block-beta\n  a -->', 'block-beta\n  a --> --> b', 'block-beta\n  space --> a', 'block-beta\n  a ? b']) {
      expect(drawMermaid(bad)).toBe(null)
    }
  })
})

describe('requirement diagrams', () => {
  const source = [
    'requirementDiagram',
    '  requirement test_req {',
    '    id: 1',
    '    text: "the test text that is rather long and has to wrap around somewhere"',
    '    risk: high',
    '    verifymethod: test',
    '  }',
    '  functionalRequirement fr {',
    '    id: 1.1',
    '  }',
    '  element test_entity {',
    '    type: simulation',
    '    docref: reqs/entity',
    '  }',
    '  test_entity - satisfies -> test_req',
    '  fr <- derives - test_req',
  ].join('\n')

  test('a box per requirement or element: kind and name over a rule, then its fields', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('requirement')
    expect(boxesAlign(drawn.rows)).toBe(3)
    for (const word of ['«requirement»', 'test_req', '«functionalRequirement»', '«element»', 'test_entity', 'id: 1.1', 'risk: high', 'verify: test', 'type: simulation', 'docref: reqs/entity']) {
      expect(text.join('\n')).toContain(word)
    }
    const at = (word: string) => text.findIndex(l => l.includes(word))
    expect(at('«requirement»')).toBeLessThan(at('test_req'))
    expect(at('test_req')).toBeLessThan(text.findIndex((l, i) => i > at('test_req') && l.startsWith('├')))
    expect(text.join('\n')).not.toContain('"')
  })

  test('long text wraps, the rest indented under the words', async () => {
    const text = lines(drawMermaid(source)!.rows)
    const first = text.findIndex(l => l.includes('text: the test text'))
    expect(first).toBeGreaterThan(0)
    expect(text[first + 1]).toMatch(/│ {7}and has to wrap/)
    expect(Math.max(...text.map(l => [...l].length))).toBeLessThan(60)
  })

  test('a relation is a dotted line with its type, the arrow at the end it points to, either way round', async () => {
    const parsed = parseRequirements(source)!
    expect(parsed.edges.map(e => [e.from, e.to, e.label])).toEqual([
      ['test_entity', 'test_req', '«satisfies»'],
      ['test_req', 'fr', '«derives»'],
    ])
    const text = lines(drawMermaid(source)!.rows)
    const at = (word: string) => text.findIndex(l => l.includes(word))
    expect(at('test_entity')).toBeLessThan(at('«satisfies»'))
    expect(at('«satisfies»')).toBeLessThan(at('test_req'))
    expect(at('test_req')).toBeLessThan(at('«derives»'))
    expect(at('«derives»')).toBeLessThan(at('«functionalRequirement»'))
    expect(text.join('\n')).toMatch(/┊/)
    expect(text.join('\n').match(/▼/g)!.length).toBe(2)
  })

  test('direction, styling and a brace on the next line are read; a name only in a relation still gets a box', async () => {
    const drawn = drawMermaid('requirementDiagram\n  direction LR\n  designConstraint dc\n  {\n    id: 7\n  }\n  style dc fill:#f9f\n  dc - refines -> ghost')!
    const text = lines(drawn.rows).join('\n')
    expect(text).toContain('«designConstraint»')
    expect(text).toContain('id: 7')
    expect(text).toContain('ghost')
    expect(text).toContain('refines')
    expect(text).toContain('▶')
    expect(text).not.toContain('fill')
  })

  test('malformed input stays as code', async () => {
    expect(drawMermaid('requirementDiagram')).toBe(null)
    expect(drawMermaid('requirementDiagram\n  requirement r {\n    id: 1')).toBe(null)
    expect(drawMermaid('requirementDiagram\n  nonsense here')).toBe(null)
    expect(parseRequirements('erDiagram\n  A ||--o{ B : has')).toBe(null)
  })
})

describe('C4 diagrams', () => {
  const source = [
    'C4Context',
    '  title System Context for Banking',
    '  Person(customer, "Customer", "A bank customer with accounts")',
    '  Enterprise_Boundary(b0, "Bank") {',
    '    System(sys, "Banking System", "Lets customers view accounts")',
    '    Container(api, "API", "Go", "Serves requests")',
    '    SystemDb_Ext(main, "Mainframe", "Core data")',
    '  }',
    '  Rel(customer, sys, "Uses", "HTTPS")',
    '  BiRel(sys, main, "Reads")',
    '  UpdateElementStyle(customer, $fontColor="red")',
    '  UpdateRelStyle(customer, sys, $offsetY="-40")',
    '  UpdateLayoutConfig($c4ShapeInRow="3")',
  ].join('\n')

  test('each element a box: its kind tag, its label, its description; boundaries are noted in the boxes', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows).join('\n')
    expect(drawn.title).toBe('c4 · System Context for Banking')
    for (const word of ['[person]', 'Customer', 'A bank customer with accounts', '[system]', 'Banking System', '[container: Go]', 'API', 'Serves requests', '[external system db]', 'Mainframe', 'Core data']) {
      expect(text).toContain(word)
    }
    expect(text.match(/\(in Bank\)/g)!.length).toBe(3)
    expect(lines(drawn.rows).findIndex(l => l.includes('[person]'))).toBeLessThan(lines(drawn.rows).findIndex(l => l.includes('Customer')))
    expect(text).not.toContain('fontColor')
    expect(text).not.toContain('offsetY')
    // The person is drawn rounded; the systems square.
    expect(text).toMatch(/╭─+╮/)
    expect(boxesAlign(drawn.rows)).toBe(3)
  })

  test('a relation is a labelled line with its technology; BiRel has a head at both ends', async () => {
    const text = lines(drawMermaid(source)!.rows).join('\n')
    expect(text).toContain('Uses [HTTPS]')
    expect(text).toContain('Reads')
    expect(text).toContain('▲')
    expect(text).toContain('▼')
    const parsed = parseC4(source)!
    expect(parsed.edges.map(e => [e.from, e.to, e.isBoth])).toEqual([['customer', 'sys', false], ['sys', 'main', true]])
  })

  test('Rel_Back points the other way; RelIndex numbers the line; named arguments and no title', async () => {
    const forward = lines(drawMermaid('C4Container\n  System(a, "Alpha")\n  System(b, "Beta")\n  Rel(a, b, "calls")')!.rows)
    const back = drawMermaid('C4Container\n  System(a, "Alpha")\n  System(b, "Beta")\n  Rel_Back(a, b, "calls")')!
    const at = (rows: string[], word: string) => rows.findIndex(l => l.includes(word))
    expect(back.title).toBe('c4')
    expect(at(forward, 'Alpha')).toBeLessThan(at(forward, 'Beta'))
    expect(at(lines(back.rows), 'Beta')).toBeLessThan(at(lines(back.rows), 'Alpha'))
    const dynamic = drawMermaid('C4Dynamic\n  Container(web, "Web", $techn="React", $descr="The front")\n  Container(api, "API", "Go")\n  RelIndex(1, web, api, "Calls")')!
    const text = lines(dynamic.rows).join('\n')
    expect(text).toContain('1. Calls')
    expect(text).toContain('[container: React]')
    expect(text).toContain('The front')
    expect(text).toContain('[container: Go]')
  })

  test('deployment nodes, components and queues; a relation to an alias nobody declared still draws', async () => {
    const drawn = drawMermaid('C4Deployment\n  Deployment_Node(dc, "Data centre", "Linux") {\n    ComponentQueue(q, "Jobs", "Redis")\n    Node(n, "Worker", "Docker", "Runs jobs")\n  }\n  Rel(q, ghost, "feeds")')!
    const text = lines(drawn.rows).join('\n')
    expect(text).toContain('[component queue: Redis]')
    expect(text).toContain('[node: Docker]')
    expect(text).toContain('Runs jobs')
    expect(text).toContain('(in Data centre)')
    expect(text).toContain('ghost')
    expect(text).toContain('feeds')
  })

  test('malformed input stays as code', async () => {
    expect(drawMermaid('C4Context')).toBe(null)
    expect(drawMermaid('C4Context\n  title Only a title')).toBe(null)
    expect(drawMermaid('C4Context\n  Person(a, "unclosed"')).toBe(null)
    expect(drawMermaid('C4Context\n  just some words')).toBe(null)
    expect(parseC4('C4Foo\n  Person(a, "A")')).toBe(null)
  })
})

describe('sankey diagrams', () => {
  const source = 'sankey-beta\n\n%% source,target,value\nAgri,Bio,120\nAgri,"Land, use",30\n\nBio,Gas,60\n"A ""q"" B",Z,15'

  test('parses the CSV: quoted fields, blank lines and comments skipped, a zero flow dropped', async () => {
    expect(parseSankey(source)!.flows).toEqual([
      { source: 'Agri', target: 'Bio', value: 120 },
      { source: 'Agri', target: 'Land, use', value: 30 },
      { source: 'Bio', target: 'Gas', value: 60 },
      { source: 'A "q" B', target: 'Z', value: 15 },
    ])
    expect(parseSankey('sankey-beta\nA,B,0\nA,C,2.5')!.flows).toEqual([{ source: 'A', target: 'C', value: 2.5 }])
  })

  test('a row per flow grouped by source: name, arrow, target, a bar to the largest, the value', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('sankey')
    expect(text.length).toBe(4 + 2)
    const [first, second, , third] = [text[0]!, text[1]!, text[2]!, text[3]!]
    expect(first).toMatch(/^Agri +─┬▶ Bio +█{24} +120$/)
    expect(second).toMatch(/^ +╰▶ Land, use +█{6} *[▏▎▍▌▋▊▉]? +30$/)
    expect(third).toMatch(/^Bio +──▶ Gas +█{12} +60$/)
    expect(text.at(-1)).toMatch(/^A "q" B +──▶ Z +█{3}[▏▎▍▌▋▊▉]? +15$/)
    expect(text[2]).toBe('')
    // The columns of each part line up from row to row.
    expect(first.indexOf('Bio')).toBe(second.indexOf('Land'))
    expect(first.indexOf('█')).toBe(second.indexOf('█'))
  })

  test('each source takes a series ink, in turn, for its name and its bars', async () => {
    const rows = drawMermaid(source)!.rows
    const inks = (word: string) => rows.flat().filter(r => r.text.includes(word)).map(r => r.ink)
    expect(inks('Agri')).toEqual(['s0'])
    expect(inks('█')).toEqual(['s0', 's0', 's1', 's2'])
    expect(rows.flat().some(r => r.ink === 'edge' && r.text.includes('▶'))).toBe(true)
  })

  test('the columns shorten the bars and the names', async () => {
    const long = 'sankey-beta\nA very long source name indeed,An equally long target name,100\nA very long source name indeed,Small,10'
    expect(widest(drawMermaid(long)!.rows)).toBeGreaterThan(50)
    for (const columns of [40, 30]) {
      const drawn = drawMermaid(long, columns)!
      expect(widest(drawn.rows)).toBeLessThanOrEqual(columns)
      expect(lines(drawn.rows).join('\n')).toContain('…')
    }
  })

  test('malformed input stays as code', async () => {
    for (const bad of ['sankey-beta', 'sankey-beta\nA,B', 'sankey-beta\nA,B,many', 'sankey-beta\nA,B,-3', 'sankey-beta\n"A,B,3', 'sankey-beta\nA,B,3,4', 'sankey-beta\n,B,3', 'sankey-beta\nA,B,0']) {
      expect(drawMermaid(bad)).toBe(null)
    }
  })
})

describe('in a reply', () => {
  test('each kind is drawn in place of its code block; an unknown one stays', async () => {
    const reply = (code: string) => `Here:\n\n\`\`\`mermaid\n${code}\n\`\`\`\n\nDone.`
    const titles = [
      ['block-beta\n  columns 2\n  a b', 'block'],
      ['requirementDiagram\n  requirement r {\n    id: 1\n  }', 'requirement'],
      ['C4Context\n  Person(p, "Pat")', 'c4'],
      ['sankey-beta\nA,B,1', 'sankey'],
    ] as const
    for (const [code, title] of titles) {
      const parts = splitMermaid(reply(code))
      expect(parts.map(p => p.kind)).toEqual(['markdown', 'diagram', 'markdown'])
      expect(parts[1]).toMatchObject({ kind: 'diagram', title, source: code })
    }
    const unknown = reply('packet-beta\n  0-15: "Source Port"')
    expect(splitMermaid(unknown)).toEqual([{ kind: 'markdown', text: unknown }])
  })
})
