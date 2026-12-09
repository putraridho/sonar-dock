import type { UiOpenResult } from 'claude-code'
import { describe, expect, test } from 'claude-code/testing'

import { drawMermaid, hasMermaid, splitMermaid } from '../hooks/diagram'
import type { Rows } from '../hooks/diagram'
import { rowWidth } from '../hooks/diagram/canvas'

const lines = (rows: Rows) => rows.map(r => r.map(x => x.text).join(''))
const fence = (source: string) => `Here:\n\n\`\`\`mermaid\n${source}\n\`\`\`\n\nDone.`

describe('flowcharts', () => {
  test('top-down: boxes in layers, arrows into the next, labels beside them', async () => {
    const drawn = drawMermaid('flowchart TD\n  A[Start] -->|go| B{Check}\n  B --> C(Done)\n  B --> D[Retry]')!
    const text = lines(drawn.rows).join('\n')
    expect(drawn.title).toBe('flowchart')
    expect(text).toContain('│ Start │')
    expect(text).toContain('Check')
    expect(text).toContain('go')
    expect(text.match(/▼/g)!.length).toBe(3)
    expect(text.indexOf('Start')).toBeLessThan(text.indexOf('Check'))
  })

  test('left-to-right: a chart too wide turns top-down', async () => {
    const source = 'graph LR\n  A[A long first step] --> B[A long second step] --> C[A long third step]'
    expect(lines(drawMermaid(source)!.rows).some(l => l.includes('▶'))).toBe(true)
    const narrow = drawMermaid(source, 40)!
    expect(Math.max(...narrow.rows.map(rowWidth))).toBeLessThanOrEqual(40)
    expect(lines(narrow.rows).some(l => l.includes('▼'))).toBe(true)
  })

  test('chains, groups, cycles and dotted or thick edges all draw', async () => {
    const drawn = drawMermaid('graph TD\n  a & b --> c\n  c -.-> d ==> a\n  d -- back --> b')!
    const text = lines(drawn.rows).join('\n')
    for (const word of ['a', 'b', 'c', 'd', 'back']) expect(text).toContain(word)
    expect(text).toMatch(/[┊┄]/)
    expect(text).toMatch(/[┃━]/)
  })
})

describe('sequence diagrams', () => {
  test('a lifeline per participant, messages between, heads repeated at the foot', async () => {
    const drawn = drawMermaid('sequenceDiagram\n  participant A as Alice\n  A->>B: Hello\n  B-->>A: Hi back\n  Note over A,B: shake')!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('sequence')
    expect(text.filter(l => l.includes('Alice')).length).toBe(2)
    expect(text.some(l => l.includes('▶'))).toBe(true)
    expect(text.some(l => l.includes('◀') && l.includes('┄'))).toBe(true)
    expect(text.some(l => l.includes('shake'))).toBe(true)
  })
})

describe('state diagrams', () => {
  test('states in rounded boxes, [*] a start dot and an end dot, transitions with their words', async () => {
    const drawn = drawMermaid('stateDiagram-v2\n  [*] --> Still\n  Still --> Moving : push\n  state "Crashed hard" as Crash\n  Moving --> Crash\n  Crash --> [*]\n  note right of Crash\n    ouch\n  end note')!
    const text = lines(drawn.rows).join('\n')
    expect(drawn.title).toBe('state')
    for (const word of ['●', '◉', 'Still', 'Moving', 'Crashed hard', 'push']) expect(text).toContain(word)
    expect(text).not.toContain('ouch')
    expect(text.indexOf('●')).toBeLessThan(text.indexOf('Still'))
    expect(text.indexOf('Crashed hard')).toBeLessThan(text.indexOf('◉'))
  })
})

describe('class diagrams', () => {
  test('a box per class: name over a rule, fields, then methods; parents above, △ at the parent', async () => {
    const drawn = drawMermaid('classDiagram\n  Animal <|-- Duck\n  Animal : +int age\n  Animal : +isMammal()\n  class Duck{\n    <<interface>>\n    +swim()\n  }\n  Duck *-- Fin : has\n  class List~int~')!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('class')
    expect(text.filter(l => l.includes('├')).length).toBeGreaterThanOrEqual(3)
    expect(text.some(l => l.includes('│ +int age'))).toBe(true)
    expect(text.some(l => l.includes('«interface»'))).toBe(true)
    expect(text.some(l => l.includes('List<int>'))).toBe(true)
    const at = (word: string) => text.findIndex(l => l.includes(word))
    expect(at('+int age')).toBeLessThan(at('+isMammal()'))
    expect(at('Animal')).toBeLessThan(at('△'))
    expect(at('△')).toBeLessThan(at('Duck'))
    expect(text.some(l => l.includes('◆'))).toBe(true)
    expect(text.some(l => l.includes('has'))).toBe(true)
  })
})

