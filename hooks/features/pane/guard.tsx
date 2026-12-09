// The Guard tab: what holds and stops calls (guard, the saver, the budget hold), the person's own
// rules, what the saver has stopped, and the allow rules worth adding.

import type { Stats } from '../../../types'
import { hogsLine, savedLine } from '../../domain/saver'
import type { Swatch } from '../../theme/palette'
import { Choice } from './controls'
import { clip } from '../../domain/costly'
import type { PaneUi, ScreenText } from './kit'

type Section = { ui: PaneUi; C: Swatch; T: ScreenText }

const ON_OFF = [{ value: 'on' }, { value: 'off' }] as const

export type GuardActions = {
  flag: (flag: 'guard' | 'saver' | 'hold', isOn: boolean) => void
  removeRule: (index: number) => void
}

export function GuardTab({ ui, C, T, width, guard, saver, hold, rules, tune, stats, act }: Section & { width: number; guard: boolean; saver: boolean; hold: boolean; rules: readonly string[]; tune: readonly { rule: string; n: number }[]; stats: Stats; act: GuardActions }) {
  const { Box, Button } = ui
  const saved = savedLine(stats.saved)
  const hogs = hogsLine(stats.hogs)
  return (
    <Box flexDirection="column" width={width}>
      <T color={C.mute} bold>Stands guard</T>
      <Choice ui={ui} C={C} T={T} name="guard" label="Guard" options={ON_OFF} value={guard ? 'on' : 'off'} onPick={v => act.flag('guard', v === 'on')} note="Holds a red alert call for your approval." />
      <Choice ui={ui} C={C} T={T} name="saver" label="Saver" options={ON_OFF} value={saver ? 'on' : 'off'} onPick={v => act.flag('saver', v === 'on')} note="Stops repeats; puts a run of failures to you." />
      <Choice ui={ui} C={C} T={T} name="hold" label="Budget hold" options={ON_OFF} value={hold ? 'on' : 'off'} onPick={v => act.flag('hold', v === 'on')} note="Puts every call to you once a budget is reached." />
      <T> </T>
      <T color={C.mute} bold>Your rules</T>
      {rules.length === 0 ? (
        <T color={C.mute}>none. /sonar guard add terraform apply makes one.</T>
      ) : (
        rules.map((rule, i) => (
          <Box flexDirection="row" width={width}>
            <Button key={`rule:rm:${i}`} plain onPress={() => act.removeRule(i)}>✕</Button>
            <T color={C.ink}>{` ${clip(rule, Math.max(8, width - 3))}`}</T>
          </Box>
        ))
      )}
      <T> </T>
      <T color={C.mute} bold>Held and stopped</T>
      {saved === null && hogs === null ? <T color={C.mute}>nothing yet this session</T> : null}
      {saved !== null && <T color={C.ink}>{clip(saved, width)}</T>}
      {hogs !== null && <T color={C.ink}>{clip(hogs, width)}</T>}
      <T> </T>
      <T color={C.mute} bold>Allow rules you could add</T>
      {tune.length === 0 ? (
        <T color={C.mute}>none yet: a call you approve three times is listed here</T>
      ) : (
        tune.map(t => (
          <Box flexDirection="row" width={width}>
            <Box width={5} flexShrink={0}>
              <T color={C.amber}>{`${t.n}×`}</T>
            </Box>
            <T color={C.ink}>{clip(t.rule, Math.max(8, width - 5))}</T>
          </Box>
        ))
      )}
    </Box>
  )
}
