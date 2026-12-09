// Everything the features share, made once per module load and handed to each.

import { WEEK_LABEL } from '../domain/budget'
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
import { Look } from './look'
import { ContextForecast } from './forecast'
import { Pace } from './pace'
import { Saver } from './saver'
import { Scene } from './scene'
import { SoundBoard } from './sound'
import { SpendMeter, WeekSpend } from './spend'
import { StallWatch } from './stall'
import { Stress } from './stress'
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
  /** The saver: its settings, the calls it has seen answered, and the holds waiting on the person. */
  readonly saver: Saver
  /** The intensity, the layout and the accessibility settings. */
  readonly look: Look
  /** How worked-up the HUD is: the threat and what is held set it, a failure flashes it. */
  readonly stress: Stress
  readonly forecast: ContextForecast
  readonly streaks: FailureStreaks
  /** Time each call spent waiting on the person to allow it, kept out of its duration. */
  readonly asks: PermissionAsks
  /** The calls in flight, watched for stalls. */
  readonly stalls: StallWatch
  /** The running cost, charged to each model step as it ends. */
  readonly spend: SpendMeter
  /** The weekly budget, and what the week spent before this session. */
  readonly weekBudget: BudgetWatch
  readonly week: WeekSpend
  /** When this module loaded: a reload loads it again, so the session's start is kept in its stats. */
  readonly startedAt: number
  /** The session's cost when the current turn began. */
  turn: { costAtStart: number | null }
}

export function createContext(): Context {
  const guard = new Guard()
  const saver = new Saver()
  return {
    motion: new Motion(),
    scene: new Scene(),
    live: new LiveFeed(),
    flow: new FlowMeter(METER_COLUMNS),
    hud: new Hud(guard, saver),
    surfaces: new Surfaces(),
    appearance: new Appearance(),
    limits: new LimitWarnings(),
    agents: new Agents(),
    pace: new Pace(),
    budget: new BudgetWatch(),
    sound: new SoundBoard(),
    guard,
    saver,
    look: new Look(),
    stress: new Stress(),
    forecast: new ContextForecast(),
    streaks: new FailureStreaks(),
    asks: new PermissionAsks(),
    stalls: new StallWatch(),
    spend: new SpendMeter(),
    weekBudget: new BudgetWatch(WEEK_LABEL),
    week: new WeekSpend(),
    startedAt: Date.now(),
    turn: { costAtStart: null },
  }
}
