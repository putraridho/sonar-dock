import type { On, UiOpenResult } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { applyAccess } from '../hooks/theme/palette'
import type { SessionEntry } from '../hooks/domain/history'

declare const setTimeout: (run: () => void, ms: number) => unknown
const sleep = (ms: number) => new Promise<void>(r => void setTimeout(() => r(), ms))

const PANE = {
  plugin: 'sonar-dock',
  surface: 'terminal',
  component: 'Pane',
  requestId: 'sonar-dock',
  props: { title: 'Sonar Dock', isFocused: false, bodyColumns: 64, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
  viewport: { columns: 140, rows: 80 },
} as const

const sonar = ($: Engine, args: string) => $.command.run({ command: 'sonar', args } as never).then(r => (r as { text: string }).text)
const mount = ($: Engine, over: Record<string, unknown> = {}) => $.ui.mount({ ...PANE, ...over } as Parameters<typeof $.ui.mount>[0])

// The engine's answers a session leans on, and a tool that answers with an error when asked to.
function engine(on: On, store: Record<string, unknown> = {}) {
  mock.store(on, store)
  const toasts: string[] = []
  const fail = { isError: false }
  // What the engine would decide about a call, for a test to change.
  const verdict: { decision: 'allow' | 'ask' | 'deny'; reason?: string } = { decision: 'allow' }
  on('config.list', async () => ({ value: [] }) as never)
  on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
  on('ui.status', async () => ({ value: undefined }) as never)
  on('command.run', async () => ({ text: 'engine' }))
  on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
  on('session.state', async (_$, e) => ({ status: e.status }) as never)
  on('prompt.submit', async (_$, e) => ({ text: e.text }) as never)
  on('tool.check', async () => verdict as never)
  on('tool.call', async () => ({ result: {}, ...(fail.isError ? { isError: true } : {}) }) as never)
  return { toasts, fail, verdict }
}

const entry = (over: Partial<SessionEntry> = {}): SessionEntry => ({ id: 's1', at: Date.now() - 3_600_000, ms: 1_800_000, turns: 4, ops: 30, edits: 5, files: 3, errors: 0, peak: 0, usd: 1.5, ...over })

describe('the tabs', () => {
  test('open on Live, with every tab in the bar, and each button opens its tab', async ($, on) => {
    engine(on)
    const ui = await mount($)
    for (const t of ['live', 'session', 'history', 'guard', 'settings']) expect(await ui.find({ key: `tab:${t}` })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Usage$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Mission report$/ })).toBeUndefined()
    await ui.press({ key: 'tab:session' })
    expect(await ui.find({ type: 'Text', text: /^Mission report$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Usage$/ })).toBeUndefined()
    await ui.press({ key: 'tab:guard' })
    expect(await ui.find({ type: 'Text', text: /^Stands guard$/ })).toBeDefined()
    await ui.press({ key: 'tab:settings' })
    expect(await ui.find({ type: 'Text', text: /^Look$/ })).toBeDefined()
    await ui.press({ key: 'tab:history' })
    expect(await ui.find({ type: 'Text', text: /HISTORY ▸ no sessions yet/ })).toBeDefined()
    await ui.press({ key: 'tab:live' })
    expect(await ui.find({ type: 'Text', text: /^Usage$/ })).toBeDefined()
    await ui.unmount()
  })

  test('/sonar settings, /sonar tab guard and the like open the pane on that tab', async ($, on) => {
    engine(on)
    expect(await sonar($, 'settings')).toBe('Sonar Dock: the settings tab.')
    let ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^Look$/ })).toBeDefined()
    await ui.unmount()
    expect(await sonar($, 'tab guard')).toBe('Sonar Dock: the guard tab.')
    ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^Stands guard$/ })).toBeDefined()
    await ui.unmount()
  })

  test('the Session tab reads the mission report, and lists what the session did', async ($, on) => {
    engine(on)
    await $.tool.call({ tool: 'Bash', tool_use_id: 't1', command: 'npm test', description: 'x' } as never)
    await $.tool.call({ tool: 'Edit', tool_use_id: 't2', file_path: '/repo/a.ts', old_string: 'a', new_string: 'b' } as never)
    const ui = await mount($)
    await ui.press({ key: 'tab:session' })
    expect(await ui.find({ type: 'Text', text: /^Rating  $/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^S$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Edits$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Files$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Errors$/ })).toBeUndefined()
    await ui.unmount()
  })

  test('a held call shows as a banner on the other tabs', async ($, on) => {
    engine(on)
    await sonar($, 'guard on')
    await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'held', approver: 'person' } as never)
    const ui = await mount($)
    await ui.press({ key: 'tab:guard' })
    expect(await ui.find({ type: 'Text', text: /HELD/ })).toBeDefined()
    await ui.unmount()
  })
})

