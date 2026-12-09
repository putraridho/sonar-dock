// The pane powering on: each system checks in with what it found, then Ready.

import { BOOT_LINES } from '../../runtime/hud'
import { sentenceCase } from '../../text/format'
import type { Swatch } from '../../theme/palette'
import { clip } from '../../domain/costly'
import type { PaneUi, ScreenText } from './kit'

const BOOT_WIDTH = 64
const NAME_W = 27

export function Boot(props: { ui: PaneUi; C: Swatch; T: ScreenText; step: number; width: number; notes?: readonly string[] }) {
  const { Box } = props.ui
  const { C, T, step, width, notes = [] } = props
  const room = Math.min(width, BOOT_WIDTH)
  return (
    <Box flexDirection="column" backgroundColor={C.screen} paddingX={2} paddingY={1}>
      <T bold>Sonar Dock</T>
      <T color={C.track}>{'─'.repeat(width)}</T>
      <T> </T>
      {BOOT_LINES.slice(0, step).map((name, i) => (
        <Box flexDirection="row" width={room}>
          <Box width={NAME_W} flexShrink={0}>
            <T color={C.mute}>{sentenceCase(name)}</T>
          </Box>
          <Box flexGrow={1} flexShrink={1}>
            <T color={C.ink}>{clip(notes[i] ?? '', Math.max(4, room - NAME_W - 3))}</T>
          </Box>
          <T color={C.accent}>✓</T>
        </Box>
      ))}
      {step <= BOOT_LINES.length ? <T color={C.accent}>▍</T> : <T color={C.accent}>Ready</T>}
    </Box>
  )
}
