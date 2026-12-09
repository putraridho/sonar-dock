// The dashboard's sections, top to bottom: threat, usage gauges, the activity log, the totals.

import type { Inspect, LogLine, Mark, Reserves, Stats } from '../../../types'
import { isCall, isMarker, ruleWith } from '../../domain/calls'
import { churnText } from '../../domain/churn'
import { compactNote } from '../../domain/forecast'
import { warmth } from '../../domain/heat'
import { LEVEL_BARS, levelsOf, spike, stripWindow } from '../../domain/replay'
import type { Trail } from '../../domain/replay'
import { hogsLabel, savedLabel, tokensText } from '../../domain/saver'
import { spendRows } from '../../domain/spend'
import type { Spend } from '../../domain/spend'
import { testNote } from '../../domain/tests'
import type { TestPulse } from '../../domain/tests'
import { TOOLS, asToolKind } from '../../domain/tools'
import { ALERT_LEVEL, threatName } from '../../domain/threat'
import { roughly, untilReset, windowName } from '../../domain/usage'
import { ease } from '../../lib/math'
import { typed } from '../../motion/effects'
import { FLASH_MS } from '../../domain/stress'
import type { Motion } from '../../motion/motion'
import { agentTag } from '../../runtime/agents'
import type { RosterRow } from '../../runtime/agents'
import { clock, duration, noun, plural, sentenceCase } from '../../text/format'
import { gaugeColor, mixHex } from '../../theme/palette'
import type { Mode, Swatch } from '../../theme/palette'
import { LABEL_W } from './kit'
import type { PaneUi, ScreenText } from './kit'

type Section = { ui: PaneUi; C: Swatch; T: ScreenText }

export function ThreatLine({ ui, C, T, level, danger }: Section & { level: number; danger: string | null }) {
  const { Box } = ui
  return (
    <Box flexDirection="row">
      <Box width={LABEL_W} flexShrink={0}>
        <T color={C.mute}>Threat</T>
      </Box>
      <T color={C.threat[level] ?? C.accent} bold={level >= ALERT_LEVEL}>
        {sentenceCase(threatName(level))}
      </T>
      {/* A shape as well as a color: how far up the scale it is, for those who cannot tell the colors apart. */}
      <T color={C.threat[level] ?? C.accent}>{`  ${'▮'.repeat(Math.min(5, level))}${'▯'.repeat(Math.max(0, 5 - level))}`}</T>
      {danger !== null && <T color={C.red}>{`  ·  ${danger.toLowerCase()}`}</T>}
    </Box>
  )
}

/** A gauge; a forecast note says when the window fills at its pace, ahead of its reset. */
type Gauge = { name: string; pct: number; note: string; isForecast?: boolean }

export function gaugesOf(res: Reserves, nowMs: number, fullIn: (kind: string) => number | null = () => null, turnsToCompact: number | null = null): Gauge[] {
  const windows = res.limits.map(l => {
    const ms = l.percentUsed < 100 ? fullIn(l.kind) : null
    return ms === null
      ? { name: windowName(l.kind), pct: l.percentUsed, note: untilReset(l.resetsAt, nowMs) }
      : { name: windowName(l.kind), pct: l.percentUsed, note: `full ${roughly(ms)}`, isForecast: true }
  })
  if (res.contextPercent === null) return windows
  // While the context fills, its note says how many turns remain before compaction.
  const compact = compactNote(turnsToCompact)
  if (compact !== '') return [...windows, { name: 'Context', pct: res.contextPercent, note: compact, isForecast: true }]
  return [...windows, { name: 'Context', pct: res.contextPercent, note: res.costUsd !== null ? `$${res.costUsd.toFixed(2)}` : '' }]
}

export function Usage({ ui, C, T, gauges, width, mode, motion }: Section & { gauges: Gauge[]; width: number; mode: Mode; motion: Motion }) {
  const { Box } = ui
  if (gauges.length === 0) return <T color={C.mute}>Waiting for the first reading</T>
  const track = Math.max(8, Math.min(28, width - LABEL_W - 18))
  return (
    <Box flexDirection="column">
      {gauges.map(g => {
        const pct = motion.glide(g.name, g.pct)
        const fill = Math.round((track * Math.min(100, pct)) / 100)
        return (
          <Box flexDirection="row">
            <Box width={LABEL_W} flexShrink={0}>
              <T color={C.mute}>{g.name}</T>
            </Box>
            <T color={gaugeColor(g.pct, mode)}>{'━'.repeat(fill)}</T>
            <T color={C.track}>{'━'.repeat(track - fill)}</T>
            <Box width={6} flexShrink={0} justifyContent="flex-end">
              <T>{`${Math.round(pct)}%`}</T>
            </Box>
            <T color={g.isForecast ? C.amber : C.mute}>{g.note ? `   ${g.note}` : ''}</T>
          </Box>
        )
      })}
    </Box>
  )
}

