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

describe('git graphs', () => {
  const source = 'gitGraph\n  commit id: "init"\n  branch develop\n  checkout develop\n  commit id: "feat" type: HIGHLIGHT\n  checkout main\n  commit id: "oops" type: REVERSE\n  merge develop id: "m1" tag: "v1.0"\n  commit tag: "v1.1"'
  const column = (text: string[], x: number) => text.map(l => [...l][x] ?? ' ').join('')

  test('the branch names as a header, a column per branch, a commit on each row in order', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('git')
    expect(text[0]).toMatch(/^main +develop$/)
    const x = text[0]!.indexOf('develop')
    const rows = (id: string) => text.findIndex(l => l.includes(id))
    expect(['init', 'feat', 'oops', 'm1'].map(rows)).toEqual([...['init', 'feat', 'oops', 'm1'].map(rows)].sort((a, b) => a - b))
    // init, oops, the merge and the last commit are on main; feat is on develop.
    expect(text[rows('init')]!.startsWith('●')).toBe(true)
    expect(text[rows('oops')]!.startsWith('✕')).toBe(true)
    expect(text[rows('feat')]![x]).toBe('◆')
    expect(text[rows('m1')]!.startsWith('●')).toBe(true)
    expect(text.filter(l => l.startsWith('●') || l.startsWith('✕')).length).toBe(4)
  })

  test('the id and the tag beside each commit, in one column; a merge with no id names its branch', async () => {
    const text = lines(drawMermaid(source)!.rows)
    expect(text.find(l => l.includes('m1'))).toMatch(/m1 \[v1\.0\]$/)
    expect(text.at(-1)).toMatch(/●\s+\[v1\.1\]$/)
    const at = text.find(l => l.includes('init'))!.indexOf('init')
    expect(text.find(l => l.includes('feat'))!.indexOf('feat')).toBe(at)
    expect(lines(drawMermaid('gitGraph\n  commit\n  branch b\n  commit\n  checkout main\n  merge b')!.rows).at(-1)).toMatch(/merge b$/)
  })

  test('a branch leaves its parent and a merge comes back in, in box-drawing lines', async () => {
    const text = lines(drawMermaid(source)!.rows)
    const [off, back] = [text.findIndex(l => l.startsWith('├')), text.findLastIndex(l => l.startsWith('├'))]
    expect(text[off]).toMatch(/^├─+╮$/)
    expect(text[back]).toMatch(/^├─+╯$/)
    expect(off).toBeLessThan(text.findIndex(l => l.includes('feat')))
    expect(back).toBeGreaterThan(text.findIndex(l => l.includes('feat')))
    // The branch off sits between init and the first commit of develop.
    expect(off).toBeGreaterThan(text.findIndex(l => l.includes('init')))
    expect(column(text, 0)).toContain('│')
  })

  test('each branch has its own ink, in its column, its name and its dots', async () => {
    const rows = drawMermaid(source)!.rows
    const inkOf = (row: number, ch: string) => rows[row]!.find(r => r.text.includes(ch))?.ink
    const feat = lines(rows).findIndex(l => l.includes('feat'))
    expect(inkOf(0, 'main')).toBe('s0')
    expect(inkOf(0, 'develop')).toBe('s1')
    expect(inkOf(feat, '◆')).toBe('s1')
    expect(inkOf(1, '●')).toBe('s0')
    expect(inkOf(lines(rows).findIndex(l => l.includes('[v1.1]')), '[v1.1]')).toBe('note')
  })

  test('branch order moves a column; checkout and switch both change branch; quotes name a branch', async () => {
    const head = lines(drawMermaid('gitGraph\n  commit\n  branch zeta order: 2\n  branch alpha order: 1\n  switch zeta\n  commit id: "z"')!.rows)[0]!
    expect(head).toMatch(/^main +alpha +zeta$/)
    expect(lines(drawMermaid('gitGraph LR:\n  commit\n  branch "my feature"\n  commit id: "x"')!.rows)[0]).toMatch(/^main +my feature$/)
    for (const header of ['gitGraph:', 'gitGraph TB:', 'gitGraph BT:', 'gitGraph LR']) expect(drawMermaid(`${header}\n  commit`)).not.toBe(null)
  })

  test('a cherry-pick draws a commit joined to the one it copies', async () => {
    const text = lines(drawMermaid('gitGraph\n  commit id: "a"\n  branch dev\n  commit id: "fix"\n  checkout main\n  commit id: "b"\n  cherry-pick id: "fix"')!.rows)
    expect(text.at(-1)).toMatch(/●\s+cherry-pick fix$/)
    expect(text.at(-2)).toMatch(/^├─+╯$/)
  })

  test('the columns clip the names and the labels', async () => {
    const long = 'gitGraph\n  commit id: "an-extremely-long-commit-identifier" tag: "release-candidate"\n  branch a-really-long-branch-name\n  commit id: "second-long-identifier-here"\n  checkout main\n  merge a-really-long-branch-name'
    const wide = lines(drawMermaid(long)!.rows)
    expect(wide.some(l => l.includes('an-extremely-long-commit-identifier [release-candidate]'))).toBe(true)
    for (const columns of [30, 40]) {
      const narrow = drawMermaid(long, columns)!
      expect(Math.max(...narrow.rows.map(rowWidth))).toBeLessThanOrEqual(columns)
      expect(lines(narrow.rows).join('\n')).toContain('…')
    }
  })

  test('anything it does not understand stays as code', async () => {
    expect(drawMermaid('gitGraph')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit\n  checkout nowhere')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit\n  branch b\n  branch b')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit\n  merge main')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit\n  merge ghost')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit type: SHINY')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit id: "a"\n  commit id: "a"')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit colour: red')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit\n  cherry-pick id: "nope"')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit id: "a"\n  cherry-pick id: "a"')).toBe(null)
    expect(drawMermaid('gitGraph\n  commit\n  reset main')).toBe(null)
    expect(drawMermaid('gitGraph\n  branch dev')).toBe(null)
  })
})

