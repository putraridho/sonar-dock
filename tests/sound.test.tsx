import type { TestBody } from 'claude-code/testing'
import { describe, expect, mock, test } from 'claude-code/testing'

import { CHIRP_TURN_MS, SOUND_ASSETS, SOUND_GAP_MS, isAllowed, parseSound, soundOf, soundReport, turnSound } from '../hooks/domain/sound'
import { SoundBoard } from '../hooks/runtime/sound'

describe('sonar sounds, the rules', () => {
  test('reads /sonar sound on, off, and nothing', async () => {
    expect(parseSound('')).toEqual({ kind: 'show' })
    expect(parseSound(' ON ')).toEqual({ kind: 'on' })
    expect(parseSound('off')).toEqual({ kind: 'off' })
    for (const bad of ['loud', 'yes', 'on off', '1']) expect(parseSound(bad)).toEqual({ kind: 'invalid' })
  })

  test('is off unless the store says true', async () => {
    expect(soundOf(true)).toBe(true)
    for (const stored of [undefined, null, false, 'on', 1, {}]) expect(soundOf(stored)).toBe(false)
    expect(soundReport(false)).toMatch(/^off\./)
    expect(soundReport(true)).toMatch(/^on\./)
  })

  test('each sound has its own clip under sounds/', async () => {
    expect(SOUND_ASSETS).toEqual({ ping: 'sounds/ping.wav', klaxon: 'sounds/klaxon.wav', chirp: 'sounds/chirp.wav', rise: 'sounds/rise.wav', lock: 'sounds/lock.wav', hum: 'sounds/hum.wav' })
  })

  test('holds a sound back inside the gap, but lets a klaxon over any other', async () => {
    expect(isAllowed('ping', null, 0)).toBe(true)
    const pinged = { kind: 'ping', at: 1000 } as const
    expect(isAllowed('ping', pinged, 1000 + SOUND_GAP_MS - 1)).toBe(false)
    expect(isAllowed('chirp', pinged, 1000 + SOUND_GAP_MS - 1)).toBe(false)
    expect(isAllowed('chirp', pinged, 1000 + SOUND_GAP_MS)).toBe(true)
    expect(isAllowed('klaxon', pinged, 1100)).toBe(true)
    const alarmed = { kind: 'klaxon', at: 1000 } as const
    expect(isAllowed('klaxon', alarmed, 1100)).toBe(false)
    expect(isAllowed('ping', alarmed, 1100)).toBe(false)
    expect(isAllowed('klaxon', alarmed, 1000 + SOUND_GAP_MS)).toBe(true)
    // A clock that stepped back does not mute anything.
    expect(isAllowed('ping', pinged, 500)).toBe(true)
  })

  test('only a signalling turn that ran long enough chirps', async () => {
    expect(turnSound(true, CHIRP_TURN_MS)).toBe('chirp')
    expect(turnSound(true, CHIRP_TURN_MS - 1)).toBe(null)
    expect(turnSound(false, CHIRP_TURN_MS * 10)).toBe(null)
  })
})

describe('the sound board', () => {
  test('is silent until switched on', async () => {
    const board = new SoundBoard()
    expect(board.pick('klaxon', 0)).toBe(null)
    board.isOn = true
    expect(board.pick('klaxon', 0)).toBe('sounds/klaxon.wav')
  })

  test('throttles, with the klaxon first, and forgets a sound it did not play', async () => {
    const board = new SoundBoard()
    board.isOn = true
    expect(board.pick('ping', 10_000)).toBe('sounds/ping.wav')
    expect(board.pick('chirp', 10_500)).toBe(null)
    expect(board.pick('klaxon', 10_600)).toBe('sounds/klaxon.wav')
    expect(board.pick('ping', 11_700)).toBe(null)
    expect(board.pick('ping', 12_100)).toBe('sounds/ping.wav')
  })
})

declare const setTimeout: (run: () => void, ms: number) => unknown

