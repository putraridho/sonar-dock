// The session's running cost, read after each model step: what it rose by is that step's. The
// readings are taken one at a time, in the order the steps ended.

export class SpendMeter {
  /** The total at the last reading; null until the first. */
  lastUsd: number | null = null
  private chain: Promise<void> = Promise.resolve()

  // Runs `task` after the ones before it; a failure ends that task alone.
  queue(task: () => Promise<void>): void {
    this.chain = this.chain.then(task).catch(() => undefined)
  }

  // What the total rose by since the last reading, now taken as the next.
  take(usd: number | null): number | null {
    if (usd === null) return null
    const was = this.lastUsd
    this.lastUsd = usd
    return was === null ? null : usd - was
  }
}

/** The last seven days' spend before this session, and the weekly budget, as last read from the store. */
export class WeekSpend {
  pastUsd = 0
  limit: number | null = null
}
