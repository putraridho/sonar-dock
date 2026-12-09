import type { On, UiOpenResult } from 'claude-code'
import { describe, expect, mock, test } from 'claude-code/testing'
import type { Engine } from 'claude-code/testing'

import { GUARD_PREFIX, guardOf, guardReason, guardReport, guardToast, guardVerdict, parseGuard } from '../hooks/domain/guard'
import type { Verdict } from '../hooks/domain/guard'
import { DANGER_STEP, threatOf } from '../hooks/domain/threat'

const RED = { name: 'RECURSIVE DELETE', step: DANGER_STEP }
const CAUTION = { name: 'PACKAGE PUBLISH', step: DANGER_STEP - 1 }

describe('guard mode, the decision', () => {
  test('a red alert allow becomes an ask naming the signature', async () => {
    expect(guardVerdict({ decision: 'allow' }, RED, true, true)).toEqual({ decision: 'ask', reason: 'Sonar Dock guard: RECURSIVE DELETE' })
  })

  test('a deny stays a deny, whatever else is true', async () => {
    const deny: Verdict = { decision: 'deny', reason: 'no' }
    for (const danger of [RED, CAUTION, null]) for (const isGuarded of [true, false]) for (const canAsk of [true, false]) expect(guardVerdict(deny, danger, isGuarded, canAsk)).toBe(deny)
  })

  test('an ask stays an ask, and takes the signature into its reason', async () => {
    expect(guardVerdict({ decision: 'ask' }, RED, true, true)).toEqual({ decision: 'ask', reason: 'Sonar Dock guard: RECURSIVE DELETE' })
    expect(guardVerdict({ decision: 'ask', reason: 'Bash needs approval' }, RED, true, true)).toEqual({
      decision: 'ask',
      reason: 'Sonar Dock guard: RECURSIVE DELETE (Bash needs approval)',
    })
    // Already worded by the guard: not worded twice.
    const worded = { decision: 'ask', reason: guardReason('HARD RESET') } as const
    expect(guardVerdict(worded, RED, true, true)).toEqual(worded)
  })

  test('with the guard off, a caution or nothing matched, the verdict is the engine\'s', async () => {
    for (const verdict of [{ decision: 'allow' }, { decision: 'ask', reason: 'x' }] as const) {
      expect(guardVerdict(verdict, RED, false, true)).toBe(verdict)
      expect(guardVerdict(verdict, CAUTION, true, true)).toBe(verdict)
      expect(guardVerdict(verdict, null, true, true)).toBe(verdict)
      expect(guardVerdict(verdict, { name: 'LOCKFILE EDIT', step: 1 }, true, false)).toBe(verdict)
    }
  })

  test('where no one can be asked, a red alert call is denied with the reason, never let through', async () => {
    for (const verdict of [{ decision: 'allow' }, { decision: 'ask' }] as const) {
      const out = guardVerdict(verdict, RED, true, false)
      expect(out.decision).toBe('deny')
      expect(out.reason).toMatch(/^Sonar Dock guard: RECURSIVE DELETE\. Blocked: no one is available to approve it\.$/)
    }
    // Off, or below a red alert, nothing changes where no one can be asked.
    expect(guardVerdict({ decision: 'allow' }, RED, false, false).decision).toBe('allow')
    expect(guardVerdict({ decision: 'allow' }, CAUTION, true, false).decision).toBe('allow')
  })

  test('is never looser than the engine, across verdict × danger × guard × canAsk', async () => {
    const rank = { allow: 0, ask: 1, deny: 2 } as const
    for (const decision of ['allow', 'ask', 'deny'] as const)
      for (const danger of [RED, CAUTION, null])
        for (const isGuarded of [true, false])
          for (const canAsk of [true, false]) {
            const out = guardVerdict({ decision }, danger, isGuarded, canAsk)
            expect(rank[out.decision]).toBeGreaterThanOrEqual(rank[decision])
            const isHeld = isGuarded && danger === RED && decision !== 'deny'
            if (!isHeld) expect(out.decision).toBe(decision)
            else expect(out.decision).toBe(canAsk ? 'ask' : 'deny')
          }
  })

  test('reads red alert signatures from the matrix, and words its notices', async () => {
    expect(guardVerdict({ decision: 'allow' }, threatOf('Bash', { command: 'rm -rf build' }), true, true).decision).toBe('ask')
    expect(guardVerdict({ decision: 'allow' }, threatOf('Bash', { command: 'npm publish' }), true, true).decision).toBe('allow')
    expect(guardVerdict({ decision: 'allow' }, threatOf('Read', { file_path: '/a' }), true, true).decision).toBe('allow')
    expect(GUARD_PREFIX).toBe('Sonar Dock guard')
    expect(guardToast('FORCE PUSH')).toBe('⛨ GUARD ▸ FORCE PUSH held for your approval')
    expect(guardReport(true)).toMatch(/guard: on/)
    expect(guardReport(false)).toMatch(/guard: off/)
  })
})

