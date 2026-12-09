// Everything the features share, made once per module load and handed to each.

import { Motion } from '../motion/motion'
import { Agents } from './agents'
import { Appearance } from './appearance'
import { PermissionAsks } from './asks'
import { BudgetWatch } from './budget'
import { FlowMeter } from './flow'
import { Guard } from './guard'
import { Hud } from './hud'
import { LimitWarnings } from './limits'
import { LiveFeed } from './live'
import { ContextForecast } from './forecast'
import { Pace } from './pace'
import { Scene } from './scene'
import { SoundBoard } from './sound'
import { FailureStreaks } from './streaks'
import { Surfaces } from './surfaces'

/** Columns of the spinner's stream meter, one sample each. */
export const METER_COLUMNS = 8

export type Context = {
  readonly motion: Motion
  readonly scene: Scene
  readonly live: LiveFeed
  readonly flow: FlowMeter
  readonly hud: Hud
  readonly surfaces: Surfaces
  readonly appearance: Appearance
  readonly limits: LimitWarnings
  readonly agents: Agents
  readonly pace: Pace
  readonly budget: BudgetWatch
  /** The sound setting and its throttle. */
  readonly sound: SoundBoard
  /** Guard mode, as last read from the store. */
  readonly guard: Guard
  readonly forecast: ContextForecast
  readonly streaks: FailureStreaks
  /** Time each call spent waiting on the person to allow it, kept out of its duration. */
  readonly asks: PermissionAsks
  /** When this module loaded: a reload loads it again, so the session's start is kept in its stats. */
  readonly startedAt: number
  /** The session's cost when the current turn began. */
  turn: { costAtStart: number | null }
}

export function createContext(): Context {
  const guard = new Guard()
  return {
    motion: new Motion(),
    scene: new Scene(),
    live: new LiveFeed(),
    flow: new FlowMeter(METER_COLUMNS),
    hud: new Hud(guard),
    surfaces: new Surfaces(),
    appearance: new Appearance(),
    limits: new LimitWarnings(),
    agents: new Agents(),
    pace: new Pace(),
    budget: new BudgetWatch(),
    sound: new SoundBoard(),
    guard,
    forecast: new ContextForecast(),
    streaks: new FailureStreaks(),
    asks: new PermissionAsks(),
    startedAt: Date.now(),
    turn: { costAtStart: null },
  }
}
