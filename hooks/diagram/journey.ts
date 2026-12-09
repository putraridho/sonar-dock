// Mermaid user journeys as cells: each section a dotted rule with its name, then a row per task,
// its name, a five-dot meter of its score, a face (red when it went badly, amber when so-so,
// green when well) and the actors, dim.

import { Canvas, clip, textWidth } from './canvas'
import type { Ink, Rows } from './canvas'

type Task = { name: string; score: number; actors: string[]; section: number }
export type Journey = { title: string; sections: string[]; tasks: Task[] }

const TASK = /^([^:]+):\s*(\d+)\s*(?::\s*(.*))?$/
const SKIPPED = /^(accTitle|accDescr)\b/
const METER = 5
const GAP = 2

export function parseJourney(source: string): Journey | null {
  const lines = source.split('\n').map(l => l.replace(/%%.*$/, '').trim()).filter(Boolean)
  if (!/^journey\s*$/.test(lines[0] ?? '')) return null
  const journey: Journey = { title: '', sections: [], tasks: [] }
  let section = -1
  for (const line of lines.slice(1)) {
    let m: RegExpExecArray | null
    if (SKIPPED.test(line)) continue
    if ((m = /^title\s+(.+)$/.exec(line))) journey.title = m[1]!.trim()
    else if ((m = /^section\s+(.+)$/.exec(line))) section = journey.sections.push(m[1]!.trim()) - 1
    else if ((m = TASK.exec(line))) {
      const score = Number(m[2])
      if (score < 1 || score > METER) return null
      const actors = (m[3] ?? '').split(',').map(a => a.trim()).filter(Boolean)
      journey.tasks.push({ name: m[1]!.trim(), score, actors, section })
    } else return null
  }
  return journey.tasks.length ? journey : null
}

const tone = (score: number): { ink: Ink; face: string } =>
  score <= 2 ? { ink: 'crit', face: ':(' } : score === 3 ? { ink: 'note', face: ':|' } : { ink: 's3', face: ':)' }

export function drawJourney(journey: Journey, columns = Infinity): Rows {
  const nameMax = Math.max(...journey.tasks.map(t => textWidth(t.name)))
  const actorMax = Math.max(0, ...journey.tasks.map(t => textWidth(t.actors.join(', '))))
  // The name, the meter and the face take what they need; the actors get what is left.
  const fixed = GAP + METER + GAP + 2
  const budget = columns - fixed
  const nameW = nameMax + GAP + actorMax <= budget ? nameMax : Math.min(nameMax, Math.max(4, Math.floor((budget * 2) / 3)))
  const actorW = Math.min(actorMax, Math.max(0, budget - nameW - GAP))
  const width = nameW + fixed + (actorW > 1 ? GAP + actorW : 0)
  const canvas = new Canvas(width, journey.tasks.length + journey.sections.length)

  let y = 0
  let section = -2
  for (const task of journey.tasks) {
    if (task.section !== section) {
      section = task.section
      if (section >= 0) {
        canvas.line(0, y, width - 1, y, 'dotted')
        canvas.text(3, y, ` ${clip(journey.sections[section]!, Math.max(1, width - 6))} `, 'label')
        y++
      }
    }
    const { ink, face } = tone(task.score)
    canvas.text(0, y, clip(task.name, nameW), 'label')
    for (let i = 0; i < METER; i++) canvas.put(nameW + GAP + i, y, i < task.score ? '●' : '○', i < task.score ? ink : 'edge')
    canvas.text(nameW + GAP + METER + GAP, y, face, ink)
    if (actorW > 1) canvas.text(nameW + fixed + GAP, y, clip(task.actors.join(', '), actorW), 'edge')
    y++
  }
  return canvas.rows()
}
