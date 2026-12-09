// The calls in flight, timed against the usual for calls like them: one past its line is named
// once. A wait on the person to allow a call is not counted as its run.

import { STALL_SAMPLES, stallLine, stallToast, usualOf } from '../domain/stall'

export class StallWatch {
  private readonly running = new Map<string, { key: string; at: number }>()
  private readonly samples = new Map<string, number[]>()
  private readonly named = new Set<string>()

  /** Whether a call in flight has crossed its line and is still running. */
  get isStalled(): boolean {
    return this.named.size > 0
  }

  begin(id: string, key: string, at: number): void {
    this.running.set(id, { key, at })
  }

  // A call ended: its run joins the usual for its kind (a failed or refused one tells nothing of it).
  end(id: string, ms: number, isCounted: boolean): void {
    const call = this.running.get(id)
    this.running.delete(id)
    this.named.delete(id)
    if (!call || !isCounted) return
    this.samples.set(call.key, [...(this.samples.get(call.key) ?? []), ms].slice(-STALL_SAMPLES))
  }

  // The toasts for calls that crossed their line since the last look; `waited` gives each call's
  // time waiting on the person, left out of its run.
  check(now: number, waited: (id: string) => number): string[] {
    const out: string[] = []
    for (const [id, call] of this.running) {
      if (this.named.has(id)) continue
      const ran = now - call.at - waited(id)
      const usual = usualOf(this.samples.get(call.key) ?? [])
      if (ran < stallLine(usual)) continue
      this.named.add(id)
      out.push(stallToast(call.key, ran, usual))
    }
    return out
  }
}
