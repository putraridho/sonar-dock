// The radar: a pure function from (size, time, contacts, threat) to cells. A sweeping beam over
// range rings, a blip per tool call, a lock on the newest, and a signal strip underneath.

import { ALERT_LEVEL } from '../domain/threat'
import { TOOLS } from '../domain/tools'
import type { ToolKind } from '../domain/tools'
import { TAU, clamp01, noise, smooth } from '../lib/math'
import { THEMES, mix, toolColor } from '../theme/palette'
import type { Mode } from '../theme/palette'
import { CellGrid, DEFAULT } from './cells'
import { DotCanvas } from './dots'

export type Blip = {
  angle: number
  radius: number
  kind: ToolKind
  isFailed: boolean
  glyph: string
  born: number
  isLive: boolean
  tag?: string
  /** The subagent that made the call; absent on the main loop. */
  agent?: number
}

/** What the radar shows beyond the scope itself: how worked-up the HUD is, and what it does about it. */
export type RadarFx = {
  /** 0 calm → 1 red alert; the beam and rings flush from green through amber to red. */
  stress: number
  /** A failure's flash, 1 → 0: a wash of red, and a jump of the scope where shake is on. */
  flash: number
  effects: { trails: boolean; vignette: boolean; scanlines: boolean; shake: boolean }
  /** The contact held for the person: brackets close on it and a crosshair runs through it. */
  lock: { blip: Blip; at: number } | null
  /** A call is stalled: the signal strip goes flat, in red. */
  isStalled: boolean
  /** The beam's bearing, where the caller keeps it (it speeds up with stress); else it follows the clock. */
  sweep?: number
}

export const CALM_FX: RadarFx = { stress: 0, flash: 0, effects: { trails: false, vignette: false, scanlines: false, shake: false }, lock: null, isStalled: false }

const BLIP_LIFE_MS = 60_000
/** Trails are drawn for contacts this young. */
const TRAIL_MS = 20_000
/** The brackets of a lock take this long to close. */
const LOCK_CLOSE_MS = 900
export const SWEEP_RAD_PER_S = 1.4
const LEGEND: readonly ToolKind[] = ['bash', 'edit', 'read', 'search', 'agent', 'web']
const LEGEND_ROWS = 7

// The legend: the usual six, then any other kind on the scope, while there is room.
export function legendOf(blips: readonly Pick<Blip, 'kind'>[]): ToolKind[] {
  const extra = [...new Set(blips.map(b => b.kind))].filter(k => !LEGEND.includes(k))
  return [...LEGEND, ...extra].slice(0, LEGEND_ROWS)
}

export const SCOPE_ROWS = 16
export const SIGNAL_ROWS = 4
export const RADAR_ROWS = SCOPE_ROWS + SIGNAL_ROWS

export function radarSize(bodyColumns: number): { columns: number; rows: number } {
  return { columns: Math.max(34, Math.min(80, bodyColumns)), rows: RADAR_ROWS }
}

export function sweepAngle(now: number): number {
  return ((now / 1000) * SWEEP_RAD_PER_S) % TAU
}

// How far behind the beam an angle lies, 0 → TAU.
function behind(sweep: number, angle: number): number {
  return (((sweep - angle) % TAU) + TAU) % TAU
}

function dotNoise(x: number, y: number, seed: number): number {
  return noise(x * 127.1 + y * 311.7 + seed * 74.7)
}

type Spot = { x: number; y: number; blip: Blip; heat: number }

// Where the HUD is worked up the rim of the scope shows it: the edges darken toward red (vignette),
// alternate rows dim (scanlines), and a failure washes the whole scope red for a moment.
function edgeEffects(cells: CellGrid, P: (typeof THEMES)[Mode], stress: number, fx: RadarFx): void {
  const { vignette, scanlines } = fx.effects
  if (!vignette && !scanlines && fx.flash <= 0) return
  const w = cells.words
  const mx = (cells.columns - 1) / 2
  const my = (cells.rows - 1) / 2
  for (let row = 0; row < cells.rows; row++) {
    for (let col = 0; col < cells.columns; col++) {
      const i = cells.at(col, row) * 3
      let fg = w[i + 1]!
      let bg = w[i + 2]!
      const d = Math.max(Math.abs(col - mx) / (mx || 1), Math.abs(row - my) / (my || 1))
      const edge = vignette ? smooth((d - 0.7) / 0.3) * (0.15 + 0.5 * stress) : 0
      const wash = fx.flash * 0.4
      const k = clamp01(edge + wash)
      if (k > 0) {
        if (fg !== DEFAULT) fg = mix(fg, P.red, k)
        if (bg !== DEFAULT) bg = mix(bg, P.red, k * 0.45)
      }
      if (scanlines && row % 2 === 1 && fg !== DEFAULT) fg = mix(fg, P.screen, 0.3)
      w[i + 1] = fg
      w[i + 2] = bg
    }
  }
}

