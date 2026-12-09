import { describe, expect, test } from 'claude-code/testing'

import { ACCESS_INVALID, NO_ACCESS, accessOf, accessReport, parseAccess } from '../hooks/domain/access'
import { bootNotes } from '../hooks/domain/boot'
import { DEFAULT_INTENSITY, INTENSITY_INVALID, effectsOf, intensityOf, intensityReport, parseIntensity } from '../hooks/domain/intensity'
import { COMPACT_MIN, FULL_MIN, LAYOUT_INVALID, layoutChoiceOf, layoutOf, layoutReport, parseLayout } from '../hooks/domain/layout'
import { medalsOf, missionOf, ratingOf, scoreOf } from '../hooks/domain/mission'
import { NOTICE_LIMIT, isToasted, noticed } from '../hooks/domain/notice'
import type { Notice } from '../hooks/domain/notice'
import { FALL_MS, FLASH_MS, HELD_STRESS, RISE_MS, alertnessOf, flashAt, quantized, stressStep, stressTarget } from '../hooks/domain/stress'
import { SIGNATURE_COUNT } from '../hooks/domain/threat'
import { Look } from '../hooks/runtime/look'
import { Motion } from '../hooks/motion/motion'
import { CALM_FX, drawRadar } from '../hooks/raster/radar'
import type { Blip, RadarFx } from '../hooks/raster/radar'
import { drawCore } from '../hooks/raster/core'
import { Hud } from '../hooks/runtime/hud'
import { replayView } from '../hooks/runtime/replayview'
import { Stress } from '../hooks/runtime/stress'
import { INITIAL } from '../hooks/runtime/state'
import { SWATCHES, THEMES, applyAccess } from '../hooks/theme/palette'
import type { LogLine } from '../types'

const near = (actual: number, want: number) => expect(Math.abs(actual - want)).toBeLessThan(1e-9)
const FX = (over: Partial<RadarFx> = {}): RadarFx => ({ ...CALM_FX, ...over })
const blip = (over: Partial<Blip> = {}): Blip => ({ angle: 1, radius: 0.5, kind: 'bash', isFailed: false, glyph: 'x', born: 0, isLive: false, ...over })
const same = (a: Uint32Array, b: Uint32Array) => a.length === b.length && a.every((v, i) => v === b[i])

describe('intensity', () => {
  test('reads calm, tactical, combat, and shows with nothing', async () => {
    expect(parseIntensity('')).toEqual({ kind: 'show' })
    expect(parseIntensity(' COMBAT ')).toEqual({ kind: 'set', level: 'combat' })
    for (const bad of ['loud', 'on', 'calm tactical']) expect(parseIntensity(bad)).toEqual({ kind: 'invalid' })
    expect(INTENSITY_INVALID).toMatch(/calm, tactical or combat/)
  })

  test('keeps a valid setting from the store and defaults to tactical', async () => {
    expect(DEFAULT_INTENSITY).toBe('tactical')
    for (const level of ['calm', 'tactical', 'combat'] as const) expect(intensityOf(level)).toBe(level)
    for (const stored of [undefined, null, 'loud', 1, true]) expect(intensityOf(stored)).toBe('tactical')
  })

  test('each setting turns on more: nothing, the escalation, then everything', async () => {
    const [calm, tactical, combat] = (['calm', 'tactical', 'combat'] as const).map(effectsOf)
    expect(calm).toMatchObject({ escalate: false, trails: false, vignette: false, scanlines: false, flash: false, shake: false, hum: false, layeredSound: false, toasts: 'urgent' })
    expect(tactical).toMatchObject({ escalate: true, trails: true, flash: true, layeredSound: true, vignette: false, scanlines: false, shake: false, hum: false, toasts: 'notice' })
    expect(combat).toMatchObject({ escalate: true, trails: true, vignette: true, scanlines: true, flash: true, shake: true, hum: true, layeredSound: true, toasts: 'all' })
    for (const level of ['calm', 'tactical', 'combat'] as const) expect(intensityReport(level)).toMatch(new RegExp(`^Sonar Dock intensity: ${level}\\.`))
  })

  test('reduced motion takes away what moves, and nothing else', async () => {
    const look = new Look()
    look.intensity = 'combat'
    expect(look.effects).toMatchObject({ flash: true, shake: true, scanlines: true, hum: true, trails: true })
    look.access = { ...NO_ACCESS, isReduced: true }
    expect(look.effects).toMatchObject({ flash: false, shake: false, scanlines: false, hum: false, trails: false, escalate: true, vignette: true, toasts: 'all' })
  })
})