describe('ER diagrams', () => {
  const source = 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER ||..|{ LINE_ITEM : "contains"\n  CUSTOMER {\n    int id PK\n    string name\n    int region_id PK, FK "where they live"\n  }\n  %% a note\n  style CUSTOMER fill:#f9f'
  test('a box per entity: name over a rule, then type, name and keys; the comment is left out', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('er')
    expect(text.some(l => l.includes('│ int    id        PK'))).toBe(true)
    expect(text.some(l => l.includes('│ int    region_id PK, FK'))).toBe(true)
    expect(text.join('\n')).not.toContain('where they live')
    expect(text.some(l => l.includes('├'))).toBe(true)
    const at = (word: string) => text.findIndex(l => l.includes(word))
    expect(at('CUSTOMER')).toBeLessThan(at('int    id'))
    expect(at('CUSTOMER')).toBeLessThan(at('ORDER'))
  })

  test('a relationship: its verb with the cardinality at each end, dotted when non-identifying', async () => {
    const text = lines(drawMermaid(source)!.rows).join('\n')
    expect(text).toContain('places (1 : 0..n)')
    expect(text).toContain('contains (1 : 1..n)')
    expect(text).toMatch(/┊/)
    expect(text).toMatch(/│/)
    expect(lines(drawMermaid('erDiagram\n  A |o--o| B\n  B }o--|{ C')!.rows).join('\n')).toMatch(/\(0\.\.1 : 0\.\.1\)[\s\S]*\(0\.\.n : 1\.\.n\)/)
  })

  test('an entity named only in a relationship is still drawn; aliases and direction read', async () => {
    const drawn = drawMermaid('erDiagram\n  direction LR\n  "BIG CAT"[Cat]\n  "BIG CAT" ||--|| OWNER : "is fed by"')!
    const text = lines(drawn.rows).join('\n')
    expect(text).toContain('Cat')
    expect(text).toContain('OWNER')
    expect(text).toContain('is fed by (1 : 1)')
    expect(text).toMatch(/── is fed by/)
  })
})

describe('pie charts', () => {
  test('a bar per slice, largest first, as long as its share', async () => {
    const drawn = drawMermaid('pie showData\n  title Pets\n  "Cats" : 1\n  "Dogs" : 3')!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('pie · Pets')
    expect(text[0]).toContain('Dogs')
    expect(text[0]).toContain('75%  (3)')
    expect(text[1]).toContain('25%')
    const bar = (l: string) => (l.match(/[█▏▎▍▌▋▊▉]/g) ?? []).length
    expect(bar(text[0]!)).toBeGreaterThan(bar(text[1]!) * 2)
    expect(drawn.rows[0]!.some(r => r.ink === 's0')).toBe(true)
    expect(drawMermaid('pie\n  "Nothing" : 0')).toBe(null)
  })
})

describe('gantt charts', () => {
  test('a ruler of dates, a row per task under its section, bars placed in time', async () => {
    const source = 'gantt\n  title Plan\n  dateFormat YYYY-MM-DD\n  section Build\n  Heat :done, h1, 2026-11-01, 4d\n  Roster :after h1, 4d\n  section Ship\n  Fix :crit, 2026-11-03, 2026-11-05\n  Out :milestone, 2026-11-09, 0d'
    const drawn = drawMermaid(source, 60)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('gantt · Plan')
    expect(text[0]).toContain('2026-11-01')
    expect(text[0]).toContain('2026-11-09')
    const row = (name: string) => text.find(l => l.includes(name))!
    expect(row('Heat')).toContain('▒')
    // Roster starts where Heat ends.
    expect(row('Roster').indexOf('█')).toBeGreaterThanOrEqual(row('Heat').lastIndexOf('▒'))
    expect(row('Out')).toContain('◆')
    expect(text.indexOf(row('Build'))).toBeLessThan(text.indexOf(row('Heat')))
    expect(drawn.rows.some(r => r.some(run => run.ink === 'crit'))).toBe(true)
    expect(Math.max(...drawn.rows.map(rowWidth))).toBeLessThanOrEqual(60)
  })

  test('a date format it does not read stays as code', async () => {
    expect(drawMermaid('gantt\n  dateFormat DD-MM-YYYY\n  A :01-11-2026, 3d')).toBe(null)
  })
})

