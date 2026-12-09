// The model's response on its way to the transcript: counted for the stream meter, and, for the
// main thread with the skin on, held a moment so it can glitch in the band first. Once it has
// arrived, what the session's cost rose by is charged to it, for the spend breakdown.

import type { EngineInterface, On, TurnStepResult } from 'claude-code'
import { atom, read, update } from 'claude-code'

import { spent } from '../domain/spend'
import { toReserves } from '../domain/usage'
import { agentTag } from '../runtime/agents'
import type { Context } from '../runtime/context'
import { onArrival, paceStream } from '../runtime/live'
import { INITIAL } from '../runtime/state'

// State this file reads or writes.
const skin = atom({ plugin: 'sonar-dock', key: 'skin' } as const, INITIAL.skin)
const stats = atom({ plugin: 'sonar-dock', key: 'stats' } as const, INITIAL.stats)

export function installStream(on: On, ctx: Context): void {
  const { live } = ctx

  on('turn.step', async function* ($, e, next) {
    const isHeld = e.agentId === undefined && (await read($, skin))
    const clearBand = () => {
      if (live.clear()) $.ui.invalidate('ui.render')
    }
    const stream = next(e)
    try {
      yield* paceStream(stream, {
        isHeld,
        onArrive: onArrival(ctx, isHeld),
        onTool: clearBand,
      })
    } finally {
      if (isHeld) clearBand()
    }
    const result = await stream.result
    chargeStep($, ctx, e.agentId, result)
    return result
  })
}

// Charges the step what the session's cost rose by since the last step, by the tools it called, the
// model that answered and its loop. Queued, not awaited: the step's result is not held for it.
function chargeStep($: EngineInterface, ctx: Context, agentId: string | undefined, result: TurnStepResult): void {
  if (result.usage === null) return
  const agent = ctx.agents.numberOf(agentId)
  const loop = agent === undefined ? 'main' : agentTag(agent)
  const model = result.usage.model
  const tools = result.toolUses.map(t => t.name)
  ctx.spend.queue(async () => {
    const usd = ctx.spend.take(toReserves(await $.session.usage()).costUsd)
    if (usd === null || usd <= 0) return
    await update($, stats, s => ({ ...s, spend: spent(s.spend, usd, model, loop, tools) }))
  })
}