const TIME_W = 7
const MARK_W = 3

// The newest log lines that fit in `rows`; each detail wraps in full, so lines are counted by wrapped rows.
export function linesThatFit(list: readonly LogLine[], rows: number, width: number): LogLine[] {
  const detailW = Math.max(1, width - TIME_W - MARK_W - LABEL_W)
  const shown: LogLine[] = []
  for (let i = list.length - 1, used = 0; i >= 0; i--) {
    const line = list[i]!
    const needs = Math.max(1, Math.ceil((line.detail.length + (line.agent === undefined ? 0 : 5)) / detailW))
    if (shown.length > 0 && used + needs > rows) break
    shown.unshift(line)
    used += needs
  }
  return shown
}

export function ActivityLog({ ui, C, T, lines, width, motion, focusId, hit }: Section & { lines: LogLine[]; width: number; motion: Motion; /** The replay's line, marked. */ focusId?: string; /** A failure lights up its line for a moment (flash), and the line jolts where shake is on. */ hit?: { flash: boolean; shake: boolean } }) {
  const { Box } = ui
  if (lines.length === 0) return <T color={C.mute}>Nothing yet</T>
  const marks = { run: { glyph: '◌', color: C.amber }, err: { glyph: '✗', color: C.red }, ok: { glyph: '✓', color: C.accent } }
  return (
    <Box flexDirection="column">
      {lines.map(line => {
        const p = motion.entrance(`log:${line.id}`, 500)
        const enter = ease(p)
        // A compaction, or a repeat the saver stopped, is a dim rule across the feed.
        if (isMarker(line)) {
          return (
            <Box flexDirection="row" width={width}>
              <Box width={TIME_W} flexShrink={0}>
                <T color={C.mute}>{clock(line.at).slice(0, 5)}</T>
              </Box>
              <T color={mixHex(C.screen, C.mute, enter)}>{ruleWith(line.detail, width - TIME_W)}</T>
            </Box>
          )
        }
        const kind = asToolKind(line.kind)
        // A prompt reads as the person speaking; a call, as its tool (and its subagent, if any).
        const isAsked = !isCall(line)
        const mark = isAsked ? { glyph: '›', color: C.accent } : marks[line.state]
        const label = isAsked ? { word: 'You', color: C.accent } : { word: sentenceCase(TOOLS[kind].noun), color: C.tool(kind) }
        const via = line.agent === undefined ? '' : `${agentTag(line.agent)} › `
        // A failure that just landed: its mark and its words flare white, then settle to red.
        const age = line.state === 'err' && line.end !== undefined ? Date.now() - line.end : Infinity
        const flare = hit?.flash === true && age < FLASH_MS ? 1 - age / FLASH_MS : 0
        const jolt = hit?.shake === true && flare > 0 ? ' '.repeat(Math.floor(Date.now() / 70) % 2) : ''
        return (
          <Box flexDirection="row" width={width}>
            <Box width={TIME_W} flexShrink={0}>
              <T color={line.id === focusId ? C.hi : C.mute} bold={line.id === focusId}>{line.id === focusId ? `▶${clock(line.at).slice(0, 5)}` : clock(line.at).slice(0, 5)}</T>
            </Box>
            <Box width={MARK_W} flexShrink={0}>
              <T color={flare > 0 ? mixHex(C.red, C.hi, flare) : mixHex(C.screen, mark.color, enter)} bold={flare > 0}>{mark.glyph}</T>
            </Box>
            <Box width={LABEL_W} flexShrink={0}>
              <T color={mixHex(C.screen, label.color, enter)}>{label.word}</T>
            </Box>
            <Box flexGrow={1} flexShrink={1}>
              <T color={flare > 0 ? mixHex(C.red, C.hi, flare) : isAsked || line.state === 'run' ? C.ink : C.mute}>
                {jolt}
                {via && <T color={C.tool('agent')}>{via}</T>}
                {typed(line.detail, p)}
              </T>
            </Box>
          </Box>
        )
      })}
    </Box>
  )
}