describe('timelines', () => {
  test('a dot per period on a spine, its events beside it, sections as rules', async () => {
    const drawn = drawMermaid('timeline\n  title Ships\n  section Oct\n    0.5 : mermaid\n  section Nov\n    0.8 : heat : roster\n        : gantt')!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('timeline · Ships')
    expect(text.filter(l => l.includes('●')).length).toBe(2)
    for (const word of ['Oct', 'Nov', 'mermaid', 'heat', 'roster', 'gantt']) expect(text.some(l => l.includes(word))).toBe(true)
    expect(text.some(l => l.includes('┼'))).toBe(true)
    expect(text.findIndex(l => l.includes('Nov'))).toBeLessThan(text.findIndex(l => l.includes('heat')))
  })
})

describe('mindmaps', () => {
  const source = 'mindmap\n  root((Plan))\n    Build\n      ::icon(fa fa-wrench)\n      id[Compile]:::big\n      "Run **tests**"\n    ))Ship((\n      `Notes`\n    )Later(\n      id{{Maybe}}\n      A rather long label that cannot fit'
  test('the root in a box, its branches below with their children, each depth in its own ink', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('mindmap')
    expect(text[0]).toMatch(/^╭─+╮$/)
    expect(text[1]).toBe('│ Plan │')
    for (const word of ['Build', 'Compile', 'Run **tests**', 'Ship', 'Notes', 'Later', 'Maybe']) expect(text.some(l => l.includes(word))).toBe(true)
    for (const gone of ['icon', 'big', ':::', '((', '))', '{{', '`']) expect(text.join('\n')).not.toContain(gone)
    const at = (word: string) => text.findIndex(l => l.includes(word))
    expect(at('Plan')).toBeLessThan(at('Build'))
    expect(at('Build')).toBeLessThan(at('Compile'))
    expect(at('Compile')).toBeLessThan(at('Ship'))
    expect(text[at('Build')]).toContain('├─ ')
    expect(text[at('Compile')]).toContain('│  ├─ ')
    expect(text[at('Later')]).toContain('└─ ')
    expect(text[at('A rather')]).toContain('   └─ ')
    const ink = (word: string) => drawn.rows.flat().find(r => r.text === word)?.ink
    expect(ink('Build')).toBe('s0')
    expect(ink('Compile')).toBe('s1')
    expect(ink('Plan')).toBe('label')
  })

  test('long labels are cut with an ellipsis to the columns', async () => {
    const drawn = drawMermaid(source, 24)!
    expect(Math.max(...drawn.rows.map(rowWidth))).toBeLessThanOrEqual(24)
    expect(lines(drawn.rows).some(l => l.includes('…'))).toBe(true)
    expect(lines(drawn.rows).join('\n')).toContain('Compile')
    expect(Math.max(...drawMermaid('mindmap\n  A very long root label indeed\n    x', 12)!.rows.map(rowWidth))).toBeLessThanOrEqual(12)
  })

  test('a bare root, tabs, and anything that is not one tree', async () => {
    expect(lines(drawMermaid('mindmap\n  Only')!.rows)).toEqual(['╭──────╮', '│ Only │', '╰──────╯'])
    expect(lines(drawMermaid('mindmap\n\tA\n\t\tB')!.rows).some(l => l.includes('└─ B'))).toBe(true)
    expect(drawMermaid('mindmap\n  One\n  Two')).toBe(null)
    expect(drawMermaid('mindmap\n    Deep\n  Shallow')).toBe(null)
    expect(drawMermaid('mindmap\n')).toBe(null)
    expect(drawMermaid('mindmap\n  root(())')).toBe(null)
  })
})

