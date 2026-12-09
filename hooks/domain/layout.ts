// The pane's layout: full (everything), compact (the threat, the gauges, the latest lines, the
// totals) or focus (one big word for what matters). Auto chooses from the room there is.

export type LayoutChoice = 'auto' | 'full' | 'compact' | 'focus'
export type Layout = 'full' | 'compact' | 'focus'

export const LAYOUT_KEY = 'layout'

export function layoutChoiceOf(stored: unknown): LayoutChoice {
  return stored === 'full' || stored === 'compact' || stored === 'focus' ? stored : 'auto'
}

export type LayoutCommand = { kind: 'show' } | { kind: 'set'; choice: LayoutChoice } | { kind: 'invalid' }

export function parseLayout(text: string): LayoutCommand {
  const t = text.trim().toLowerCase()
  if (t === '') return { kind: 'show' }
  return t === 'auto' || t === 'full' || t === 'compact' || t === 'focus' ? { kind: 'set', choice: t } : { kind: 'invalid' }
}

/** Under these the pane has not the room for the full dashboard, and under the smaller ones not for the compact one. */
export const FULL_MIN = { columns: 52, rows: 36 }
export const COMPACT_MIN = { columns: 34, rows: 16 }

// The layout drawn: the person's choice, or for auto the richest that the room holds.
export function layoutOf(choice: LayoutChoice, columns: number, rows: number): Layout {
  if (choice !== 'auto') return choice
  if (columns >= FULL_MIN.columns && rows >= FULL_MIN.rows) return 'full'
  return columns >= COMPACT_MIN.columns && rows >= COMPACT_MIN.rows ? 'compact' : 'focus'
}

export const LAYOUT_INVALID = 'Sonar Dock layout: say /sonar layout auto, full, compact or focus.'

export function layoutReport(choice: LayoutChoice): string {
  const what = {
    auto: 'auto. The richest layout the room holds: the full dashboard, then compact, then focus.',
    full: 'full. The radar, the log, the totals: the whole dashboard.',
    compact: 'compact. The threat, the gauges, the latest lines and the totals, with no radar.',
    focus: 'focus. One large word for what matters: the threat, or that Claude needs you.',
  } as const
  return `Sonar Dock layout: ${what[choice]}`
}