describe('guard mode, the command', () => {
  test('reads on, off and nothing, in any case, and refuses the rest', async () => {
    expect(parseGuard('on')).toBe('on')
    expect(parseGuard(' OFF ')).toBe('off')
    expect(parseGuard('')).toBe('show')
    expect(parseGuard('  ')).toBe('show')
    for (const bad of ['yes', 'true', '1', 'on off', 'onn']) expect(parseGuard(bad)).toBe('invalid')
  })

  test('keeps only a true from the store', async () => {
    expect(guardOf(true)).toBe(true)
    for (const stored of [undefined, null, false, 0, 1, 'true', 'on']) expect(guardOf(stored)).toBe(false)
  })

  test('/sonar guard reports, turns on and off, and marks the status line', async ($, on) => {
    mock.store(on)
    const statuses: (string | undefined)[] = []
    on('ui.status', async (_$, e) => (statuses.push(e.text), { value: undefined }) as never)
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    const ask = async (args: string) => ((await $.command.run({ command: 'sonar', args } as never)) as { text: string }).text

    expect(await ask('guard')).toBe(guardReport(false))
    expect(await ask('guard maybe')).toMatch(/say \/sonar guard on or \/sonar guard off/)
    expect(await ask('guard on')).toBe(guardReport(true))
    expect(statuses.at(-1)).toMatch(/⛨ GUARD/)
    expect(await ask('guard')).toBe(guardReport(true))
    expect(await ask('guard off')).toBe(guardReport(false))
    expect(statuses.at(-1)).not.toMatch(/GUARD/)
  })
})

