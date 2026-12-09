// The cost budget: what /sonar budget accepts, and how far the session's spend has gone toward it.

/** What the person typed after `/sonar budget`. */
export type BudgetCommand = { kind: 'show' } | { kind: 'off' } | { kind: 'set'; usd: number } | { kind: 'invalid' }

// "5", "$5", "4.50", "$ 4.5": a dollar amount above zero, kept to the cent; "off" clears; nothing shows.
export function parseBudget(text: string): BudgetCommand {
  const t = text.trim().toLowerCase()
  if (t === '') return { kind: 'show' }
  if (t === 'off') return { kind: 'off' }
  const m = /^\$?\s*(\d+(?:\.\d+)?|\.\d+)$/.exec(t)
  const usd = m ? Math.round(Number(m[1]) * 100) / 100 : 0
  return usd > 0 && Number.isFinite(usd) ? { kind: 'set', usd } : { kind: 'invalid' }
}

// What the store held, as a budget: a positive number, or none.
export function budgetOf(stored: unknown): number | null {
  return typeof stored === 'number' && Number.isFinite(stored) && stored > 0 ? stored : null
}

export function usd(amount: number): string {
  return `$${amount.toFixed(2)}`
}

/** The lines a budget warns at: its share spent, then all of it. */
export type BudgetLine = 0 | 80 | 100

export function budgetLine(spent: number, budget: number): BudgetLine {
  return spent >= budget ? 100 : spent >= budget * 0.8 ? 80 : 0
}

// "$5.12 of $5.00 spent", and at the early line, its share too.
export function budgetWarning(line: Exclude<BudgetLine, 0>, spent: number, budget: number): string {
  const share = line === 100 ? '' : ` (${Math.round((spent / budget) * 100)}%)`
  return `⚠ BUDGET ▸ ${usd(spent)} of ${usd(budget)} spent${share}`
}

// What /sonar budget answers, after its name: the budget and the spend so far.
export function budgetReport(budget: number | null, spent: number | null): string {
  if (budget === null) return 'none set. /sonar budget <amount> sets one for the session.'
  if (spent === null) return `${usd(budget)}, with no spend reported yet.`
  return `${usd(spent)} of ${usd(budget)} spent (${Math.round((spent / budget) * 100)}%).`
}

// The debrief's cost: "$3.20", or "$3.20 of $5.00" under a budget.
export function spendOf(spent: number, budget: number | null): string {
  return budget === null ? usd(spent) : `${usd(spent)} of ${usd(budget)}`
}
