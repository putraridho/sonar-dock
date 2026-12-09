// How worked-up the HUD is right now: the threat level and what is held for the person set a
// target, the value follows it (up fast, down slowly), and a failure adds a short flash.

import { FLASH_MS, flashAt, stressStep, stressTarget } from '../domain/stress'
import { TAU } from '../lib/math'
import { SWEEP_RAD_PER_S } from '../raster/radar'

/** At full stress the beam sweeps this many times faster. */
const SWEEP_BOOST = 1.2

export class Stress {
  private current = 0
  private at = Date.now()
  private level = 0
  private readonly held = new Set<string>()
  private flashFrom: number | null = null
  private phase = 0
  private phaseAt: number | null = null

  /** The threat level the HUD is at. */
  setLevel(level: number): void {
    this.level = level
  }

  // A call is held for the person, or the hold is over (with no id, every hold is). Several can be held at once.
  hold(id: string): void {
    this.held.add(id)
  }

  release(id?: string): void {
    if (id === undefined) this.held.clear()
    else this.held.delete(id)
  }

  get isHeld(): boolean {
    return this.held.size > 0
  }

  /** A failure: the flash begins now. */
  flash(at = Date.now()): void {
    this.flashFrom = at
  }

  // The stress at `now`, moved toward its target. With escalation off it is always 0.
  value(now: number, isEscalating: boolean): number {
    const ms = Math.max(0, now - this.at)
    this.at = now
    this.current = isEscalating ? stressStep(this.current, stressTarget(this.level, this.isHeld), ms) : 0
    return this.current
  }

  // The flash at `now`: 1 as a failure lands, fading to 0.
  flashValue(now: number): number {
    const f = flashAt(this.flashFrom, now)
    if (f === 0 && this.flashFrom !== null && now - this.flashFrom > FLASH_MS) this.flashFrom = null
    return f
  }

  // The beam's bearing at `now`: its phase is kept as it goes, so that a beam that speeds up with
  // the stress does not jump.
  sweep(now: number, stress: number, speed = 1): number {
    const ms = this.phaseAt === null ? 0 : Math.max(0, now - this.phaseAt)
    this.phaseAt = now
    this.phase = (this.phase + (ms / 1000) * SWEEP_RAD_PER_S * speed * (1 + SWEEP_BOOST * stress)) % TAU
    return this.phase
  }
}