export function drawRadar(columns: number, rows: number, now: number, blips: readonly Blip[], threat: number, mode: Mode = 'dark', isWaiting = false, fx: RadarFx = CALM_FX): Uint32Array {
  const P = THEMES[mode]
  const bg = P.isClear ? DEFAULT : P.screen
  const colorOf = (b: Blip) => (b.isFailed ? P.red : toolColor(P, b.kind))
  const dots = new DotCanvas(columns, rows)
  const W = dots.width
  const H = dots.height
  const scopeH = Math.min(H, SCOPE_ROWS * 4)
  // A failure's flash shakes the scope for a moment, where shake is on.
  const shake = fx.effects.shake && fx.flash > 0 ? (noise(Math.floor(now / 40) * 3.1) - 0.5) * 5 * fx.flash : 0
  const cx = W / 2 + shake
  const cy = scopeH / 2 + (fx.effects.shake && fx.flash > 0 ? (noise(Math.floor(now / 40) * 7.7) - 0.5) * 3 * fx.flash : 0)
  const R = Math.min(W / 2 - 8, scopeH / 2 - 6)
  const sweep = fx.sweep ?? sweepAngle(now)
  const pulse = (Math.sin(now / 180) + 1) / 2
  const isAlert = threat >= ALERT_LEVEL
  const s = clamp01(fx.stress)
  // Blocked on the person: the beam and the rings turn amber, a red alert still wins.
  const isCalling = isWaiting && !isAlert
  // With stress the color flushes from the calm beam through amber to red as it rises; without it
  // (calm intensity) a red alert turns the beam red at once, as it always has.
  const amberK = smooth(s / 0.45) * 0.7
  const redK = smooth((s - 0.4) / 0.5) * 0.75
  const flushed = mix(mix(P.accent, P.amber, amberK), P.red, redK)
  const beam = s > 0 ? (isCalling && redK < 0.2 ? mix(P.accent, P.amber, 0.8) : flushed) : isAlert ? mix(P.accent, P.red, 0.75) : isCalling ? mix(P.accent, P.amber, 0.8) : P.accent
  const gridFlush = mix(mix(P.grid, P.amber, amberK * 0.6), P.red, redK * (0.4 + 0.6 * pulse))
  const grid = s > 0 ? (isCalling && redK < 0.2 ? mix(P.grid, P.amber, 0.3 + 0.5 * pulse) : gridFlush) : isAlert ? mix(P.grid, P.red, 0.3 + 0.5 * pulse) : isCalling ? mix(P.grid, P.amber, 0.3 + 0.5 * pulse) : P.grid
  const live = blips.filter(b => now - b.born <= BLIP_LIFE_MS)

  // Sweep trail: a shimmering phosphor wedge behind the beam, densest at its edge.
  const seed = Math.floor(now / 110)
  for (let y = 0; y < scopeH; y++) {
    for (let x = 0; x < W; x++) {
      const r = Math.hypot(x - cx, y - cy)
      if (r > R - 0.5 || r < 1) continue
      const d = behind(sweep, Math.atan2(y - cy, x - cx))
      if (d > 1.8) continue
      const p = Math.pow(1 - d / 1.8, 2.6)
      if (dotNoise(x, y, seed) < 0.06 + p * 0.85) dots.plot(x, y, 0.1 + 0.7 * p, beam)
    }
  }

  // Grid: rim, range rings, crosshair, bearing ticks, a counter-rotating outer ring.
  dots.arc(cx, cy, R, 0.65, grid)
  dots.arc(cx, cy, R * 0.66, 0.35, grid, 48)
  dots.arc(cx, cy, R * 0.33, 0.35, grid, 24)
  dots.arc(cx, cy, R + 5, 0.22, grid, 12, -now / 2600)
  for (let t = -R; t <= R; t += 3) {
    dots.plot(cx + t, cy, 0.28, grid)
    dots.plot(cx, cy + t, 0.28, grid)
  }
  for (let deg = 0; deg < 360; deg += 30) {
    const a = (deg / 360) * TAU
    const long = deg % 90 === 0 ? 3 : 1.5
    for (let r = R + 1; r <= R + long; r += 0.5) dots.plot(cx + Math.cos(a) * r, cy + Math.sin(a) * r, 0.5, grid)
  }
  dots.plot(cx, cy, 1, mix(beam, P.hi, 0.5 * pulse))

  // The beam, with a bright leading edge.
  for (let r = 0; r <= R; r += 0.4) {
    dots.plot(cx + Math.cos(sweep) * r, cy + Math.sin(sweep) * r, 1, mix(beam, P.hi, 0.45))
    dots.plot(cx + Math.cos(sweep - 0.05) * r, cy + Math.sin(sweep - 0.05) * r, 0.75, beam)
  }

  // Trails: from the center out to each young contact, a faint vector line, where stress is up.
  if (fx.effects.trails && s >= 0.2) {
    for (const b of live) {
      const age = now - b.born
      if (age > TRAIL_MS) continue
      const fade = 1 - age / TRAIL_MS
      dots.line(cx, cy, cx + Math.cos(b.angle) * b.radius * R, cy + Math.sin(b.angle) * b.radius * R, 0.1 + 0.25 * fade * s, mix(colorOf(b), beam, 0.3))
    }
  }

  // Contacts: brightest as the beam passes, while their call runs, and when new.
  const spots: Spot[] = live.map(blip => {
    const age = now - blip.born
    const x = cx + Math.cos(blip.angle) * blip.radius * R
    const y = cy + Math.sin(blip.angle) * blip.radius * R
    const fade = 1 - age / BLIP_LIFE_MS
    const d = behind(sweep, blip.angle)
    const flare = d < 1.2 ? Math.pow(1 - d / 1.2, 1.5) : 0
    const throb = blip.isLive ? 0.6 + 0.4 * Math.sin(now / 110) : 0
    const fresh = age < 1500 ? 1 - age / 1500 : 0
    const heat = Math.max(flare, throb, fresh)
    const i = Math.max(0.5, (0.55 + 0.45 * heat) * (0.6 + 0.4 * fade))
    const size = 1.5 + 0.8 * heat
    for (let oy = -2; oy <= 2; oy++) {
      for (let ox = -2; ox <= 2; ox++) if (Math.hypot(ox, oy) <= size) dots.plot(x + ox, y + oy, i, colorOf(blip))
    }
    if (fresh > 0) dots.arc(x, y, 2 + 9 * (1 - fresh), 0.25 + 0.6 * fresh, colorOf(blip))
    return { x, y, blip, heat }
  })

  // Target lock: brackets snap in around the newest contact, or, for a call held for the person,
  // close on it from far out and a crosshair runs through it.
  const held = fx.lock === null ? undefined : spots.find(sp => sp.blip === fx.lock!.blip)
  const target = held ?? spots[spots.length - 1]
  if (target) {
    const isHeld = held !== undefined
    const close = Math.min(1, (now - (isHeld ? fx.lock!.at : target.blip.born)) / (isHeld ? LOCK_CLOSE_MS : 700))
    const half = (isHeld ? 20 : 12) - (isHeld ? 14 : 6.5) * (1 - Math.pow(1 - close, 3))
    const arm = isHeld ? 3.5 : 2.5
    const i = close < 1 ? 1 : 0.55 + 0.45 * pulse
    const c = mix(isHeld ? P.red : colorOf(target.blip), P.hi, isHeld ? 0.2 + 0.3 * pulse : 0.3)
    for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const x = target.x + sx * half
      const y = target.y + sy * half
      dots.line(x, y, x - sx * arm, y, i, c)
      dots.line(x, y, x, y - sy * arm, i, c)
    }
    if (isHeld && close >= 1) {
      dots.line(target.x, 0, target.x, scopeH, 0.18 + 0.12 * pulse, P.red)
      dots.line(0, target.y, W, target.y, 0.18 + 0.12 * pulse, P.red)
    }
  }

  // The signal strip: activity as a scrolling oscilloscope trace.
  const stripTop = scopeH
  const stripH = H - scopeH
  const hasStrip = stripH >= 8
  if (hasStrip) {
    const mid = stripTop + stripH / 2
    const amp = stripH / 2 - 1.5
    const span = 30_000
    let prev: number | null = null
    for (let x = 0; x < W; x++) {
      const t = now - ((W - 1 - x) / (W - 1)) * span
      let v = 0.05 * Math.sin(t / 140) + 0.04 * (dotNoise(Math.floor(t / 90), 7, 0) - 0.5)
      if (fx.isStalled) v = 0.012 * Math.sin(t / 300)
      else for (const b of live) {
        const dt = (t - b.born) / 700
        if (dt > -3 && dt < 3) v += Math.exp(-dt * dt) * Math.sin(t / 22 + b.angle * 9) * (0.75 + 0.25 * b.radius)
      }
      const y = mid - Math.max(-1, Math.min(1, v)) * amp
      const edge = x / (W - 1)
      if (prev !== null) dots.line(x - 1, prev, x, y, 0.35 + 0.6 * edge, fx.isStalled ? mix(P.grid, P.red, 0.4 + 0.6 * edge) : mix(P.grid, beam, 0.35 + 0.65 * edge))
      prev = y
    }
    for (let x = 0; x < W; x += 4) dots.plot(x, mid, 0.2, grid)
  }

  const cells = new CellGrid(columns, rows, bg)
  dots.fold(cells, ({ best, color }) => [mix(P.screen, color, P.floor + (1 - P.floor) * best), bg])
  const write = (x: number, y: number, text: string, fg: number) => cells.write(x, y, text, fg, bg)
  edgeEffects(cells, P, s, fx)

  // Tags beside the three newest contacts.
  for (const spot of spots.slice(-3)) {
    if (!spot.blip.tag) continue
    const col = Math.round(spot.x / 2) + 2
    const tag = spot.blip.tag.slice(0, 14)
    const x = col + tag.length < columns ? col : Math.round(spot.x / 2) - 2 - tag.length
    write(x, Math.round(spot.y / 4), tag, mix(P.screen, colorOf(spot.blip), Math.max(P.floor + 0.15, 0.55) + 0.45 * spot.heat))
  }

  // Readouts in the margins, where the scope leaves room.
  const scopeLeft = Math.floor((cx - R - 8) / 2)
  if (scopeLeft >= 9) {
    const count = (n: number) => String(n).padStart(2, '0')
    write(1, 1, 'BEARING', P.label)
    write(1, 2, `${String(Math.round((sweep / TAU) * 360) % 360).padStart(3, '0')}°`, P.accent)
    write(1, 4, 'CONTACTS', P.label)
    write(1, 5, count(live.length), P.accent)
    write(1, 7, 'ACTIVE', P.label)
    write(1, 8, count(live.filter(b => b.isLive).length), P.accent)
    write(1, 10, held ? 'LOCKED' : 'LOCK', held ? mix(P.red, P.hi, 0.3 * pulse) : P.label)
    write(1, 11, target?.blip.tag ? target.blip.tag.slice(0, scopeLeft - 1) : '——', target ? mix(held ? P.red : colorOf(target.blip), P.hi, 0.2) : P.label)
    const isRed = isAlert || redK > 0.5
    write(1, 13, held ? '⌖ HELD' : isRed ? '▲ ALERT' : isCalling ? 'AWAITING' : s >= 0.25 ? '△ ELEVATED' : 'TRACKING', isRed || held ? mix(P.red, P.hi, 0.3 * pulse) : isCalling || s >= 0.25 ? mix(P.amber, P.hi, 0.3 * pulse) : P.label)
    const lx = columns - 7
    legendOf(live).forEach((kind, n) => {
      write(lx, 1 + n * 2, '⣿', P.tools[kind])
      write(lx + 2, 1 + n * 2, TOOLS[kind].tag, P.label)
    })
  }
  if (hasStrip) write(1, Math.floor(stripTop / 4), fx.isStalled ? 'FLATLINE' : 'SIGNAL', fx.isStalled ? P.red : P.label)

  return cells.words
}
