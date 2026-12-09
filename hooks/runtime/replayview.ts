// The replay's radar: the contacts as they stood at the replay's cursor, drawn from the log, so that
// scrubbing the log scrubs the scope. Each call is placed by a seed of its own id (the same place
// every time), as old as it was when the cursor's line began, and held at that age.

import type { LogLine } from '../../types'
import { isCall } from '../domain/calls'
import { TOOLS, asToolKind } from '../domain/tools'
import { tagOf } from '../domain/calls'
import { TAU, seedOf } from '../lib/math'
import type { Blip } from '../raster/radar'

/** The calls the scope shows at most, newest of those up to the cursor. */
const SHOWN = 30

export type ReplayView = { blips: Blip[]; ages: number[]; level: number }

// The scope at line `cursor` of the log, with the threat level then.
export function replayView(lines: readonly LogLine[], cursor: number, level: number): ReplayView {
  const at = lines[Math.max(0, Math.min(lines.length - 1, cursor))]
  if (at === undefined) return { blips: [], ages: [], level }
  const calls = lines.slice(0, cursor + 1).filter(isCall).slice(-SHOWN)
  const blips = calls.map((l): Blip => {
    const kind = asToolKind(l.kind)
    return {
      angle: seedOf(l.id) * TAU,
      radius: 0.2 + 0.72 * seedOf(`${l.id}:r`),
      kind,
      isFailed: l.state === 'err',
      glyph: TOOLS[kind].glyph,
      born: 0,
      isLive: l.id === at.id && l.state === 'run',
      tag: tagOf(l.detail),
      ...(l.agent === undefined ? {} : { agent: l.agent }),
    }
  })
  return { blips, ages: calls.map(l => Math.max(0, at.at - l.at)), level }
}