/** Rows a total's list takes at most, its "more" line included. */
export const INSPECT_ROWS = 8

// The totals; edits, files, errors and the slowest call are buttons that open their list under the row.
export function Totals({ ui, C, T, stats, open, onToggle }: Section & { stats: Stats; open: Inspect; onToggle: (k: Exclude<Inspect, null>) => void }) {
  const { Box, Button } = ui
  const totals = [
    { k: null, n: stats.ops, word: noun(stats.ops, 'action'), isAlarm: false },
    { k: 'edits', n: stats.edits, word: noun(stats.edits, 'edit'), isAlarm: false },
    { k: 'files', n: stats.files.length, word: noun(stats.files.length, 'file'), isAlarm: false },
    { k: 'errors', n: stats.errors, word: noun(stats.errors, 'error'), isAlarm: stats.errors > 0 },
    ...(stats.slow?.length ? [{ k: 'slow' as const, n: stats.slow.length, word: `slowest ${duration(stats.slow[0]!.ms ?? 0)}`, isAlarm: false }] : []),
    ...(stats.costly?.length ? [{ k: 'costly' as const, n: stats.costly.length, word: `priciest $${stats.costly[0]!.usd.toFixed(2)}`, isAlarm: false }] : []),
    ...(spendRows(stats.spend, 1).length > 0 ? [{ k: 'spend' as const, n: 1, word: 'spend', isAlarm: false }] : []),
    ...(stats.hogs?.length ? [{ k: 'hogs' as const, n: stats.hogs.length, word: hogsLabel(stats.hogs), isAlarm: false }] : []),
    ...(stats.saved && stats.saved.calls > 0 ? [{ k: 'saved' as const, n: stats.saved.calls, word: savedLabel(stats.saved), isAlarm: false }] : []),
  ] as const
  return (
    <Box flexDirection="row" flexWrap="wrap">
      {totals.map(t =>
        t.k === null || t.n === 0 ? (
          <Box marginRight={3}>
            <T color={C.ink} bold>
              {String(t.n)}
            </T>
            <T color={C.mute}>{` ${t.word}`}</T>
          </Box>
        ) : (
          <Box marginRight={2}>
            <Button key={`total:${t.k}`} plain onPress={() => onToggle(t.k)}>
              {`${t.k === 'slow' || t.k === 'costly' || t.k === 'spend' || t.k === 'hogs' || t.k === 'saved' ? '' : `${t.n} `}${t.word} ${open === t.k ? '▾' : '▸'}`}
            </Button>
            {t.isAlarm && <T color={C.red}>{' !'}</T>}
          </Box>
        ),
      )}
    </Box>
  )
}

// The list a total opens: newest first, cut to INSPECT_ROWS with a line saying how many more.
export function inspected(stats: Stats, open: Inspect): { rows: { time?: number; tool?: string; text: string; reason?: string; ms?: number; usd?: number; tokens?: number }[]; more: number } {
  const all =
    open === 'files'
      ? [...stats.files].reverse().map(text => ({ text }))
      : open === 'hogs'
        ? (stats.hogs ?? []).map((m: Mark) => ({ tokens: m.tokens ?? 0, text: `${m.tool}  ${m.detail}` }))
        : open === 'saved'
          ? [...(stats.saved?.recent ?? [])].reverse().map((m: Mark) => ({ time: m.at, tokens: m.tokens ?? 0, text: `${m.tool}  ${m.detail}` }))
      : open === 'slow'
        ? (stats.slow ?? []).map((m: Mark) => ({ ms: m.ms ?? 0, tool: m.tool, text: m.detail }))
        : open === 'costly'
          ? (stats.costly ?? []).map(t => ({ time: t.at, usd: t.usd, text: t.prompt === '' ? '(no prompt of yours)' : t.prompt, reason: plural(t.ops, 'op') }))
          : [...((open === 'edits' ? stats.edited : open === 'errors' ? stats.failed : undefined) ?? [])].reverse().map((m: Mark) => ({ time: m.at, tool: m.tool, text: m.detail, reason: m.reason }))
  const room = all.length > INSPECT_ROWS ? INSPECT_ROWS - 1 : INSPECT_ROWS
  return { rows: all.slice(0, room), more: all.length - Math.min(all.length, room) }
}

/** A heat row's bar, at its longest. */
const HEAT_BAR = 12
const HEAT_COUNTS_W = 12
/** The room for a file's lines added and removed, `+1234 −567`, when any file has them. */
const HEAT_CHURN_W = 12

