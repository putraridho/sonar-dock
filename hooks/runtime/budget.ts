// Which budget line the session's spend has crossed (80%, then all of it), warned once per crossing.

import { budgetLine, budgetWarning } from '../domain/budget'
import type { BudgetLine } from '../domain/budget'

export class BudgetWatch {
  private last: BudgetLine = 0
  /** The budget as last read from the store: kept for the readers that cannot wait on it (the debrief). */
  limit: number | null = null

  /** `label` names the budget in its warnings. */
  constructor(private readonly label = 'BUDGET') {}

  // The warning for a line crossed since the last reading, or null. Spend back under a line (a bigger
  // budget) or no budget at all lets it warn again later.
  crossed(spent: number | null, budget: number | null): string | null {
    if (spent === null || budget === null) {
      this.last = 0
      return null
    }
    const line = budgetLine(spent, budget)
    const isNew = line > this.last
    this.last = line
    return isNew && line !== 0 ? budgetWarning(line, spent, budget, this.label) : null
  }
}