describe('notices in tiers', () => {
  test('an urgent notice is toasted always, a notice unless calm, a quiet one only at combat', async () => {
    for (const intensity of ['calm', 'tactical', 'combat'] as const) expect(isToasted('urgent', effectsOf(intensity))).toBe(true)
    expect(['calm', 'tactical', 'combat'].map(i => isToasted('notice', effectsOf(i as 'calm')))).toEqual([false, true, true])
    expect(['calm', 'tactical', 'combat'].map(i => isToasted('quiet', effectsOf(i as 'calm')))).toEqual([false, false, true])
  })

  test('keeps the newest notices, and drops the oldest past the limit', async () => {
    let list: Notice[] = []
    for (let i = 0; i < NOTICE_LIMIT + 5; i++) list = noticed(list, { at: i, tier: 'quiet', text: `n${i}` })
    expect(list).toHaveLength(NOTICE_LIMIT)
    expect(list[0]?.text).toBe('n5')
    expect(list.at(-1)?.text).toBe(`n${NOTICE_LIMIT + 4}`)
  })
})

describe('stress', () => {
  test('follows the threat level, and a held call is at least as stressful as HELD_STRESS', async () => {
    expect([0, 1, 2, 3, 4, 5].map(l => stressTarget(l, false))).toEqual([0, 0.12, 0.38, 0.72, 1, 1])
    expect(stressTarget(0, true)).toBe(HELD_STRESS)
    expect(stressTarget(4, true)).toBe(1)
    expect(stressTarget(-3, false)).toBe(0)
    expect(stressTarget(99, false)).toBe(1)
  })

  test('rises fast and falls slowly, and never overshoots its target', async () => {
    expect(stressStep(0, 1, RISE_MS)).toBe(1)
    near(stressStep(0, 1, RISE_MS / 2), 0.5)
    near(stressStep(1, 0, FALL_MS / 2), 0.5)
    expect(stressStep(0.4, 0.5, 100_000)).toBe(0.5)
    expect(stressStep(0.4, 0.1, 100_000)).toBe(0.1)
    expect(FALL_MS).toBeGreaterThan(RISE_MS * 4)
  })

  test('a flash fades from 1 to 0 over its length, and is none before it began or when there was none', async () => {
    expect(flashAt(null, 100)).toBe(0)
    expect(flashAt(1000, 999)).toBe(0)
    expect(flashAt(1000, 1000)).toBe(1)
    near(flashAt(1000, 1000 + FLASH_MS / 2), 0.5)
    expect(flashAt(1000, 1000 + FLASH_MS)).toBe(0)
  })

  test('names how worked-up the HUD is, and keys a redraw on what would look different', async () => {
    expect([0, 0.2, 0.3, 0.59, 0.6, 1].map(alertnessOf)).toEqual(['calm', 'calm', 'elevated', 'elevated', 'alert', 'alert'])
    expect(quantized(0.52, 0.34)).toBe(quantized(0.5, 0.3))
    expect(quantized(0.52, 0)).not.toBe(quantized(0.6, 0))
    expect(quantized(0, 1)).toBe(10)
  })

  test('the runtime follows the target up, then down, and is calm with escalation off', async () => {
    const s = new Stress()
    s.setLevel(4)
    s.value(0, true)
    expect(s.value(RISE_MS, true)).toBe(1)
    s.setLevel(0)
    near(s.value(RISE_MS + FALL_MS / 2, true), 0.5)
    expect(s.value(RISE_MS + FALL_MS * 2, true)).toBe(0)
    s.setLevel(4)
    expect(s.value(RISE_MS + FALL_MS * 3, false)).toBe(0)
  })

  test('a held call holds the stress up until it is released, by id or all at once', async () => {
    const s = new Stress()
    s.value(0, true)
    s.hold('a')
    s.hold('b')
    expect(s.isHeld).toBe(true)
    expect(s.value(RISE_MS, true)).toBe(HELD_STRESS)
    s.release('a')
    expect(s.isHeld).toBe(true)
    s.release('b')
    expect(s.isHeld).toBe(false)
    s.hold('c')
    s.release()
    expect(s.isHeld).toBe(false)
  })

  test('the beam keeps its bearing as it speeds up: no jump when the stress rises', async () => {
    const s = new Stress()
    s.sweep(0, 0)
    const a = s.sweep(1000, 0)
    const b = s.sweep(1010, 1)
    const c = s.sweep(1020, 1)
    expect(b - a).toBeGreaterThan(0)
    expect(b - a).toBeLessThan(0.05)
    expect(c - b).toBeGreaterThan(b - a - 1e-12)
  })

  test('with reduced motion the beam turns at a fraction of its speed, at any stress', async () => {
    const full = new Stress()
    const slow = new Stress()
    full.sweep(0, 0)
    slow.sweep(0, 0, 0.15)
    near(slow.sweep(1000, 0, 0.15) / full.sweep(1000, 0), 0.15)
  })

  test('the flash is read from when a failure landed, and forgotten once over', async () => {
    const s = new Stress()
    s.flash(1000)
    expect(s.flashValue(1000)).toBe(1)
    expect(s.flashValue(1000 + FLASH_MS + 1)).toBe(0)
  })
})