describe('quadrant charts', () => {
  const source =
    'quadrantChart\n  title Reach and engagement\n  x-axis Low Reach --> High Reach\n  y-axis Low Engagement --> High Engagement\n  quadrant-1 We should expand\n  quadrant-2 Need to promote\n  quadrant-3 Re-evaluate\n  quadrant-4 May be improved\n  Campaign A: [0.3, 0.6]\n  Campaign B: [0.9, 0.1]\n  Campaign C: [0.1, 0.9]'
  const find = (text: string[], word: string) => {
    const y = text.findIndex(l => l.includes(word))
    return { x: text[y]!.indexOf(word), y }
  }

  test('a box split in four by a cross, the quadrant names in their corners', async () => {
    const drawn = drawMermaid(source)!
    const text = lines(drawn.rows)
    expect(drawn.title).toBe('quadrant · Reach and engagement')
    const frame = text.findIndex(l => l.includes('╭'))
    expect(text[frame]).toMatch(/╭─+┬─+╮$/)
    expect(text.some(l => /├─+┼─+┤$/.test(l))).toBe(true)
    expect(text.some(l => /╰─+┴─+╯$/.test(l))).toBe(true)
    const mid = text[frame]!.indexOf('┬')
    expect(text.filter(l => l[mid] === '│' || l[mid] === '┼').length).toBeGreaterThanOrEqual(10)
    // 1 top right, 2 top left, 3 bottom left, 4 bottom right.
    const [q1, q2, q3, q4] = ['We should expand', 'Need to promote', 'Re-evaluate', 'May be improved'].map(w => find(text, w))
    expect(q2!.y).toBe(q1!.y)
    expect(q3!.y).toBe(q4!.y)
    expect(q1!.y).toBeLessThan(q3!.y)
    expect(q2!.x).toBeLessThan(mid)
    expect(q3!.x).toBeLessThan(mid)
    expect(q1!.x).toBeGreaterThan(mid)
    expect(q4!.x).toBeGreaterThan(mid)
  })

  test('each point sits where its values put it, with its name beside it', async () => {
    const text = lines(drawMermaid(source)!.rows)
    const mid = text.find(l => l.includes('┬'))!.indexOf('┬')
    const dot = (name: string) => {
      const { x, y } = find(text, name)
      const at = [...text[y]!].findIndex((ch, i) => ch === '●' && Math.abs(i - x) <= name.length + 2)
      return { x: at, y }
    }
    const [a, b, c] = ['Campaign A', 'Campaign B', 'Campaign C'].map(dot)
    // A is left of the middle and a little above it; B far right and low; C far left and high.
    expect(a!.x).toBeLessThan(mid)
    expect(c!.x).toBeLessThan(a!.x)
    expect(b!.x).toBeGreaterThan(mid)
    expect(c!.y).toBeLessThan(a!.y)
    expect(b!.y).toBeGreaterThan(a!.y)
    expect(text.join('').match(/●/g)!.length).toBe(3)
    // The middle point is on the cross.
    const centre = lines(drawMermaid('quadrantChart\n  Mid: [0.5, 0.5]')!.rows)
    const row = centre.find(l => l.includes('●'))!
    expect(row.indexOf('●')).toBe(centre[0]!.indexOf('┬'))
  })

  test('axis labels down the left and along the foot', async () => {
    const text = lines(drawMermaid(source)!.rows)
    expect(text.at(-1)).toMatch(/^ +Low Reach ─+▶ High Reach$/)
    const top = text.find(l => l.includes('╭'))!
    expect(text[text.indexOf(top) + 1]).toMatch(/^High Engag/)
    expect(text.at(-3)).toMatch(/^Low Engag/)
  })

  test('the inks: the frame and names dim, points in turn, the axes labelled', async () => {
    const rows = drawMermaid(source)!.rows
    const text = lines(rows)
    const ink = (word: string) => rows[text.findIndex(l => l.includes(word))]!.find(r => r.text.includes(word))?.ink
    expect(ink('We should expand')).toBe('edge')
    expect(ink('Campaign A')).toBe('s0')
    expect(ink('Campaign B')).toBe('s1')
    expect(ink('Campaign C')).toBe('s2')
    expect(ink('Low Reach')).toBe('label')
    expect(rows[0]!.find(r => r.text.includes('╭'))?.ink).toBe('edge')
  })

  test('names do not land on each other, and a third one goes on the next row', async () => {
    const crowded = 'quadrantChart\n  Alpha: [0.5, 0.5]\n  Bravo: [0.5, 0.5]\n  Charlie: [0.5, 0.5]'
    const text = lines(drawMermaid(crowded)!.rows)
    for (const name of ['Alpha', 'Bravo', 'Charlie']) expect(text.join('\n')).toContain(name)
    expect(find(text, 'Alpha').y).toBe(find(text, 'Bravo').y)
    expect(find(text, 'Alpha').x).not.toBe(find(text, 'Bravo').x)
    expect(find(text, 'Charlie').y).not.toBe(find(text, 'Alpha').y)
  })

  test('the columns narrow the box; a point name is cut to fit; styling after a point is ignored', async () => {
    const narrow = drawMermaid(source, 32)!
    expect(Math.max(...narrow.rows.map(rowWidth))).toBeLessThanOrEqual(32)
    expect(lines(narrow.rows).some(l => l.includes('┼'))).toBe(true)
    expect(Math.max(...drawMermaid(source)!.rows.map(rowWidth))).toBeLessThanOrEqual(60)
    const styled = lines(drawMermaid('quadrantChart\n  A:::hot: [0.2, 0.8] radius: 12, color: #ff3300\n  classDef hot color: #109060')!.rows).join('\n')
    expect(styled).toContain('A')
    expect(styled).not.toContain('radius')
    const cut = lines(drawMermaid(`quadrantChart\n  ${'Averylongpointname'.repeat(4)}: [0.5, 0.5]`, 30)!.rows)
    expect(Math.max(...cut.map(l => [...l].length))).toBeLessThanOrEqual(30)
  })

  test('values out of 0..1, a stray line or nothing to draw stays as code', async () => {
    expect(drawMermaid('quadrantChart\n  A: [1.2, 0.5]')).toBe(null)
    expect(drawMermaid('quadrantChart\n  A: [-0.1, 0.5]')).toBe(null)
    expect(drawMermaid('quadrantChart\n  A: [low, 0.5]')).toBe(null)
    expect(drawMermaid('quadrantChart\n  A: [0.5]')).toBe(null)
    expect(drawMermaid('quadrantChart\n  A: [0.5, 0.5] sparkly')).toBe(null)
    expect(drawMermaid('quadrantChart\n  quadrant-5 Extra\n  A: [0.5, 0.5]')).toBe(null)
    expect(drawMermaid('quadrantChart\n  title Nothing')).toBe(null)
    expect(drawMermaid('quadrantChart')).toBe(null)
  })
})

describe('a reply with mermaid', () => {
  test('splits into words and diagrams; a kind it cannot draw stays markdown', async () => {
    const parts = splitMermaid(fence('graph TD\n  A --> B'))
    expect(parts.map(p => p.kind)).toEqual(['markdown', 'diagram', 'markdown'])
    const packet = fence('packet-beta\n  0-15: "Source Port"\n  16-31: "Destination Port"')
    expect(splitMermaid(packet)).toEqual([{ kind: 'markdown', text: packet }])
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
