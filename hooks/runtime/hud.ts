// The HUD's own state: the threat level, the radar's contacts, and the status line's words.

import { SHOWN_LEVEL, clampThreat, threatName } from '../domain/threat'
import { TOOLS } from '../domain/tools'
import type { ToolKind } from '../domain/tools'
import { TAU } from '../lib/math'
import type { Blip } from '../raster/radar'
import { agentTag } from './agents'

export const PANE = 'sonar-dock'

export const BOOT_LINES = [
  'ESTABLISHING UPLINK',
  'CALIBRATING SENSOR ARRAY',
  'LOADING THREAT MATRIX',
  'SYNCING WITH CLAUDE CORE',
  'ARMING TELEMETRY',
  'RECALLING SESSION HISTORY',
] as const

const MAX_BLIPS = 40

export class Hud {
  readonly blips: Blip[] = []
  /** The contact a call held for the person is shown as, and when the lock began. */
  lock: { id: string; blip: Blip; at: number } | null = null
  /** While the replay is open, what the radar shows in place of the live scope. */
  replay: { blips: Blip[]; ages: number[]; level: number } | null = null
  private threat = 0

  constructor(
    private readonly guard: { readonly isOn: boolean } = { isOn: false },
    private readonly saver: { readonly isOn: boolean; readonly isBudgetHold: boolean } = { isOn: false, isBudgetHold: false },
  ) {}

  get level(): number {
    return this.threat
  }

  // Sets the threat level, kept within the matrix; returns the level set.
  setLevel(level: number): number {
    this.threat = clampThreat(level)
    return this.threat
  }

  // A contact for a tool call: the main loop's anywhere on the scope, each subagent's clustered
  // at a bearing of its own and tagged with its number.
  addBlip(kind: ToolKind, tag: string, born: number, agent?: number): Blip {
    const blip: Blip = {
      ...(agent === undefined ? scattered() : clustered(agent)),
      kind,
      isFailed: false,
      glyph: TOOLS[kind].glyph,
      born,
      isLive: true,
      tag: agent === undefined ? tag : `${agentTag(agent)} ${tag}`,
      agent,
    }
    this.blips.push(blip)
    if (this.blips.length > MAX_BLIPS) this.blips.shift()
    return blip
  }

  // A call is held for the person: its contact is locked on until the hold is over.
  lockOn(id: string, kind: ToolKind, tag: string, born: number, agent?: number): void {
    this.release()
    this.lock = { id, blip: this.addBlip(kind, tag, born, agent), at: born }
  }

  // The hold on call `id` is over (any hold, with no id).
  release(id?: string): void {
    if (this.lock === null || (id !== undefined && this.lock.id !== id)) return
    this.lock.blip.isLive = false
    this.lock = null
  }

  statusText(text = 'STANDBY'): string {
    const named = this.threat >= SHOWN_LEVEL ? ` · THREAT ${threatName(this.threat)}` : ''
    return `◉ SONAR DOCK ▸ ${text}${named}${this.guard.isOn ? ' · ⛨ GUARD' : ''}${this.saver.isOn ? ' · ♻ SAVER' : ''}${this.saver.isBudgetHold ? ' · ⏸ HOLD' : ''}`
  }
}

const GOLDEN = 0.618034

function scattered(): Pick<Blip, 'angle' | 'radius'> {
  return { angle: Math.random() * TAU, radius: 0.2 + Math.random() * 0.72 }
}

// Subagent n's bearing, spread by the golden ratio so neighbours sit far apart.
function clustered(agent: number): Pick<Blip, 'angle' | 'radius'> {
  return { angle: ((agent * GOLDEN) % 1) * TAU + (Math.random() - 0.5) * 0.5, radius: 0.55 + Math.random() * 0.35 }
}
