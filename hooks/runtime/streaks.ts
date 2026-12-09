// Runs of failed calls, per tool: a success from the tool ends its run.

import type { Threat } from '../domain/threat'
import { nextStreak, repeatedFailure } from '../domain/threat'

export class FailureStreaks {
  private readonly runs = new Map<string, number>()

  // How many calls of the tool have failed in a row, as things stand.
  run(tool: string): number {
    return this.runs.get(tool) ?? 0
  }

  // Notes a finished call; the alert if it brought the tool's run to the line.
  note(tool: string, isFailed: boolean): Threat | null {
    const run = nextStreak(this.runs.get(tool) ?? 0, isFailed)
    if (run === 0) this.runs.delete(tool)
    else this.runs.set(tool, run)
    return repeatedFailure(tool, run)
  }
}
