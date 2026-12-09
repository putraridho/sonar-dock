// The pane's chrome: the tab bar, the header, the card for a call held for the person, the welcome
// tour, and the notices.

import type { LockRecord, NoticeRecord, Tab } from '../../../types'
import { clip } from '../../domain/costly'
import { clock } from '../../text/format'
import { NOTICE_SHOWN } from '../../domain/notice'
import { TABS } from '../actions'
import type { Swatch } from '../../theme/palette'
import { mixHex } from '../../theme/palette'
import type { PaneUi, ScreenText } from './kit'
import { tailOf } from './sections'

type Section = { ui: PaneUi; C: Swatch; T: ScreenText }

export const TAB_NAMES: Readonly<Record<Tab, string>> = { live: 'Live', session: 'Session', history: 'History', guard: 'Guard', settings: 'Settings' }

// The tabs, the open one marked: each a button.
export function TabBar({ ui, C, T, tab, onTab, width }: Section & { tab: Tab; onTab: (t: Tab) => void; width: number }) {
  const { Box, Button } = ui
  return (
    <Box flexDirection="row" width={width}>
      {TABS.map(t => (
        <Box marginRight={1}>
          <Button key={`tab:${t}`} plain onPress={() => onTab(t)}>
            {t === tab ? `▐ ${TAB_NAMES[t]} ▌` : `  ${TAB_NAMES[t]}  `}
          </Button>
        </Box>
      ))}
    </Box>
  )
}

/** The header's state word, and the color it is drawn in. */
export type HeaderState = { word: string; color: string }

export function Header({ ui, C, T, width, state, right }: Section & { width: number; state: HeaderState; right: string }) {
  const { Box } = ui
  return (
    <Box flexDirection="row" width={width}>
      <Box flexGrow={1}>
        <T bold>Sonar Dock</T>
      </Box>
      <T color={state.color} bold={state.color === C.red}>{state.word}</T>
      <T color={C.mute}>{`  ${right}`}</T>
    </Box>
  )
}

// A call held for the person, locked on: what it is, why it is held, and what to do about it. The
// engine alone draws the permission prompt, so the card says where to answer; it cannot answer for you.
export function LockCard({ ui, C, T, lock, width, pulse }: Section & { lock: LockRecord; width: number; pulse: number }) {
  const { Box } = ui
  const edge = mixHex(C.red, C.hi, 0.35 * pulse)
  const inner = Math.max(10, width - 4)
  return (
    <Box flexDirection="column" width={width}>
      <T color={edge} bold>{`┌─ ⌖ TARGET LOCKED ${'─'.repeat(Math.max(0, width - 21))}┐`}</T>
      <Box flexDirection="row" width={width}>
        <T color={edge}>│ </T>
        <T color={C.amber} bold>{`${lock.tool}  `}</T>
        <T color={C.ink}>{tailOf(lock.detail, inner - lock.tool.length - 2)}</T>
      </Box>
      <Box flexDirection="row" width={width}>
        <T color={edge}>│ </T>
        <T color={C.red}>{clip(lock.reason, inner)}</T>
      </Box>
      <Box flexDirection="row" width={width}>
        <T color={edge}>│ </T>
        <T color={C.mute}>Answer at the prompt: allow to engage, deny to stand down.</T>
      </Box>
      <T color={edge}>{`└${'─'.repeat(Math.max(0, width - 2))}┘`}</T>
    </Box>
  )
}

// One line on the other tabs: a call is held, and where.
export function LockBanner({ ui, C, T, lock, width }: Section & { lock: LockRecord; width: number }) {
  const { Box } = ui
  return (
    <Box flexDirection="row" width={width}>
      <T color={C.red} bold>{'⌖ HELD  '}</T>
      <T color={C.ink}>{tailOf(`${lock.tool} ${lock.detail}`, Math.max(8, width - 10))}</T>
    </Box>
  )
}

/** Rows the lock card and the tour take, for the room the log is left. */
export const LOCK_ROWS = 6
export const TOUR_ROWS = 8

// The welcome tour: what the HUD is, where things are, and where to set it up.
export function Welcome({ ui, C, T, width, onDone, onSettings }: Section & { width: number; onDone: () => void; onSettings: () => void }) {
  const { Box, Button } = ui
  return (
    <Box flexDirection="column" width={width}>
      <T color={C.accent} bold>Welcome aboard</T>
      <T color={C.ink}>1 ▸ The radar plots each call Claude makes; the threat rises with the risky ones.</T>
      <T color={C.ink}>2 ▸ Tabs: Live · Session · History · Guard · Settings.</T>
      <T color={C.ink}>3 ▸ Pick the look, the intensity and what to guard in Settings.</T>
      <Box flexDirection="row" width={width}>
        <Button key="tour:done" plain onPress={onDone}>[ Got it ]</Button>
        <T> </T>
        <Button key="tour:settings" plain onPress={onSettings}>[ Open settings ]</Button>
      </Box>
      <T> </T>
    </Box>
  )
}

/** The color a notice is drawn in, by its tier. */
function tierColor(C: Swatch, tier: NoticeRecord['tier']): string {
  return tier === 'urgent' ? C.red : tier === 'notice' ? C.amber : C.mute
}

// The latest notices, newest last, with how many there are and a way to clear them.
export function Notices({ ui, C, T, notices, width, onClear }: Section & { notices: readonly NoticeRecord[]; width: number; onClear: () => void }) {
  const { Box, Button } = ui
  if (notices.length === 0) return null
  const shown = notices.slice(-NOTICE_SHOWN)
  return (
    <Box flexDirection="column" width={width}>
      <Box flexDirection="row" width={width}>
        <Box flexGrow={1}>
          <T color={C.mute} bold>{`Notices  ${notices.length}`}</T>
        </Box>
        <Button key="notices:clear" plain onPress={onClear}>clear ✕</Button>
      </Box>
      {shown.map(n => (
        <Box flexDirection="row" width={width}>
          <Box width={7} flexShrink={0}>
            <T color={C.mute}>{clock(n.at).slice(0, 5)}</T>
          </Box>
          <T color={tierColor(C, n.tier)}>{clip(n.text, Math.max(8, width - 7))}</T>
        </Box>
      ))}
    </Box>
  )
}
