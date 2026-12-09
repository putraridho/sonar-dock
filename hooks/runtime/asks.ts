// How long each call waited on the person to allow it, so a call's time counts its run alone: the
// wait opens when the verdict is ask and closes when the session is busy again (or the call ends).

export class PermissionAsks {
  private open: { id: string; at: number } | null = null
  private readonly waited = new Map<string, number>()

  begin(id: string, at: number): void {
    if (this.open?.id !== id) this.end(at)
    this.open ??= { id, at }
  }

  end(at: number): void {
    if (this.open === null) return
    this.waited.set(this.open.id, (this.waited.get(this.open.id) ?? 0) + Math.max(0, at - this.open.at))
    this.open = null
  }

  // The time the call waited, forgotten once taken; a wait still open closes at `at`.
  take(id: string, at: number): number {
    if (this.open?.id === id) this.end(at)
    const ms = this.waited.get(id) ?? 0
    this.waited.delete(id)
    return ms
  }
}