describe('layout', () => {
  test('reads auto, full, compact, focus; and keeps a valid choice from the store', async () => {
    expect(parseLayout('')).toEqual({ kind: 'show' })
    expect(parseLayout('Compact')).toEqual({ kind: 'set', choice: 'compact' })
    expect(parseLayout('huge')).toEqual({ kind: 'invalid' })
    expect(LAYOUT_INVALID).toMatch(/auto, full, compact or focus/)
    expect(['full', 'compact', 'focus', 'auto'].map(layoutChoiceOf)).toEqual(['full', 'compact', 'focus', 'auto'])
    for (const stored of [undefined, 'huge', 1]) expect(layoutChoiceOf(stored)).toBe('auto')
    for (const c of ['auto', 'full', 'compact', 'focus'] as const) expect(layoutReport(c)).toMatch(new RegExp(`^Sonar Dock layout: ${c}\\.`))
  })

  test('auto takes the richest layout the room holds, and a choice is kept whatever the room', async () => {
    expect(layoutOf('auto', FULL_MIN.columns, FULL_MIN.rows)).toBe('full')
    expect(layoutOf('auto', FULL_MIN.columns - 1, FULL_MIN.rows)).toBe('compact')
    expect(layoutOf('auto', FULL_MIN.columns, FULL_MIN.rows - 1)).toBe('compact')
    expect(layoutOf('auto', COMPACT_MIN.columns, COMPACT_MIN.rows)).toBe('compact')
    expect(layoutOf('auto', COMPACT_MIN.columns - 1, 80)).toBe('focus')
    expect(layoutOf('auto', 120, COMPACT_MIN.rows - 1)).toBe('focus')
    for (const choice of ['full', 'compact', 'focus'] as const) expect(layoutOf(choice, 10, 5)).toBe(choice)
  })
})

describe('access', () => {
  test('reads each setting, and the way back to normal', async () => {
    expect(parseAccess('')).toEqual({ kind: 'show' })
    expect(parseAccess('motion reduced')).toEqual({ kind: 'motion', isReduced: true })
    expect(parseAccess('MOTION full')).toEqual({ kind: 'motion', isReduced: false })
    expect(parseAccess('contrast high')).toEqual({ kind: 'contrast', isHigh: true })
    expect(parseAccess('contrast normal')).toEqual({ kind: 'contrast', isHigh: false })
    expect(parseAccess('colors safe')).toEqual({ kind: 'colors', isSafe: true })
    expect(parseAccess('colors normal')).toEqual({ kind: 'colors', isSafe: false })
    for (const bad of ['motion', 'motion fast', 'colors high', 'contrast high now', 'sound on']) expect(parseAccess(bad)).toEqual({ kind: 'invalid' })
    expect(ACCESS_INVALID).toMatch(/motion reduced\|full/)
    expect([true, false, undefined, 1, 'true'].map(accessOf)).toEqual([true, false, false, false, false])
  })

  test('words the settings', async () => {
    expect(accessReport(NO_ACCESS)).toBe('Sonar Dock access: motion full · contrast normal · colors normal.')
    expect(accessReport({ isReduced: true, contrast: true, safe: true })).toMatch(/motion reduced .* · contrast high · colors safe for color blindness/)
  })

  test('safe colors take red away from the calm end, and high contrast strengthens the text, and normal puts it all back', async () => {
    const dark = { ink: THEMES.dark.ink, accent: THEMES.dark.accent, red: THEMES.dark.red, threat: [...THEMES.dark.threat], swatch: SWATCHES.dark.accent }
    applyAccess({ contrast: false, safe: true })
    expect(THEMES.dark.accent).not.toBe(dark.accent)
    expect(THEMES.dark.threat[0]).toBe(THEMES.dark.accent)
    expect(THEMES.dark.threat[4]).toBe(0xff4da6)
    expect(THEMES.dark.threat).toHaveLength(dark.threat.length)
    expect(SWATCHES.dark.accent).toBe('#4fd8ff')
    expect(THEMES.dark.ink).toBe(dark.ink)
    applyAccess({ contrast: true, safe: false })
    expect(THEMES.dark.ink).toBe(0xffffff)
    expect(THEMES.light.ink).toBe(0x000000)
    expect(THEMES.dark.accent).toBe(dark.accent)
    applyAccess({ contrast: true, safe: true })
    expect(THEMES.dark.ink).toBe(0xffffff)
    expect(THEMES.dark.accent).not.toBe(dark.accent)
    applyAccess({ contrast: false, safe: false })
    expect(THEMES.dark).toMatchObject({ ink: dark.ink, accent: dark.accent, red: dark.red })
    expect(THEMES.dark.threat).toEqual(dark.threat)
    expect(SWATCHES.dark.accent).toBe(dark.swatch)
  })

  test('reduced motion makes every entrance complete and every value land at once', async () => {
    const m = new Motion()
    expect(m.entrance('row', 1000)).toBeGreaterThanOrEqual(0)
    m.isReduced = true
    expect(m.entrance('another', 1000)).toBe(1)
    expect(m.glide('gauge', 80)).toBe(80)
    expect(m.afterglow('row', 1)).toBe(0)
  })
})