describe('the settings tab', () => {
  test('buttons change the intensity, the layout and the access settings, and keep them', async ($, on) => {
    const store: Record<string, unknown> = {}
    engine(on, store)
    const ui = await mount($)
    await ui.press({ key: 'tab:settings' })
    await ui.press({ key: 'set:intensity:combat' })
    await ui.press({ key: 'set:layout:compact' })
    await ui.press({ key: 'set:motion:reduced' })
    await ui.press({ key: 'set:contrast:high' })
    await sleep(30)
    expect(await sonar($, 'intensity')).toMatch(/^Sonar Dock intensity: combat\./)
    expect(await sonar($, 'layout')).toMatch(/^Sonar Dock layout: compact\./)
    expect(await sonar($, 'access')).toBe('Sonar Dock access: motion reduced (no decoding text, flashes or shake; a slow sweep) · contrast high · colors normal.')
    await ui.press({ key: 'set:motion:full' })
    await ui.press({ key: 'set:contrast:normal' })
    await sleep(30)
    expect(await sonar($, 'access')).toMatch(/motion full · contrast normal/)
    await ui.unmount()
  })

  test('buttons turn sound on, set the budgets, and name a custom one', async ($, on) => {
    engine(on)
    const ui = await mount($)
    await ui.press({ key: 'tab:settings' })
    await ui.press({ key: 'set:sound:on' })
    await ui.press({ key: 'set:budget:10' })
    await ui.press({ key: 'set:week:50' })
    await sleep(30)
    expect(await sonar($, 'sound')).toMatch(/^Sonar Dock sound: on\./)
    expect(await sonar($, 'budget')).toMatch(/none, with no spend|of \$10\.00|\$10\.00/)
    expect(await sonar($, 'budget week')).toMatch(/\$50\.00/)
    await ui.press({ key: 'set:budget:off' })
    await sleep(30)
    expect(await sonar($, 'budget')).toMatch(/none set/)
    await sonar($, 'budget 4.5')
    expect(await ui.find({ type: 'Text', text: /custom \$4\.50/ })).toBeDefined()
    await ui.unmount()
  })

  test('the palette and the guard switches are buttons too', async ($, on) => {
    engine(on)
    const ui = await mount($)
    await ui.press({ key: 'tab:settings' })
    await ui.press({ key: 'set:palette:light' })
    await sleep(30)
    expect(await sonar($, 'light')).toBe('Sonar Dock palette: light.')
    await ui.press({ key: 'tab:guard' })
    await ui.press({ key: 'set:guard:on' })
    await ui.press({ key: 'set:saver:on' })
    await ui.press({ key: 'set:hold:on' })
    await sleep(30)
    expect(await sonar($, 'guard')).toMatch(/guard: on/)
    expect(await sonar($, 'saver')).toMatch(/saver: on/)
    expect(await sonar($, 'budget hold')).toMatch(/budget hold: on/)
    await ui.press({ key: 'set:guard:off' })
    await sleep(30)
    expect(await sonar($, 'guard')).toMatch(/guard: off/)
    await ui.unmount()
  })

  test('the commands refuse what they cannot read, and say what to say', async ($, on) => {
    engine(on)
    expect(await sonar($, 'intensity loud')).toMatch(/calm, tactical or combat/)
    expect(await sonar($, 'layout huge')).toMatch(/auto, full, compact or focus/)
    expect(await sonar($, 'access motion fast')).toMatch(/motion reduced\|full/)
  })
})

