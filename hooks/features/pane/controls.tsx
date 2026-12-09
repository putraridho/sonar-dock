// A row of choices: a label, then each option as a button, the chosen one marked.

import { LABEL_W } from './kit'
import type { PaneUi, ScreenText } from './kit'
import type { Swatch } from '../../theme/palette'

export type Option = { value: string; label?: string }

/** The label column is a little wider here: Settings names are longer than the dashboard's. */
export const CHOICE_LABEL_W = LABEL_W + 4

export function Choice({ ui, C, T, label, options, value, onPick, name, note }: { ui: PaneUi; C: Swatch; T: ScreenText; label: string; options: readonly Option[]; value: string | null; onPick: (value: string) => void; name: string; note?: string }) {
  const { Box, Button } = ui
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" flexWrap="wrap">
        <Box width={CHOICE_LABEL_W} flexShrink={0}>
          <T color={C.mute}>{label}</T>
        </Box>
        {options.map(o => (
          <Box marginRight={2}>
            <Button key={`set:${name}:${o.value}`} plain onPress={() => onPick(o.value)}>
              {`${o.value === value ? '●' : '○'} ${o.label ?? o.value}`}
            </Button>
          </Box>
        ))}
      </Box>
      {note !== undefined && (
        <Box flexDirection="row">
          <Box width={CHOICE_LABEL_W} flexShrink={0}>
            <T> </T>
          </Box>
          <T color={C.mute}>{note}</T>
        </Box>
      )}
    </Box>
  )
}