describe('the mission report', () => {
  const stats = (over: Partial<typeof INITIAL.stats> = {}) => ({ ...INITIAL.stats, ...over })

  test('starts at 100 and loses points for errors, a high threat and failing suites', async () => {
    expect(scoreOf(stats())).toBe(100)
    expect(scoreOf(stats({ errors: 2 }))).toBe(88)
    expect(scoreOf(stats({ errors: 100 }))).toBe(60)
    expect(scoreOf(stats({ peak: 3 }))).toBe(88)
    expect(scoreOf(stats({ peak: 4 }))).toBe(78)
    expect(scoreOf(stats({ tests: { runs: 5, passed: 3, recent: [] } }))).toBe(92)
    expect(scoreOf(stats({ errors: 100, peak: 5, tests: { runs: 50, passed: 0, recent: [] } }))).toBe(0)
  })

  test('rates S from 95, A from 85, B from 70, and C below', async () => {
    expect([100, 95, 94, 85, 84, 70, 69, 0].map(ratingOf)).toEqual(['S', 'S', 'A', 'A', 'B', 'B', 'C', 'C'])
  })

  test('awards a medal for each thing that can be counted', async () => {
    expect(medalsOf(stats({ ops: 5 }), null, null)).toEqual(['CLEAN SWEEP'])
    expect(medalsOf(stats({ ops: 4 }), null, null)).toEqual([])
    expect(medalsOf(stats({ ops: 5, errors: 1 }), null, null)).toEqual([])
    expect(medalsOf(stats(), 1, 5)).toEqual(['UNDER BUDGET'])
    expect(medalsOf(stats(), 5, 5)).toEqual([])
    expect(medalsOf(stats({ ops: 10, errors: 1 }), null, null)).toEqual(['STEADY HAND'])
    expect(medalsOf(stats({ ops: 10, errors: 1, peak: 3 }), null, null)).toEqual([])
    expect(medalsOf(stats({ tests: { runs: 3, passed: 3, recent: [] } }), null, null)).toEqual(['GREEN BOARD'])
    expect(medalsOf(stats({ tests: { runs: 3, passed: 2, recent: [] } }), null, null)).toEqual([])
    expect(medalsOf(stats({ saved: { calls: 3, tokens: 0, pauses: 0, holds: 0, recent: [] } }), null, null)).toEqual(['FRUGAL'])
  })

  test('puts it together: a flawless watch is S with every medal it earned', async () => {
    const m = missionOf(stats({ ops: 12, tests: { runs: 4, passed: 4, recent: [] } }), 2, 5)
    expect(m).toMatchObject({ rating: 'S', score: 100 })
    expect(m.verdict).toMatch(/^Flawless/)
    expect(m.medals).toEqual(['CLEAN SWEEP', 'UNDER BUDGET', 'STEADY HAND', 'GREEN BOARD'])
    expect(missionOf(stats({ errors: 9, peak: 4 }), null, null)).toMatchObject({ rating: 'C' })
  })
})

