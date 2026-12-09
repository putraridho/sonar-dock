import { describe, expect, test } from 'claude-code/testing'

import { ASK_KEY, AWAY_MS, DONE_KEY, LONG_TURN_MS, askNote, askToast, awayOptions, turnSignal, waitNote } from '../hooks/domain/attention'
import { drawCore } from '../hooks/raster/core'
import { drawRadar } from '../hooks/raster/radar'
import { Scene } from '../hooks/runtime/scene'

describe('what needs the person', () => {
  test('a permission wait names the tool and what it was asked to do', async () => {
    expect(askNote('Bash', { command: 'npm publish', description: 'Publish' })).toBe('BASH Publish')
    expect(askNote('Edit', { file_path: '/repo/src/auth.ts' })).toBe('EDIT auth.ts')
    expect(askNote('Bash', { command: 'a'.repeat(60) }).length).toBeLessThanOrEqual(24)
    expect(askToast('BASH npm test')).toBe('◆ NEEDS YOU ▸ BASH npm test')
    expect(waitNote('input needed')).toBe('question for you')
    expect(waitNote('permission prompt')).toBe('permission')
    expect(waitNote(undefined)).toBe('permission')
  })

  test('a finished turn signals; only a long one notifies; a stopped one or a subagent\'s says nothing', async () => {
    expect(turnSignal({ durationMs: 5000, isAborted: false })).toEqual({ note: 'turn done' })
    expect(turnSignal({ durationMs: LONG_TURN_MS - 1, isAborted: false })).toEqual({ note: 'turn done' })
    expect(turnSignal({ durationMs: LONG_TURN_MS, isAborted: false })).toEqual({ note: 'turn done', notify: 'Claude finished after 1m 0s' })
    expect(turnSignal({ durationMs: 200_000, isAborted: false })?.notify).toBe('Claude finished after 3m 20s')
    expect(turnSignal({ durationMs: 200_000, isAborted: true })).toBe(null)
    expect(turnSignal({ durationMs: 200_000, isAborted: false, agentId: 'a1' })).toBe(null)
  })

  test('notifications are held, and thrown away if the person is back first', async () => {
    expect(awayOptions(ASK_KEY)).toEqual({ title: 'Sonar Dock', key: 'needs-you:ask', delayMs: AWAY_MS, untilBack: true })
    expect(ASK_KEY).not.toBe(DONE_KEY)
  })
})

describe('the scene waits on the person', () => {
  test('the core says Needs you, with the note, until something takes the scene', async () => {
    const scene = new Scene()
    scene.think()
    scene.waitFor('ask', 'BASH npm test')
    expect(scene.activity).toBe('waiting')
    expect(scene.wait).toBe('ask')
    expect(scene.caption()).toEqual(['Needs you', 'BASH npm test'])
    scene.follow('responding', false)
    expect(scene.activity).toBe('waiting')
    scene.toolStarted('bash', 'npm')
    expect(scene.wait).toBe(null)
    expect(scene.caption()[0]).toBe('Running shell')
  })

  test('resuming goes back where told; a signal runs out on its own', async () => {
    const scene = new Scene()
    scene.waitFor('ask', 'BASH x')
    expect(scene.resume('thinking')).toBe(true)
    expect(scene.activity).toBe('thinking')
    expect(scene.resume('idle')).toBe(false)
    expect(scene.activity).toBe('thinking')
    scene.waitFor('done', 'turn done', 0)
    scene.now()
    expect(scene.activity).toBe('idle')
    scene.waitFor('done', 'turn done', 60_000)
    scene.now()
    expect(scene.caption()).toEqual(['Needs you', 'turn done'])
  })

  test('notifications raised are handed over once, to be taken back', async () => {
    const scene = new Scene()
    scene.sent('a')
    scene.sent('a')
    scene.sent('b')
    expect(scene.takeNotices()).toEqual(['a', 'b'])
    expect(scene.takeNotices()).toEqual([])
  })

  test('the core and the radar draw the waiting state', async () => {
    expect(drawCore(80, 5000, 'waiting', '', 'dark', 'Needs you', 'BASH npm test').length).toBe(80 * 3 * 3)
    const calm = drawRadar(48, 20, 5000, [], 0, 'dark')
    const calling = drawRadar(48, 20, 5000, [], 0, 'dark', true)
    expect(calling.length).toBe(calm.length)
    expect(Array.from(calling)).not.toEqual(Array.from(calm))
  })
})