describe('user journeys', () => {
  const source = 'journey\n  title My day\n  section Work\n    Make tea: 5: Me\n    Do work: 1: Me, Cat\n    Lunch: 3\n  section Home\n    Sit: 4: Me'
  test('a rule per section, a row per task: name, meter, face and actors', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('journey · My day')
    expect(text.length).toBe(6)
    expect(text[0]).toMatch(/^┄┄┄ Work ┄+$/)
    expect(text[4]).toMatch(/^┄┄┄ Home ┄+$/)
    expect(text[1]).toMatch(/^Make tea +●●●●●  :\)  Me$/)
    expect(text[2]).toMatch(/^Do work +●○○○○  :\(  Me, Cat$/)
    expect(text[3]).toMatch(/^Lunch +●●●○○  :\|$/)
    expect(text.findIndex(l => l.includes('Sit'))).toBeGreaterThan(text.findIndex(l => l.includes('Home')))
  })

  test('the face and filled dots turn red when it went badly, amber so-so and green well; actors dim', async () => {
    const rows = drawMermaid(source)!.rows
    const inkOf = (row: number, text: string) => rows[row]!.find(r => r.text.includes(text))?.ink
    expect(inkOf(1, '●●●●●')).toBe('s3')
    expect(inkOf(2, '●')).toBe('crit')
    expect(inkOf(2, ':(')).toBe('crit')
    expect(inkOf(3, ':|')).toBe('note')
    expect(inkOf(2, '○○○○')).toBe('edge')
    expect(inkOf(2, 'Me, Cat')).toBe('edge')
    expect(inkOf(1, 'Make tea')).toBe('label')
  })

  test('the columns cut names and actors; a score out of one to five, or a stray line, stays code', async () => {
    const narrow = drawMermaid('journey\n  section S\n    A very long task name indeed: 4: Alice, Bob, Carol, Dave', 30)!
    expect(Math.max(...narrow.rows.map(rowWidth))).toBeLessThanOrEqual(30)
    expect(lines(narrow.rows).join('\n')).toContain('…')
    expect(drawMermaid('journey\n  Tea: 6: Me')).toBe(null)
    expect(drawMermaid('journey\n  Tea: 0: Me')).toBe(null)
    expect(drawMermaid('journey\n  Tea: lots: Me')).toBe(null)
    expect(drawMermaid('journey\n  title Nothing')).toBe(null)
  })
})