describe('the boot notes', () => {
  const facts = { platform: 'macos', mode: 'dark', intensity: 'tactical', signatures: SIGNATURE_COUNT, rules: 0, usage: '5-hour 37%', guard: true, saver: false, hold: false, sound: true, budget: 5, sessions: 3 }

  test('say what each line found, in the order of the boot lines', async () => {
    const notes = bootNotes(facts)
    expect(notes).toHaveLength(6)
    expect(notes[0]).toBe('macos')
    expect(notes[1]).toBe('dark · tactical')
    expect(notes[2]).toBe(`${SIGNATURE_COUNT} signatures`)
    expect(notes[3]).toBe('5-hour 37%')
    expect(notes[4]).toBe('guard on · saver off · hold off · sound on · budget $5.00')
    expect(notes[5]).toBe('3 sessions kept')
  })

  test('name what is not there yet', async () => {
    const notes = bootNotes({ ...facts, rules: 2, usage: null, budget: null, sessions: 0 })
    expect(notes[2]).toBe(`${SIGNATURE_COUNT} signatures + 2 rules of yours`)
    expect(notes[3]).toBe('awaiting a reading')
    expect(notes[4]).toMatch(/no budget$/)
    expect(notes[5]).toBe('none yet')
    expect(SIGNATURE_COUNT).toBeGreaterThan(10)
  })
})

describe('the radar, worked up', () => {
  const size = [48, 20] as const
  const base = drawRadar(size[0], size[1], 5000, [blip({ born: 4000 })], 0, 'dark', false, FX())

  test('draws the same as ever with no stress', async () => {
    expect(same(drawRadar(size[0], size[1], 5000, [blip({ born: 4000 })], 0, 'dark'), base)).toBe(true)
    expect(base.length).toBe(size[0] * size[1] * 3)
  })

  test('flushes with the stress, and each step is drawn differently', async () => {
    const [low, mid, high] = [0.1, 0.45, 1].map(stress => drawRadar(size[0], size[1], 5000, [blip({ born: 4000 })], 0, 'dark', false, FX({ stress })))
    expect(same(low!, base)).toBe(false)
    expect(same(low!, mid!)).toBe(false)
    expect(same(mid!, high!)).toBe(false)
  })

  test('draws the trails, the vignette, the scanlines and the flash only where they are on', async () => {
    const drawn = (fx: Partial<RadarFx>, effects: Partial<RadarFx['effects']> = {}) => drawRadar(size[0], size[1], 5000, [blip({ born: 4000 })], 0, 'dark', false, FX({ stress: 0.6, ...fx, effects: { ...CALM_FX.effects, ...effects } }))
    const plain = drawn({})
    expect(same(drawn({}, { trails: true }), plain)).toBe(false)
    expect(same(drawn({}, { vignette: true }), plain)).toBe(false)
    expect(same(drawn({}, { scanlines: true }), plain)).toBe(false)
    expect(same(drawn({ flash: 0.8 }), plain)).toBe(false)
    expect(same(drawn({ flash: 0.8 }, { shake: true }), drawn({ flash: 0.8 }))).toBe(false)
    // Trails are for where the stress is up.
    const calmTrails = drawRadar(size[0], size[1], 5000, [blip({ born: 4000 })], 0, 'dark', false, FX({ stress: 0.1, effects: { ...CALM_FX.effects, trails: true } }))
    const calmNoTrails = drawRadar(size[0], size[1], 5000, [blip({ born: 4000 })], 0, 'dark', false, FX({ stress: 0.1 }))
    expect(same(calmTrails, calmNoTrails)).toBe(true)
  })

  test('locks on a held call with brackets and a crosshair, and says so in the margin', async () => {
    const held = blip({ born: 4000, isLive: true, tag: 'rm -rf build' })
    const without = drawRadar(size[0], size[1], 5200, [held], 0, 'dark', true, FX())
    const locked = drawRadar(size[0], size[1], 5200, [held], 0, 'dark', true, FX({ lock: { blip: held, at: 4000 } }))
    expect(same(locked, without)).toBe(false)
    // Once closed, the crosshair is drawn too: later frames still differ from the unlocked scope.
    expect(same(drawRadar(size[0], size[1], 6200, [held], 0, 'dark', true, FX({ lock: { blip: held, at: 4000 } })), drawRadar(size[0], size[1], 6200, [held], 0, 'dark', true, FX()))).toBe(false)
  })

  test('flatlines the signal strip while a call is stalled', async () => {
    const live = [blip({ born: 4900, isLive: true })]
    expect(same(drawRadar(size[0], size[1], 5000, live, 0, 'dark', false, FX({ isStalled: true })), drawRadar(size[0], size[1], 5000, live, 0, 'dark', false, FX()))).toBe(false)
  })

  test('an alert with no stress (calm) still turns the radar red, as it always has', async () => {
    expect(same(drawRadar(size[0], size[1], 5000, [], 4, 'dark'), drawRadar(size[0], size[1], 5000, [], 0, 'dark'))).toBe(false)
  })

  test('a given bearing is kept where the caller keeps it', async () => {
    expect(same(drawRadar(size[0], size[1], 5000, [], 0, 'dark', false, FX({ sweep: 1 })), drawRadar(size[0], size[1], 5000, [], 0, 'dark', false, FX({ sweep: 2 })))).toBe(false)
  })

  test('the core flushes with the stress too, and keeps its size', async () => {
    const calm = drawCore(80, 5000, 'tool', 'bash', 'dark', 'Running shell', 'npm test', [])
    const hot = drawCore(80, 5000, 'tool', 'bash', 'dark', 'Running shell', 'npm test', [], 1)
    expect(hot.length).toBe(calm.length)
    expect(same(hot, calm)).toBe(false)
    expect(same(drawCore(80, 5000, 'tool', 'bash', 'dark', 'Running shell', 'npm test', [], 0), calm)).toBe(true)
  })
})

