// Replay: the activity log scrubbed one line at a time, with the threat level as it stood at each.
// The level's changes are kept as a trail, so any moment of the log can be read back.

import type { LogLine, Stats } from '../../types'

export type Trail = NonNullable<Stats['trail']>

/** How many changes of level the trail keeps. */
export const TRAIL_LIMIT = 200

// The trail with a change to `level` at `at`; a level the same as the last is no change.
export function trailed(trail: Trail | undefined, at: number, level: number): Trail {
  const list = trail ?? []
  if ((list.at(-1)?.level ?? 0) === level) return list
  return [...list, { at, level }].slice(-TRAIL_LIMIT)
}

// The level at `at`: the last change at or before it, else nominal.
export function threatAt(trail: Trail | undefined, at: number): number {
  let level = 0
  for (const t of trail ?? []) {
    if (t.at > at) break
    level = t.level
  }
  return level
}

// The cursor kept on the log: within it, and the last line when it is past the end.
export function clampCursor(cursor: number, length: number): number {
  return Math.max(0, Math.min(length - 1, Math.round(cursor)))
}

// The levels at each line of the log, by when it began.
export function levelsOf(lines: readonly LogLine[], trail: Trail | undefined): number[] {
  return lines.map(l => threatAt(trail, l.end ?? l.at))
}

// The line where the next (or previous) spike is: a line whose level is higher than the line
// before it's, or that failed. Where there is none the cursor goes to the end (or the start).
export function spike(lines: readonly LogLine[], levels: readonly number[], from: number, dir: 1 | -1): number {
  const isSpike = (i: number) => (i > 0 && levels[i]! > levels[i - 1]!) || lines[i]?.state === 'err'
  for (let i = from + dir; i >= 0 && i < lines.length; i += dir) if (isSpike(i)) return i
  return dir === 1 ? lines.length - 1 : 0
}

/** The strip's glyph per level: higher, taller. */
export const LEVEL_BARS = ['▁', '▂', '▃', '▅', '▇', '█'] as const

// The window of the log the strip shows, `width` lines at most, keeping the cursor in view.
export function stripWindow(length: number, cursor: number, width: number): { from: number; to: number } {
  if (length <= width) return { from: 0, to: length }
  const from = Math.max(0, Math.min(length - width, cursor - Math.floor(width / 2)))
  return { from, to: from + width }
}