describe('sonar sounds, in the engine', () => {
  const played = (on: Parameters<TestBody>[1], fail = false) => {
    const clips: string[] = []
    on('audio.play', async (_$, e) => {
      clips.push((e.clip as { asset: string }).asset)
      if (fail) throw new Error('no player')
      return { value: undefined } as never
    })
    return clips
  }
  const quiet = (on: Parameters<TestBody>[1]) => {
    mock.store(on)
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.toast', async () => ({ value: undefined }) as never)
    on('ui.status', async () => ({ value: undefined }) as never)
  }
  const sonar = ($: Parameters<TestBody>[0], args: string) => $.command.run({ command: 'sonar', args } as never).then(r => (r as { text: string }).text)
  const rm = { tool: 'Bash', tool_use_id: 'toolu_rm', command: 'rm -rf build', description: 'Clean' } as never
  const turn = (durationMs: number) => ({ answer: 'done', durationMs, isAborted: false, turnId: `turn_${durationMs}`, reason: 'answer' }) as never
  const tick = () => new Promise<void>(r => void setTimeout(() => r(), 0))

  test('/sonar sound reports, turns on and off, and keeps it in the store', async ($, on) => {
    quiet(on)
    expect(await sonar($, 'sound')).toMatch(/^Sonar Dock sound: off\./)
    expect(await sonar($, 'sound on')).toMatch(/^Sonar Dock sound: on\./)
    expect(await sonar($, 'sound')).toMatch(/^Sonar Dock sound: on\./)
    expect(await sonar($, 'sound off')).toMatch(/^Sonar Dock sound: off\./)
    expect(await sonar($, 'sound loud')).toBe('Sonar Dock sound: say /sonar sound on or /sonar sound off.')
    expect(await sonar($, 'sound')).toMatch(/off\./)
  })

  test('plays nothing while off, the klaxon for a red alert once on, and not for a caution', async ($, on) => {
    quiet(on)
    const clips = played(on)
    on('tool.call', async () => ({ result: { stdout: '', stderr: '' } }) as never)

    await $.tool.call(rm)
    await tick()
    expect(clips).toEqual([])

    await sonar($, 'sound on')
    await $.tool.call({ ...(rm as object), tool_use_id: 'toolu_rm2' } as never)
    await tick()
    expect(clips).toEqual(['sounds/klaxon.wav'])

    // A caution (npm publish) is a toast and no sound, and a second alert inside the gap is held.
    await $.tool.call({ tool: 'Bash', tool_use_id: 'toolu_pub', command: 'npm publish', description: 'Publish' } as never)
    await $.tool.call({ ...(rm as object), tool_use_id: 'toolu_rm3' } as never)
    await tick()
    expect(clips).toEqual(['sounds/klaxon.wav'])
  })

  test('pings when a wait on the person begins, once, and chirps after a long turn only', async ($, on) => {
    quiet(on)
    const clips = played(on)
    on('tool.check', async () => ({ decision: 'ask' }) as never)
    on('ui.notify', async () => ({ value: { isSent: true, channel: 'client' } }) as never)
    on('turn.complete', async () => ({ text: '' }) as never)
    on('session.state', async (_$, e) => ({ status: e.status }) as never)
    await sonar($, 'sound on')

    await $.tool.check({ tool: 'Bash', input: { command: 'npm publish' }, tool_use_id: 'toolu_ask', approver: 'person' } as never)
    await $.session.state({ status: 'waiting' })
    await tick()
    expect(clips).toEqual(['sounds/ping.wav'])

    await $.session.state({ status: 'busy' })
    await $.turn.complete(turn(CHIRP_TURN_MS - 1))
    await tick()
    expect(clips).toEqual(['sounds/ping.wav'])
  })

  test('a long turn chirps once the throttle has cleared', async ($, on) => {
    quiet(on)
    const clips = played(on)
    on('turn.complete', async () => ({ text: '' }) as never)
    await sonar($, 'sound on')
    await $.turn.complete(turn(CHIRP_TURN_MS))
    await tick()
    expect(clips).toEqual(['sounds/chirp.wav'])
  })

  test('a clip that cannot play breaks nothing', async ($, on) => {
    quiet(on)
    const clips = played(on, true)
    on('tool.call', async () => ({ result: { stdout: '', stderr: '' } }) as never)
    await sonar($, 'sound on')
    await $.tool.call(rm)
    await tick()
    expect(clips).toEqual(['sounds/klaxon.wav'])
  })
})