describe('xy charts', () => {
  const source = 'xychart-beta\n  title "Sales"\n  x-axis [jan, feb, mar]\n  y-axis "Revenue" 0 --> 80\n  bar [10, 40, 80]\n  line [20, 40, 60]'
  test('bars as columns to an eighth of a row, a y axis with its range, the labels under', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('xychart · Sales')
    expect(text[0]).toBe('Revenue')
    expect(text[1]).toMatch(/^80 ┤/)
    expect(text.some(l => /^ 0 ┤/.test(l))).toBe(true)
    expect(text.some(l => /^40 ┤/.test(l))).toBe(true)
    const baseline = text.findIndex(l => l.includes('└──'))
    expect(text[baseline + 1]).toMatch(/jan +feb +mar/)
    // 10 of 80 over nine rows is nine eighths: a full cell under a thin one; 80 fills the column.
    const first = text[baseline + 1]!.indexOf('jan') + 1
    const column = (x: number) => text.slice(1, baseline).map(l => [...l][x] ?? ' ').join('')
    expect(column(first).trim()).toBe('▁█')
    expect(column(text[baseline + 1]!.indexOf('mar') + 1)).toBe('█'.repeat(9))
  })

  test('a line series is a dot at each value, in another ink than the bars', async () => {
    const drawn = drawMermaid(source)!
    expect(lines(drawn.rows).join('').match(/●/g)!.length).toBe(4)
    expect(drawn.rows.flat().some(r => r.ink === 's0' && /[▁-█]/.test(r.text))).toBe(true)
    expect(drawn.rows.flat().some(r => r.ink === 's1' && r.text.includes('●'))).toBe(true)
    expect(lines(drawn.rows).at(-1)).toContain('█ bar')
    const dots = lines(drawMermaid('xychart\n  x-axis [a, b]\n  line [1, 9]')!.rows)
    const [a, b] = ['a', 'b'].map(label => dots.at(-1)!.indexOf(label))
    const row = (x: number) => dots.findIndex(l => l[x] === '●')
    expect(row(b!)).toBeGreaterThanOrEqual(0)
    expect(row(b!)).toBeLessThan(row(a!))
  })

  test('horizontal draws a row per category, bar and value, like the pie', async () => {
    const drawn = drawMermaid('xychart-beta horizontal\n  x-axis "Kind" [cats, dogs]\n  y-axis "Count" 0 --> 10\n  bar [5, 10]')!
    const text = lines(drawn.rows)
    expect(text[0]).toBe('Kind')
    const cats = text.find(l => l.startsWith('cats'))!
    const dogs = text.find(l => l.startsWith('dogs'))!
    expect(dogs).toMatch(/│█{36} +10$/)
    expect(cats).toMatch(/│█{18} +5$/)
    expect(text.at(-1)).toBe('      Count')
    expect(text.findIndex(l => l.includes('cats'))).toBeLessThan(text.findIndex(l => l.includes('dogs')))
    expect(drawn.rows.flat().some(r => r.ink === 's0')).toBe(true)
  })

  test('a numeric x range spreads its labels; a chart too wide for the columns turns horizontal', async () => {
    const ranged = lines(drawMermaid('xychart\n  x-axis "t" 0 --> 10\n  y-axis 0 --> 5\n  bar [1, 2, 3]')!.rows).join('\n')
    expect(ranged).toMatch(/0 +5 +10/)
    const many = 'xychart-beta\n  x-axis [alpha, bravo, charlie, delta, echo, foxtrot]\n  bar [3, 1, 4, 1, 5, 9]'
    expect(lines(drawMermaid(many)!.rows).some(l => l.includes('└──'))).toBe(true)
    const fit = drawMermaid(many, 40)!
    expect(Math.max(...fit.rows.map(rowWidth))).toBeLessThanOrEqual(40)
    expect(lines(fit.rows).some(l => l.trim().startsWith('alpha') && l.includes('│'))).toBe(true)
    const tight = drawMermaid(many, 20)!
    expect(Math.max(...tight.rows.map(rowWidth))).toBeLessThanOrEqual(20)
    expect(lines(tight.rows).length).toBeGreaterThan(6)
  })

  test('malformed input stays as code', async () => {
    expect(drawMermaid('xychart-beta\n  x-axis [a, b]')).toBe(null)
    expect(drawMermaid('xychart-beta\n  bar [1, two]')).toBe(null)
    expect(drawMermaid('xychart-beta\n  bar []')).toBe(null)
    expect(drawMermaid('xychart-beta\n  y-axis 10 --> 1\n  bar [1]')).toBe(null)
    expect(drawMermaid('xychart-beta\n  scatter [1, 2]')).toBe(null)
  })
})

describe('a reply with mermaid', () => {
  test('splits into words and diagrams; a kind it cannot draw stays markdown', async () => {
    const parts = splitMermaid(fence('graph TD\n  A --> B'))
    expect(parts.map(p => p.kind)).toEqual(['markdown', 'diagram', 'markdown'])
    const quadrant = fence('quadrantChart\n  title Reach\n  x-axis Low --> High\n  Campaign A: [0.3, 0.6]')
    expect(splitMermaid(quadrant)).toEqual([{ kind: 'markdown', text: quadrant }])
  })

  test('keeps the skin and draws the diagram in place of the code block', async ($, on) => {
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.render', async ($, e) => {
      const { Text } = $.ui.resolve(e)
      return <Text>{`engine ${e.component}`}</Text>
    })
    await $.command.run({ command: 'sonar', args: '' } as Parameters<typeof $.command.run>[0])
    const reply = await $.ui.mount({
      plugin: 'sonar-dock',
      surface: 'terminal',
      component: 'AssistantMessage',
      props: { text: fence('flowchart TD\n  A[Plan] --> B[Ship]'), isFirstOfReply: true },
    })
    expect(await reply.find({ type: 'Text', text: / CLAUDE / })).toBeDefined()
    expect(await reply.find({ type: 'Text', text: /FLOWCHART/ })).toBeDefined()
    expect(await reply.find({ type: 'Markdown' })).toBeDefined()
    expect(await reply.find({ type: 'Text', text: /engine AssistantMessage/ })).toBeUndefined()
    await reply.unmount()
  })
})

test('asking whether a reply has mermaid leaves the split able to find it', async () => {
  const text = fence('graph TD\n  A --> B')
  expect(hasMermaid(text)).toBe(true)
  expect(splitMermaid(text).length).toBe(3)
  expect(splitMermaid(text).some(s => s.kind === 'diagram')).toBe(true)
})