describe('the hud, locking on a held call', () => {
  test('locks one contact at a time, and lets it go by id or all at once', async () => {
    const hud = new Hud()
    hud.lockOn('a', 'bash', 'rm', 100)
    expect(hud.lock?.id).toBe('a')
    expect(hud.lock?.blip.isLive).toBe(true)
    hud.release('other')
    expect(hud.lock?.id).toBe('a')
    hud.lockOn('b', 'edit', 'key', 200)
    expect(hud.lock?.id).toBe('b')
    expect(hud.blips[0]?.isLive).toBe(false)
    hud.release('b')
    expect(hud.lock).toBeNull()
    hud.lockOn('c', 'bash', 'x', 300)
    hud.release()
    expect(hud.lock).toBeNull()
  })

  test('the status line names the saver and the hold', async () => {
    const hud = new Hud({ isOn: true }, { isOn: true, isBudgetHold: true })
    expect(hud.statusText()).toBe('◉ SONAR DOCK ▸ STANDBY · ⛨ GUARD · ♻ SAVER · ⏸ HOLD')
  })
})

describe('the replay, on the scope', () => {
  const line = (id: string, at: number, over: Partial<LogLine> = {}): LogLine => ({ id, at, tool: 'BASH', detail: `cmd ${id}`, state: 'ok', kind: 'bash', ...over })
  const lines = [line('a', 1000), line('p', 2000, { kind: 'prompt', tool: 'YOU' }), line('b', 5000, { state: 'err' }), line('c', 9000, { agent: 2 })]

  test('puts each call up to the cursor on the scope, aged as it was then, in a place of its own', async () => {
    const view = replayView(lines, 3, 4)
    expect(view.level).toBe(4)
    expect(view.blips).toHaveLength(3)
    expect(view.ages).toEqual([8000, 4000, 0])
    expect(view.blips.map(b => b.isFailed)).toEqual([false, true, false])
    expect(view.blips[2]?.agent).toBe(2)
    expect(view.blips.map(b => b.tag)).toEqual(['cmd a', 'cmd b', 'cmd c'])
    // The same call is in the same place every time.
    expect(replayView(lines, 3, 4).blips.map(b => [b.angle, b.radius])).toEqual(view.blips.map(b => [b.angle, b.radius]))
    for (const b of view.blips) {
      expect(b.angle).toBeGreaterThanOrEqual(0)
      expect(b.radius).toBeGreaterThan(0.1)
      expect(b.radius).toBeLessThan(1)
    }
  })

  test('shows fewer contacts earlier in the log, and an empty log shows none', async () => {
    expect(replayView(lines, 0, 0).blips).toHaveLength(1)
    expect(replayView(lines, 2, 1).ages).toEqual([4000, 0])
    expect(replayView([], 0, 2)).toEqual({ blips: [], ages: [], level: 2 })
    expect(replayView(lines, 99, 0).blips).toHaveLength(3)
  })
})