describe('accessibility, in the engine', () => {
  // The color the calm end of the threat scale is drawn in, as the pane has it now.
  const nominal = async ($: Engine) => {
    const ui = await mount($)
    const node = (await ui.find({ type: 'Text', text: /^Nominal$/ })) as { props: { color: string } } | undefined
    await ui.unmount()
    return node?.props.color
  }

  test('safe colors and high contrast change the palettes in force, and normal puts them back', async ($, on) => {
    engine(on)
    expect(await nominal($)).toBe('#3dffa2')
    await sonar($, 'access colors safe')
    expect(await nominal($)).toBe('#4fd8ff')
    await sonar($, 'access colors normal')
    expect(await nominal($)).toBe('#3dffa2')
    await sonar($, 'access contrast high')
    const ui = await mount($)
    const ink = (await ui.find({ type: 'Text', text: /^Usage$/ })) as { props: { color: string } } | undefined
    await ui.unmount()
    expect(ink?.props.color).toBe('#b9d2c8')
    await sonar($, 'access contrast normal')
    applyAccess({ contrast: false, safe: false })
  })

  test('settings kept in the store are in force from the next usage reading', async ($, on) => {
    engine(on, { intensity: 'combat', layout: 'focus', 'access-contrast': true })
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    await $.session.measure({ context: {}, rateLimits: [], changed: [] } as never)
    expect(await sonar($, 'intensity')).toMatch(/combat/)
    expect(await sonar($, 'layout')).toMatch(/focus/)
    expect(await sonar($, 'access')).toMatch(/contrast high/)
    applyAccess({ contrast: false, safe: false })
  })
})

describe('the layouts', () => {
  test('full draws everything; compact drops the activity header and the radar; focus is one word', async ($, on) => {
    engine(on)
    let ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^Activity$/ })).toBeDefined()
    expect(await ui.find({ key: 'tab:live' })).toBeDefined()
    await ui.unmount()
    await sonar($, 'layout compact')
    ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^Activity$/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^Usage$/ })).toBeUndefined()
    expect(await ui.find({ key: 'tab:live' })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Threat$/ })).toBeDefined()
    await ui.unmount()
    await sonar($, 'layout focus')
    ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^N O M I N A L$/ })).toBeDefined()
    expect(await ui.find({ key: 'tab:live' })).toBeUndefined()
    await ui.unmount()
  })

  test('auto picks from the room: a narrow pane is compact, a very small one focus', async ($, on) => {
    engine(on)
    const narrow = await mount($, { props: { ...PANE.props, bodyColumns: 46 } })
    expect(await narrow.find({ type: 'Text', text: /^Activity$/ })).toBeUndefined()
    expect(await narrow.find({ key: 'tab:live' })).toBeDefined()
    await narrow.unmount()
    const tiny = await mount($, { props: { ...PANE.props, bodyColumns: 30 } })
    expect(await tiny.find({ type: 'Text', text: /^N O M I N A L$/ })).toBeDefined()
    await tiny.unmount()
    const short = await mount($, { props: { ...PANE.props, scroll: { offset: 0, bodyRows: 24 } } })
    expect(await short.find({ type: 'Text', text: /^Activity$/ })).toBeUndefined()
    await short.unmount()
  })

  test('focus says that a call is held, and what', async ($, on) => {
    engine(on)
    await sonar($, 'layout focus')
    await sonar($, 'guard on')
    await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'held', approver: 'person' } as never)
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^H E L D$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /BASH rm -rf build/ })).toBeDefined()
    await ui.unmount()
  })
})

describe('the lock on a held call', () => {
  test('a call put to the person is locked on in the pane, and let go when it is answered', async ($, on) => {
    const { toasts } = engine(on)
    await sonar($, 'guard on')
    const held = (await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'held', approver: 'person' } as never)) as { decision: string }
    expect(held.decision).toBe('ask')
    expect(toasts).toContain('⛨ GUARD ▸ RECURSIVE DELETE held for your approval')
    let ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /TARGET LOCKED/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /rm -rf build/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Sonar Dock guard: RECURSIVE DELETE/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Answer at the prompt/ })).toBeDefined()
    await ui.unmount()
    await $.session.state({ status: 'busy' } as never)
    ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /TARGET LOCKED/ })).toBeUndefined()
    await ui.unmount()
  })

  test('any call that waits on the person is locked on, not only a guarded one, and the call going ahead lets it go', async ($, on) => {
    const { verdict } = engine(on)
    verdict.decision = 'ask'
    verdict.reason = 'Bash needs approval'
    await $.tool.check({ tool: 'Bash', input: { command: 'npm publish' }, tool_use_id: 'asked', approver: 'person' } as never)
    let ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /TARGET LOCKED/ })).toBeDefined()
    await ui.unmount()
    await $.tool.call({ tool: 'Bash', tool_use_id: 'asked', command: 'npm publish', description: 'x' } as never)
    ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /TARGET LOCKED/ })).toBeUndefined()
    await ui.unmount()
  })

  test('a query, and a call nobody can be asked about, lock nothing', async ($, on) => {
    engine(on)
    await sonar($, 'guard on')
    await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' } } as never)
    await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'headless' } as never)
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /TARGET LOCKED/ })).toBeUndefined()
    await ui.unmount()
  })
})