// The edited files, hottest first: edits weigh twice what reads do; with the lines each one gained and lost.
export function heatRows(stats: Stats): { rows: { path: string; e: number; r: number; a: number; d: number }[]; more: number } {
  const heat = stats.heat ?? {}
  const all = stats.files.map(path => ({ path, e: heat[path]?.e ?? 0, r: heat[path]?.r ?? 0, a: heat[path]?.a ?? 0, d: heat[path]?.d ?? 0 })).sort((a, b) => warmth(b) - warmth(a))
  const room = all.length > INSPECT_ROWS ? INSPECT_ROWS - 1 : INSPECT_ROWS
  return { rows: all.slice(0, room), more: all.length - Math.min(all.length, room) }
}

// Each edited file with a bar of its edits, then its reads, as long as it is hot.
function Heat({ ui, C, T, stats, width }: Section & { stats: Stats; width: number }) {
  const { Box } = ui
  const { rows, more } = heatRows(stats)
  const top = Math.max(1, ...rows.map(r => r.e + r.r))
  const churnW = rows.some(r => r.a > 0 || r.d > 0) ? HEAT_CHURN_W : 0
  const pathW = Math.max(8, width - HEAT_BAR - HEAT_COUNTS_W - churnW - 2)
  return (
    <Box flexDirection="column" width={width}>
      {rows.map(r => {
        const long = Math.max(1, Math.round(((r.e + r.r) / top) * HEAT_BAR))
        const edits = r.e + r.r === 0 ? long : Math.round((r.e / (r.e + r.r)) * long)
        return (
          <Box flexDirection="row" width={width}>
            <Box width={pathW} flexShrink={0}>
              <T color={C.ink}>{tailOf(r.path, pathW - 1)}</T>
            </Box>
            <Box width={HEAT_BAR + 2} flexShrink={0}>
              <T color={C.tool('edit')}>{'█'.repeat(edits)}</T>
              <T color={C.tool('read')}>{'█'.repeat(long - edits)}</T>
            </Box>
            <Box width={HEAT_COUNTS_W} flexShrink={0}>
              <T color={C.mute}>{r.e + r.r === 0 ? 'edited' : `${r.e}e · ${r.r}r`}</T>
            </Box>
            {r.a > 0 && <T color={C.accent}>{churnText(r.a, 0)}</T>}
            {r.a > 0 && r.d > 0 && <T color={C.mute}>{' '}</T>}
            {r.d > 0 && <T color={C.red}>{churnText(0, r.d)}</T>}
          </Box>
        )
      })}
      {more > 0 && <T color={C.mute}>{`+ ${more} more`}</T>}
    </Box>
  )
}

/** Subagents the roster lists, its "more" line included. */
export const ROSTER_ROWS = 4

// The rows the roster takes: none without subagents, else its title, its agents, and a blank.
export function rosterHeight(roster: readonly RosterRow[]): number {
  return roster.length === 0 ? 0 : Math.min(ROSTER_ROWS, roster.length) + 2
}

// The subagents: who is at work, how many calls each has made, and the latest.
export function Roster({ ui, C, T, roster, width }: Section & { roster: RosterRow[]; width: number }) {
  const { Box } = ui
  if (roster.length === 0) return null
  const room = roster.length > ROSTER_ROWS ? ROSTER_ROWS - 1 : ROSTER_ROWS
  const callsW = 10
  return (
    <Box flexDirection="column" width={width}>
      <T color={C.mute} bold>Agents</T>
      {roster.slice(0, room).map(a => (
        <Box flexDirection="row" width={width}>
          <Box width={TIME_W} flexShrink={0}>
            <T color={C.tool('agent')} bold>{agentTag(a.agent)}</T>
          </Box>
          <Box width={MARK_W} flexShrink={0}>
            <T color={a.isWorking ? C.amber : C.mute}>{a.isWorking ? '●' : '○'}</T>
          </Box>
          <Box width={callsW} flexShrink={0}>
            <T color={C.mute}>{plural(a.calls, 'call')}</T>
          </Box>
          <Box width={LABEL_W} flexShrink={0}>
            <T color={C.tool(a.kind)}>{sentenceCase(TOOLS[a.kind].noun)}</T>
          </Box>
          <Box flexGrow={1} flexShrink={1}>
            <T color={a.isWorking ? C.ink : C.mute}>{tailOf(a.last, Math.max(4, width - TIME_W - MARK_W - callsW - LABEL_W))}</T>
          </Box>
        </Box>
      ))}
      {roster.length > room && <T color={C.mute}>{`+ ${roster.length - room} more`}</T>}
    </Box>
  )
}

