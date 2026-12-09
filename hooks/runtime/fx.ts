// What the radar is drawn with besides the scope: the stress, the flash, the lock on a held call,
// whether a call is stalled and where the beam is. One place, so the pane's radar and the loop that
// redraws it are never different.

import { drawRadar } from '../raster/radar'
import type { RadarFx } from '../raster/radar'
import type { Context } from './context'

/** With reduced motion the beam turns at this share of its usual speed. */
const REDUCED_SWEEP = 0.15

// The radar's effects at `sceneNow` (the scene clock the radar is drawn on) and `wallNow`.
export function radarFx(ctx: Context, sceneNow: number, wallNow = Date.now()): RadarFx {
  const e = ctx.look.effects
  ctx.stress.setLevel(ctx.hud.level)
  const stress = ctx.stress.value(wallNow, e.escalate)
  return {
    stress,
    flash: e.flash ? ctx.stress.flashValue(wallNow) : 0,
    effects: { trails: e.trails, vignette: e.vignette, scanlines: e.scanlines, shake: e.shake },
    // The lock on a call held for the person is information, not decoration: it shows at any intensity.
    lock: ctx.hud.lock,
    isStalled: ctx.stalls.isStalled,
    // The beam speeds up with the stress; with reduced motion it crawls, at any stress.
    ...(ctx.look.access.isReduced ? { sweep: ctx.stress.sweep(sceneNow, 0, REDUCED_SWEEP) } : e.escalate ? { sweep: ctx.stress.sweep(sceneNow, stress) } : {}),
  }
}

// The scope as cells at the scene's `sceneNow`: the live contacts, or, while the replay is open, the
// contacts as they stood at the replay's cursor (each held at the age it had then) with no lock.
export function scopeCells(ctx: Context, columns: number, rows: number, sceneNow: number): Uint32Array {
  const fx = radarFx(ctx, sceneNow)
  const view = ctx.hud.replay
  if (view === null) return drawRadar(columns, rows, sceneNow, ctx.hud.blips, ctx.hud.level, ctx.appearance.current, ctx.scene.activity === 'waiting', fx)
  const blips = view.blips.map((b, i) => ({ ...b, born: sceneNow - (view.ages[i] ?? 0) }))
  return drawRadar(columns, rows, sceneNow, blips, view.level, ctx.appearance.current, false, { ...fx, lock: null })
}