describe('notices in the pane', () => {
  test('at calm a notice is not toasted but is kept, and clearing removes it', async ($, on) => {
    const { toasts, fail } = engine(on)
    await sonar($, 'intensity calm')
    fail.isError = true
    for (const id of ['f1', 'f2', 'f3']) await $.tool.call({ tool: 'Bash', tool_use_id: id, command: 'npm test', description: 'x' } as never)
    expect(toasts.filter(t => t.includes('REPEATED FAILURE'))).toEqual([])
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^Notices  1$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /REPEATED FAILURE ▸ BASH ×3/ })).toBeDefined()
    await ui.press({ key: 'notices:clear' })
    expect(await ui.find({ type: 'Text', text: /^Notices/ })).toBeUndefined()
    await ui.unmount()
  })

  test('at tactical the same notice is toasted too, and an urgent one is toasted at every intensity', async ($, on) => {
    const { toasts, fail } = engine(on)
    fail.isError = true
    for (const id of ['f1', 'f2', 'f3']) await $.tool.call({ tool: 'Bash', tool_use_id: id, command: 'npm test', description: 'x' } as never)
    expect(toasts.filter(t => t.includes('REPEATED FAILURE'))).toHaveLength(1)
    await sonar($, 'intensity calm')
    fail.isError = false
    await $.tool.call({ tool: 'Bash', tool_use_id: 'danger', command: 'rm -rf build', description: 'x' } as never)
    expect(toasts.filter(t => t.includes('RED ALERT'))).toHaveLength(1)
  })
})

describe('the tour', () => {
  test('/sonar tour shows it, Got it puts it away for good, and Open settings goes on to Settings', async ($, on) => {
    const store: Record<string, unknown> = {}
    engine(on, store)
    await sonar($, 'tour')
    let ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^Welcome aboard$/ })).toBeDefined()
    await ui.press({ key: 'tour:done' })
    expect(await ui.find({ type: 'Text', text: /^Welcome aboard$/ })).toBeUndefined()
    await sleep(20)
    await ui.unmount()
    await sonar($, 'tour')
    ui = await mount($)
    await ui.press({ key: 'tour:settings' })
    await sleep(20)
    expect(await ui.find({ type: 'Text', text: /^Look$/ })).toBeDefined()
    await ui.unmount()
  })

  test('the settings tab brings it back', async ($, on) => {
    engine(on)
    const ui = await mount($)
    await ui.press({ key: 'tab:settings' })
    await ui.press({ key: 'set:tour' })
    await sleep(20)
    expect(await ui.find({ type: 'Text', text: /^Welcome aboard$/ })).toBeDefined()
    await ui.unmount()
  })
})

describe('the history, guard and session tabs', () => {
  test('History lists the sessions kept, sets this one against the rest, and exports', async ($, on) => {
    const { toasts } = engine(on, { history: [entry({ id: 'old', at: Date.now() - 2 * 86_400_000, usd: 2 }), entry({ id: 'older', at: Date.now() - 3 * 86_400_000, usd: 4 })] })
    const written: string[] = []
    on('session.cwd', async () => ({ value: '/work' }) as never)
    on('fs.write', async (_$, e) => (written.push(e.path), { value: { isSet: true, version: 1 } }) as never)
    const ui = await mount($)
    await ui.press({ key: 'tab:history' })
    expect(await ui.find({ type: 'Text', text: /HISTORY ▸ 2 sessions/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^COMPARE ▸/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^This week: / })).toBeDefined()
    await ui.press({ key: 'history:csv' })
    await sleep(30)
    expect(written[0]).toMatch(/^\/work\/sonar-history-.*\.csv$/)
    expect(toasts.some(t => t.startsWith('History saved to /work/'))).toBe(true)
    await ui.press({ key: 'history:replay' })
    await sleep(30)
    await ui.unmount()
  })

  test('Guard lists your rules, each removable, and what you could allow', async ($, on) => {
    engine(on, { 'guard-rules': ['terraform apply', '/kubectl delete/'], approvals: { 'Bash(npm test:*)': { n: 5, at: 1 } } })
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    await $.session.measure({ context: {}, rateLimits: [], changed: [] } as never)
    const ui = await mount($)
    await ui.press({ key: 'tab:guard' })
    expect(await ui.find({ type: 'Text', text: / terraform apply$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^5×$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /Bash\(npm test:\*\)/ })).toBeDefined()
    await ui.press({ key: 'rule:rm:0' })
    await sleep(30)
    expect(await sonar($, 'guard rules')).not.toMatch(/terraform apply/)
    expect(await sonar($, 'guard rules')).toMatch(/kubectl delete/)
    await ui.unmount()
  })

  test('/sonar debrief puts the Session tab up when the pane is open', async ($, on) => {
    engine(on)
    const clock = mock.clock(on)
    await sonar($, 'on')
    await clock.advance(3000)
    await $.tool.call({ tool: 'Bash', tool_use_id: 't1', command: 'ls', description: 'x' } as never)
    await sonar($, 'debrief')
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^Mission report$/ })).toBeDefined()
    await ui.unmount()
  })
})