/** A slow call's columns: its duration, then its tool tag. */
const SLOW_W = 8
const TAG_W = 7

export function Inspector({ ui, C, T, stats, open, width }: Section & { stats: Stats; open: Inspect; width: number }) {
  const { Box } = ui
  if (open === null) return null
  if (open === 'files' && stats.files.length > 0) return <Heat ui={ui} C={C} T={T} stats={stats} width={width} />
  if (open === 'spend') return <SpendList ui={ui} C={C} T={T} spend={stats.spend} width={width} />
  const { rows, more } = inspected(stats, open)
  if (rows.length === 0) return <T color={C.mute}>Calls from before this update were not recorded</T>
  return (
    <Box flexDirection="column" width={width}>
      {rows.map(r => (
        <Box flexDirection="row" width={width}>
          {r.time !== undefined && (
            <Box width={TIME_W} flexShrink={0}>
              <T color={C.mute}>{clock(r.time).slice(0, 5)}</T>
            </Box>
          )}
          {r.ms !== undefined && (
            <Box width={SLOW_W} flexShrink={0}>
              <T color={C.amber}>{duration(r.ms)}</T>
            </Box>
          )}
          {r.usd !== undefined && (
            <Box width={SLOW_W} flexShrink={0}>
              <T color={C.amber}>{`$${r.usd.toFixed(2)}`}</T>
            </Box>
          )}
          {r.tokens !== undefined && (
            <Box width={SLOW_W} flexShrink={0}>
              <T color={C.amber}>{`≈${tokensText(r.tokens)}`}</T>
            </Box>
          )}
          {r.ms !== undefined && (
            <Box width={TAG_W} flexShrink={0}>
              <T color={C.mute}>{r.tool}</T>
            </Box>
          )}
          <Box flexGrow={1} flexShrink={1}>
            <T color={open === 'errors' ? C.red : C.ink}>{tailOf(r.text, width - (r.time === undefined ? 0 : TIME_W) - (r.ms === undefined ? 0 : SLOW_W + TAG_W) - (r.usd === undefined ? 0 : SLOW_W) - (r.tokens === undefined ? 0 : SLOW_W))}</T>
            {r.reason !== undefined && <T color={C.mute}>{`  ${r.reason}`}</T>}
          </Box>
        </Box>
      ))}
      {more > 0 && <T color={C.mute}>{`+ ${more} more`}</T>}
    </Box>
  )
}

// A path that does not fit keeps its end: the file name matters more than the folders above it.
export function tailOf(text: string, width: number): string {
  return text.length <= width || width < 4 ? text : `…${text.slice(text.length - width + 1)}`
}

/** A spend row's columns: its group, its name, its bar, its cost. */
const SPEND_GROUP_W = 7
const SPEND_NAME_W = 13
const SPEND_BAR = 12
const SPEND_GROUPS = { kind: 'tool', model: 'model', loop: 'loop' } as const

// Where the money went: each kind of step, then the models and loops where there are two or more,
// each with a bar of its share of the group and what it cost (an estimate, see domain/spend).
export function SpendList({ ui, C, T, spend, width }: Section & { spend: Spend | undefined; width: number }) {
  const { Box } = ui
  const rows = spendRows(spend, INSPECT_ROWS)
  if (rows.length === 0) return <T color={C.mute}>No spend counted yet</T>
  const totals = { kind: 0, model: 0, loop: 0 }
  for (const r of Object.values(spend?.kinds ?? {})) totals.kind += r
  for (const r of Object.values(spend?.models ?? {})) totals.model += r
  for (const r of Object.values(spend?.loops ?? {})) totals.loop += r
  return (
    <Box flexDirection="column" width={width}>
      {rows.map((r, i) => {
        const share = totals[r.group] > 0 ? r.usd / totals[r.group] : 0
        const fill = Math.max(1, Math.round(share * SPEND_BAR))
        const isFirst = i === 0 || rows[i - 1]!.group !== r.group
        const color = r.group === 'model' ? C.accent : C.tool(r.kind)
        return (
          <Box flexDirection="row" width={width}>
            <Box width={SPEND_GROUP_W} flexShrink={0}>
              <T color={C.mute}>{isFirst ? SPEND_GROUPS[r.group] : ''}</T>
            </Box>
            <Box width={SPEND_NAME_W} flexShrink={0}>
              <T color={C.ink}>{tailOf(r.name, SPEND_NAME_W - 1)}</T>
            </Box>
            <Box width={SPEND_BAR + 1} flexShrink={0}>
              <T color={color}>{'█'.repeat(fill)}</T>
              <T color={C.track}>{'█'.repeat(SPEND_BAR - fill)}</T>
            </Box>
            <Box width={SLOW_W} flexShrink={0}>
              <T color={C.amber}>{`$${r.usd.toFixed(2)}`}</T>
            </Box>
            <T color={C.mute}>{`${Math.round(share * 100)}%`}</T>
          </Box>
        )
      })}
    </Box>
  )
}

