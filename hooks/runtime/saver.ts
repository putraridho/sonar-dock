// The saver's memory: the calls answered this turn (to tell a repeat), the holds waiting on the
// person (to let them go once it is allowed), and the settings, as last read from the store.

import type { Hold, Repeat } from '../domain/saver'
import { HOG_TOAST_TOKENS, REPEAT_WINDOW_CALLS, SEEN_LIMIT, budgetHold, loopHold, releasedAt } from '../domain/saver'

/** Where a call stood when it began: how many calls had begun, and how often anything changed. */
export type Began = { n: number; epoch: number }

type Seen = { n: number; epoch: number; sig: string | null; tokens: number; isWarned: boolean }

/** Pending holds are kept to this many, the oldest first to go. */
const PENDING_LIMIT = 50
/** A big output toasts at most this often. */
const HOG_TOAST_GAP_MS = 20_000

export class Saver {
  /** Repeat stopping and loop pauses, as last read from the store. */
  isOn = false
  /** Whether a spent budget puts every call to the person, as last read from the store. */
  isBudgetHold = false

  private readonly seen = new Map<string, Seen>()
  private epoch = 0
  private calls = 0
  private readonly released = new Map<string, number>()
  private readonly pending = new Map<string, Hold>()
  private hogAt = -Infinity

  // A call begins: it takes its place in the count. A call that may change what a search or a
  // command prints makes every earlier answer of that kind stale.
  begin(isChanging: boolean): Began {
    this.calls++
    if (isChanging) this.epoch++
    return { n: this.calls, epoch: this.epoch }
  }

  // Whether `repeat` asks again what was answered. A file counts as the same while its signature is.
  // The first time it is stopped; asked again at once, it is let through (it may be needed, say if
  // the engine has cleared the answer from the context), and the answer is forgotten.
  check(repeat: Repeat, sig: string | null, began: Began): { tokens: number } | null {
    const seen = this.seen.get(repeat.key)
    if (seen === undefined) return null
    const isRecent = began.n - seen.n <= REPEAT_WINDOW_CALLS
    const isSame = repeat.kind === 'read' ? sig !== null && seen.sig === sig : seen.epoch === began.epoch
    if (!isRecent || !isSame || seen.isWarned) {
      this.seen.delete(repeat.key)
      return null
    }
    seen.isWarned = true
    return { tokens: seen.tokens }
  }

  // A call was answered: what it returned is in the context from here.
  remember(repeat: Repeat, began: Began, sig: string | null, tokens: number): void {
    this.seen.delete(repeat.key)
    this.seen.set(repeat.key, { n: began.n, epoch: began.epoch, sig, tokens, isWarned: false })
    if (this.seen.size > SEEN_LIMIT) this.seen.delete(this.seen.keys().next().value as string)
  }

  // A new turn, or a compaction: what was answered is no longer all in the context. A hold waiting
  // on the person stays, so that letting it go still counts.
  forget(): void {
    this.seen.clear()
  }

  // The hold on a call of `tool` after `run` failures in a row, if the saver is on and it is due.
  loop(tool: string, run: number): Hold | null {
    if (!this.isOn) return null
    if (run === 0) {
      this.released.delete(`loop:${tool}`)
      return null
    }
    return loopHold(tool, run, this.released.get(`loop:${tool}`) ?? 0)
  }

  // The hold on every call once a budget is reached, if the hold is on: the session's first, then the week's.
  budget(spent: number | null, limit: number | null, week: { spent: number | null; limit: number | null }): Hold | null {
    if (!this.isBudgetHold) return null
    return budgetHold('budget', spent, limit, this.released.get('budget') ?? 0) ?? budgetHold('week', week.spent, week.limit, this.released.get('week') ?? 0)
  }

  // A hold was put to the person for call `id`. True the first time, so it is counted once.
  arm(id: string, hold: Hold): boolean {
    const isNew = !this.pending.has(id)
    this.pending.set(id, hold)
    if (this.pending.size > PENDING_LIMIT) this.pending.delete(this.pending.keys().next().value as string)
    return isNew
  }

  // Call `id` ran, so the person let its hold go: the hold lifts until the run or the spend grows again.
  settle(id: string): void {
    const hold = this.pending.get(id)
    if (hold === undefined) return
    this.pending.delete(id)
    this.released.set(hold.key, hold.kind === 'loop' ? hold.level : releasedAt(hold))
  }

  // Whether a big output may toast now: not again within a short while.
  isHogToastDue(tokens: number, at: number): boolean {
    if (tokens < HOG_TOAST_TOKENS || at - this.hogAt < HOG_TOAST_GAP_MS) return false
    this.hogAt = at
    return true
  }
}