describe('guard mode, in the tool.check hook', () => {
  const RM = { tool: 'Bash', input: { command: 'rm -rf build' }, tool_use_id: 'toolu_rm', approver: 'person' } as const
  // The engine's verdict is stubbed first: a hook is registered before the test first calls $.
  const guarded = async ($: Engine, on: On, verdict: (e: { tool: string }) => unknown) => {
    mock.store(on)
    on('tool.check', async (_$, e) => verdict(e) as never)
    const toasts: string[] = []
    const statuses: (string | undefined)[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('ui.status', async (_$, e) => (statuses.push(e.text), { value: undefined }) as never)
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    on('session.state', async (_$, e) => ({ status: e.status }) as never)
    await $.command.run({ command: 'sonar', args: 'guard on' } as never)
    return { toasts, statuses }
  }

  test('an allowed red alert call becomes an ask, shows Needs you, and toasts the guard', async ($, on) => {
    const { toasts, statuses } = await guarded($, on, () => ({ decision: 'allow' }))
    // The engine adds the plugin whose hook made the ask.
    expect(await $.tool.check(RM as never)).toEqual({ decision: 'ask', reason: 'Sonar Dock guard: RECURSIVE DELETE', plugin: 'sonar-dock' })
    expect(toasts.filter(t => t.includes('GUARD'))).toEqual(['⛨ GUARD ▸ RECURSIVE DELETE held for your approval'])
    expect(statuses.at(-1)).toMatch(/NEEDS YOU ▸ BASH/)
    expect(statuses.at(-1)).toMatch(/⛨ GUARD/)
    // The wait is already on the core: the engine confirming the prompt does not toast again.
    await $.session.state({ status: 'waiting', waitingFor: 'permission prompt' })
    expect(toasts.filter(t => t.includes('NEEDS YOU'))).toEqual([])
  })

  test('a call that is not a red alert, and one the engine denies, are left as they are', async ($, on) => {
    const { toasts } = await guarded($, on, e => (e.tool === 'Bash' ? { decision: 'deny', reason: 'blocked by rule' } : { decision: 'allow' }))
    expect(await $.tool.check({ ...RM, tool: 'Read', input: { file_path: '/a.ts' } } as never)).toEqual({ decision: 'allow' })
    // A caution (a lockfile edit) is below the red alert line.
    expect(await $.tool.check({ tool: 'Edit', input: { file_path: '/repo/package-lock.json' }, tool_use_id: 't2', approver: 'person' } as never)).toEqual({ decision: 'allow' })
    expect(await $.tool.check(RM as never)).toEqual({ decision: 'deny', reason: 'blocked by rule' })
    expect(toasts).toEqual([])
  })

  test('an ask from the engine stays one, and says why the guard held it; the Needs you toast is the usual', async ($, on) => {
    const { toasts } = await guarded($, on, () => ({ decision: 'ask', reason: 'Bash needs approval' }))
    expect(await $.tool.check(RM as never)).toEqual({ decision: 'ask', reason: 'Sonar Dock guard: RECURSIVE DELETE (Bash needs approval)', plugin: 'sonar-dock' })
    expect(toasts).toEqual(['◆ NEEDS YOU ▸ BASH rm -rf build'])
  })

  test('with nobody to ask, a red alert call is denied with a clear reason, and no one is told they are needed', async ($, on) => {
    const { toasts } = await guarded($, on, () => ({ decision: 'allow' }))
    const { approver: _approver, ...headless } = RM
    expect(await $.tool.check(headless as never)).toEqual({
      decision: 'deny',
      reason: 'Sonar Dock guard: RECURSIVE DELETE. Blocked: no one is available to approve it.',
    })
    expect(toasts).toEqual([])
  })

  test('with the guard off, nothing is held', async ($, on) => {
    mock.store(on)
    const toasts: string[] = []
    on('ui.toast', async (_$, e) => (toasts.push(e.text), { value: undefined }) as never)
    on('tool.check', async () => ({ decision: 'allow' }) as never)
    expect(await $.tool.check(RM as never)).toEqual({ decision: 'allow' })
    expect(toasts).toEqual([])
  })

  test('a guard kept in the store is in force from the next usage reading, and follows a change made elsewhere', async ($, on) => {
    mock.store(on, { guard: true })
    on('tool.check', async () => ({ decision: 'allow' }) as never)
    on('session.measure', async (_$, e) => ({ changed: e.changed }))
    on('ui.toast', async () => ({ value: undefined }) as never)
    on('ui.status', async () => ({ value: undefined }) as never)
    on('command.run', async () => ({ text: 'engine' }))
    on('ui.open', async () => ({ value: { isPlaced: true } as UiOpenResult }))
    const measure = { context: {}, rateLimits: [], changed: [] } as never
    // The session start reads it too; here the first reading stands in for it.
    await $.session.measure(measure)
    expect(((await $.tool.check(RM as never)) as { decision: string }).decision).toBe('ask')
    await $.command.run({ command: 'sonar', args: 'guard off' } as never)
    await $.session.measure(measure)
    expect(await $.tool.check(RM as never)).toEqual({ decision: 'allow' })
  })
})