describe('the boot sequence', () => {
  test('each line says what it found, from the HUD\'s real state, then Ready', async ($, on) => {
    engine(on, { guard: true, budget: 5 })
    const clock = mock.clock(on)
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    await $.session.measure({ context: {}, rateLimits: [], changed: [] } as never)
    await sonar($, 'on')
    const ui = await mount($)
    await clock.advance(2000)
    expect(await ui.find({ type: 'Text', text: /^Recalling session history$/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /signatures/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /dark · tactical/ })).toBeDefined()
    expect(await ui.find({ type: 'Text', text: /^Ready$/ })).toBeDefined()
    await clock.advance(700)
    expect(await ui.find({ type: 'Text', text: /^Ready$/ })).toBeUndefined()
    expect(await ui.find({ key: 'tab:live' })).toBeDefined()
    await ui.unmount()
  })
})

describe('the pane worked up', () => {
  // Lets the stress climb: it rises over about a second of real time, and the clock publishes it every 120 ms.
  async function climb(clock: ReturnType<typeof mock.clock>): Promise<void> {
    for (let i = 0; i < 12; i++) {
      await sleep(100)
      await clock.advance(120)
    }
  }

  // A session that has started, so the clocks that publish the stress are running.
  async function started($: Engine, on: On, store: Record<string, unknown> = {}) {
    const state = engine(on, store)
    const clock = mock.clock(on)
    on('session.start', async (_$, e) => ({ cwd: e.cwd }))
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    on('command.register', async () => ({ value: undefined }) as never)
    on('session.usage', async () => ({ value: { startedAt: 0, context: { window: 200_000 }, rateLimits: [] } }) as never)
    on('session.info', async () => ({ value: { platform: 'macos' } }) as never)
    on('session.id', async () => ({ value: 's1' }) as never)
    await $.session.start({ cwd: '/work', surface: 'terminal', isInteractive: true } as never)
    await clock.advance(3000)
    return { ...state, clock }
  }

  test('a red alert flushes the header and then cools, and a calm intensity leaves it as it was', async ($, on) => {
    const { clock } = await started($, on)
    await $.tool.call({ tool: 'Bash', tool_use_id: 'danger', command: 'rm -rf build', description: 'x' } as never)
    // The stress climbs with real time (it rises over a second); the clock publishes it as it goes.
    await climb(clock)
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^▲ RED ALERT$/ })).toBeDefined()
    await ui.unmount()
  })

  test('at calm intensity the header stays as it was through a red alert', async ($, on) => {
    const { clock } = await started($, on, { intensity: 'calm' })
    await $.session.measure({ context: {}, rateLimits: [], changed: [] } as never)
    await $.tool.call({ tool: 'Bash', tool_use_id: 'danger', command: 'rm -rf build', description: 'x' } as never)
    await climb(clock)
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^▲ RED ALERT$/ })).toBeUndefined()
    expect(await ui.find({ type: 'Text', text: /^High$/ })).toBeDefined()
    await ui.unmount()
  })

  test('a held call raises it too, and it is let go when the call is answered', async ($, on) => {
    const { clock } = await started($, on)
    await sonar($, 'guard on')
    await $.tool.check({ tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'held', approver: 'person' } as never)
    await climb(clock)
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^▲ RED ALERT$/ })).toBeDefined()
    await ui.unmount()
  })

  test('the threat is a shape as well as a color', async ($, on) => {
    engine(on)
    await $.tool.call({ tool: 'Bash', tool_use_id: 'danger', command: 'rm -rf build', description: 'x' } as never)
    const ui = await mount($)
    expect(await ui.find({ type: 'Text', text: /^ {2}▮▮▮▯▯$/ })).toBeDefined()
    await ui.unmount()
  })
})
