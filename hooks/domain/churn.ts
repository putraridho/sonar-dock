// Code churn: the lines an edit adds and removes, read from the tool's input alone (the file
// before the edit is not known here).

export type Churn = { add: number; del: number }

// The lines of `text`: none for an empty string, and a final newline does not start another.
function linesOf(text: string): string[] {
  if (text === '') return []
  const lines = text.split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

// Lines in `a` that `b` does not have, counting repeats: the multiset difference.
function unmatched(a: readonly string[], b: readonly string[]): number {
  const have = new Map<string, number>()
  for (const line of b) have.set(line, (have.get(line) ?? 0) + 1)
  let n = 0
  for (const line of a) {
    const left = have.get(line) ?? 0
    if (left > 0) have.set(line, left - 1)
    else n++
  }
  return n
}

// What replacing `before` with `after` changes: lines now there that were not, and lines gone.
// A changed line counts as one removed and one added; a line moved within the text counts as neither.
export function replaced(before: string, after: string): Churn {
  const [was, now] = [linesOf(before), linesOf(after)]
  return { add: unmatched(now, was), del: unmatched(was, now) }
}

const field = (input: unknown, key: string): unknown => (input !== null && typeof input === 'object' ? (input as Record<string, unknown>)[key] : undefined)

// The churn of one tool call, or null for a tool that does not write, or an input it cannot read.
//  - Edit: its new_string against its old_string. With replace_all the number of places it hit is
//    not known, so the change is counted once.
//  - MultiEdit: its edits, summed.
//  - Write: every line of content as added. The file it overwrites is not known, so nothing is
//    counted as removed.
//  - NotebookEdit: the lines of new_source as added (the cell it replaces is not known either).
export function churnOf(tool: string, input: unknown): Churn | null {
  if (tool === 'Edit') {
    const [before, after] = [field(input, 'old_string'), field(input, 'new_string')]
    return typeof before === 'string' && typeof after === 'string' ? replaced(before, after) : null
  }
  if (tool === 'MultiEdit') {
    const edits = field(input, 'edits')
    if (!Array.isArray(edits)) return null
    const total: Churn = { add: 0, del: 0 }
    for (const edit of edits) {
      const one = churnOf('Edit', edit)
      if (!one) return null
      total.add += one.add
      total.del += one.del
    }
    return total
  }
  if (tool === 'Write') {
    const content = field(input, 'content')
    return typeof content === 'string' ? { add: linesOf(content).length, del: 0 } : null
  }
  if (tool === 'NotebookEdit') {
    const source = field(input, 'new_source')
    return typeof source === 'string' ? { add: linesOf(source).length, del: 0 } : null
  }
  return null
}

// "+12 −3": the churn as it reads beside a file; a side that is zero is left out, and nothing at all gives ''.
export function churnText(add: number, del: number): string {
  return [add > 0 ? `+${add}` : '', del > 0 ? `−${del}` : ''].filter(Boolean).join(' ')
}