describe('a permission prompt', () => {
  const asking = { tool: 'Bash', input: { command: 'npm publish' }, tool_use_id: 'toolu_ask', approver: 'person' } as const

  test('flags the HUD, notifies someone away, and takes it back once the person acts', async ($, on) => {
    const toasts: string[] = []
    const statuses: (string | undefined)[] = []
    const notices: { text: string; key?: string; delayMs?: number; untilBack?: boolean }[] = []
    const taken: string[] = []
    on('tool.check', async () => ({ decision: 'ask' }) as never)
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('ui.status', async (_$, e) => (statuses.push(e.text), { value: undefined }) as never)
    on('ui.notify', async (_$, e) => (notices.push(e), { value: { isSent: true, channel: 'client' } }) as never)
    on('ui.cancelNotify', async (_$, e) => (taken.push(e.key), { value: { isSent: true } }) as never)
    on('session.state', async (_$, e) => ({ status: e.status }) as never)

    await $.tool.check(asking as never)
    expect(toasts).toEqual(['◆ NEEDS YOU ▸ BASH npm publish'])
    expect(statuses.at(-1)).toMatch(/NEEDS YOU ▸ BASH npm publish/)
    expect(notices).toEqual([])

    // The engine confirms the prompt is up: now the person is told, if away.
    await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
    expect(notices).toEqual([{ text: 'Claude needs your answer: BASH npm publish', title: 'Sonar Dock', key: 'needs-you:ask', delayMs: AWAY_MS, untilBack: true }])
    expect(toasts.length).toBe(1)

    // The call goes ahead: the wait is over and the stale notification is taken back.
    await $.session.state({ status: 'busy' })
    expect(taken).toEqual(['needs-you:ask'])
    expect(statuses.at(-1)).toMatch(/ENGAGED/)
  })

  test('a call that is allowed or denied, and a query, raise nothing', async ($, on) => {
    const toasts: string[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('tool.check', { tool: 'Read' }, async () => ({ decision: 'allow' }) as never)
    on('tool.check', { tool: 'Bash' }, async () => ({ decision: 'deny', reason: 'no' }) as never)
    on('tool.check', { tool: 'Edit' }, async () => ({ decision: 'ask' }) as never)
    await $.tool.check({ ...asking, tool: 'Read', input: { file_path: '/a' } } as never)
    await $.tool.check(asking as never)
    await $.tool.check({ tool: 'Edit', input: { file_path: '/a.ts' } } as never)
    expect(toasts).toEqual([])
  })

  test('another kind of wait, a question for the person, is flagged by session.state alone', async ($, on) => {
    const toasts: string[] = []
    const notices: string[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('ui.notify', async (_$, e) => (notices.push(e.text), { value: { isSent: true, channel: 'client' } }) as never)
    on('ui.status', async () => ({ value: undefined }) as never)
    on('session.state', async (_$, e) => ({ status: e.status }) as never)
    await $.session.state({ status: 'waiting', waitingFor: 'input needed' })
    expect(toasts).toEqual(['◆ NEEDS YOU ▸ question for you'])
    expect(notices).toEqual(['Claude needs your answer: question for you'])
    await $.session.state({ status: 'idle' })
  })
})

describe('a finished turn', () => {
  const turn = (durationMs: number, extra = {}) => ({ answer: 'done', durationMs, isAborted: false, turnId: `turn_${durationMs}`, reason: 'answer', ...extra }) as never

  test('a long one signals and notifies; a short one only signals; the person acting takes it back', async ($, on) => {
    const notices: { text: string; key?: string; untilBack?: boolean }[] = []
    const statuses: (string | undefined)[] = []
    const taken: string[] = []
    on('ui.status', async (_$, e) => (statuses.push(e.text), { value: undefined }) as never)
    on('ui.notify', async (_$, e) => (notices.push(e), { value: { isSent: true, channel: 'client' } }) as never)
    on('ui.cancelNotify', async (_$, e) => (taken.push(e.key), { value: { isSent: true } }) as never)
    on('turn.complete', async () => ({ text: '' }) as never)
    on('session.state', async (_$, e) => ({ status: e.status }) as never)

    await $.turn.complete(turn(8000))
    expect(statuses.at(-1)).toMatch(/TURN DONE/)
    expect(notices).toEqual([])

    await $.turn.complete(turn(95_000))
    expect(notices).toEqual([expect.objectContaining({ text: 'Claude finished after 1m 35s', key: 'needs-you:done', untilBack: true })])

    await $.session.state({ status: 'busy' })
    expect(taken).toEqual(['needs-you:done'])
  })

  test('a stopped turn or a subagent\'s signals nothing', async ($, on) => {
    const notices: string[] = []
    const statuses: (string | undefined)[] = []
    on('ui.status', async (_$, e) => (statuses.push(e.text), { value: undefined }) as never)
    on('ui.notify', async (_$, e) => (notices.push(e.text), { value: { isSent: true, channel: 'client' } }) as never)
    on('turn.complete', async () => ({ text: '' }) as never)
    on('session.state', async (_$, e) => ({ status: e.status }) as never)
    await $.turn.complete(turn(120_000, { isAborted: true, reason: 'aborted' }))
    await $.turn.complete(turn(130_000, { agentId: 'agent-1' }))
    expect(notices).toEqual([])
    expect(statuses.some(s => /TURN DONE/.test(s ?? ''))).toBe(false)
  })
})