// The test pulse: a dot per recent run, green for a pass and red for a failure, and the streak.
export function TestsLine({ ui, C, T, pulse }: Section & { pulse: TestPulse | undefined }) {
  const { Box } = ui
  if (!pulse || pulse.runs === 0) return null
  return (
    <Box flexDirection="row">
      <Box width={LABEL_W} flexShrink={0}>
        <T color={C.mute}>Tests</T>
      </Box>
      {pulse.recent.map(r => (
        <T color={r.ok ? C.accent : C.red}>{r.ok ? '●' : '✗'}</T>
      ))}
      <T color={pulse.recent.at(-1)?.ok === false ? C.red : C.mute}>{`  ${testNote(pulse)}`}</T>
    </Box>
  )
}

/** Rows the replay takes besides its log lines: its header, the strip, the caret, the threat. */
export const REPLAY_CHROME = 4

// The replay: the log as a strip, a bar per line as tall as the threat then, the cursor under it;
// the threat at the cursor; and the log up to the cursor's line. ◀◀ and ▶▶ jump between spikes
// (the threat rising, or a failure), ◀ and ▶ step a line, ✕ goes back to the live feed.
export function Replay({ ui, C, T, lines, trail, cursor, width, rows, motion, onMove, onClose }: Section & { lines: LogLine[]; trail: Trail | undefined; cursor: number; width: number; rows: number; motion: Motion; onMove: (to: number) => void; onClose: () => void }) {
  const { Box, Button } = ui
  if (lines.length === 0) {
    return (
      <Box flexDirection="row">
        <T color={C.mute}>Nothing to replay  </T>
        <Button key="replay:close" plain onPress={onClose}>✕</Button>
      </Box>
    )
  }
  const at = Math.max(0, Math.min(lines.length - 1, cursor))
  const line = lines[at]!
  const levels = levelsOf(lines, trail)
  const level = levels[at] ?? 0
  const { from, to } = stripWindow(lines.length, at, width)
  const step = (to: number) => () => onMove(Math.max(0, Math.min(lines.length - 1, to)))
  return (
    <Box flexDirection="column" width={width}>
      <Box flexDirection="row" width={width}>
        <Box flexGrow={1}>
          <T color={C.mute} bold>Replay</T>
          <T color={C.mute}>{`  ${clock(line.at)} · ${at + 1}/${lines.length}`}</T>
        </Box>
        <Button key="replay:back-spike" plain onPress={step(spike(lines, levels, at, -1))}>◀◀</Button>
        <T> </T>
        <Button key="replay:back" plain onPress={step(at - 1)}>◀</Button>
        <T> </T>
        <Button key="replay:next" plain onPress={step(at + 1)}>▶</Button>
        <T> </T>
        <Button key="replay:next-spike" plain onPress={step(spike(lines, levels, at, 1))}>▶▶</Button>
        <T>  </T>
        <Button key="replay:close" plain onPress={onClose}>✕</Button>
      </Box>
      <Box flexDirection="row" width={width}>
        {lines.slice(from, to).map((l, j) => {
          const i = from + j
          const color = i === at ? C.hi : l.state === 'err' ? C.red : isMarker(l) ? C.mute : isCall(l) ? C.tool(asToolKind(l.kind)) : C.accent
          return <T color={color}>{LEVEL_BARS[levels[i] ?? 0] ?? '▁'}</T>
        })}
      </Box>
      <T color={C.hi}>{`${' '.repeat(at - from)}▲`}</T>
      <ThreatLine ui={ui} C={C} T={T} level={level} danger={null} />
      <ActivityLog ui={ui} C={C} T={T} lines={linesThatFit(lines.slice(0, at + 1), Math.max(2, rows - REPLAY_CHROME), width)} width={width} motion={motion} focusId={line.id} />
    </Box>
  )
}
