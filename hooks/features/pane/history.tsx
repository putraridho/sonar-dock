// The History tab: the sessions kept, newest first, what the last seven days cost, this session
// against the last and the week's average, and the export.

import type { SessionRow } from '../../../types'
import { compareLines, historyLines } from '../../domain/history'
import type { SessionEntry } from '../../domain/history'
import type { Swatch } from '../../theme/palette'
import { clip } from '../../domain/costly'
import type { PaneUi, ScreenText } from './kit'

type Section = { ui: PaneUi; C: Swatch; T: ScreenText }

export function HistoryTab({ ui, C, T, sessions, now, width, onExport, onReplay }: Section & { sessions: readonly SessionRow[]; now: number; width: number; onExport: (format: 'csv' | 'json') => void; onReplay: () => void }) {
  const { Box, Button } = ui
  const list = sessions as readonly SessionEntry[]
  const lines = historyLines(list, now)
  // The newest entry is this session when it has done anything: the one the others are set against.
  const compare = list.length > 1 ? compareLines([...list].sort((a, b) => b.at - a.at)[0]!, list, now) : []
  return (
    <Box flexDirection="column" width={width}>
      {lines.map((line, i) => (
        <T color={i === 0 ? C.mute : line.startsWith('This week') || line.startsWith('Cost') ? C.mute : C.ink} bold={i === 0}>
          {clip(line, width)}
        </T>
      ))}
      {compare.length > 0 && <T> </T>}
      {compare.map((line, i) => (
        <T color={i === 0 ? C.mute : C.ink} bold={i === 0}>
          {clip(line, width)}
        </T>
      ))}
      <T> </T>
      <Box flexDirection="row" width={width}>
        <Button key="history:csv" plain onPress={() => onExport('csv')}>[ export csv ]</Button>
        <T> </T>
        <Button key="history:json" plain onPress={() => onExport('json')}>[ export json ]</Button>
        <T> </T>
        <Button key="history:replay" plain onPress={onReplay}>[ replay this session ]</Button>
      </Box>
    </Box>
  )
}
