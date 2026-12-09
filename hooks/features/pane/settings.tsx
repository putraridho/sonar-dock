// The Settings tab: the look (palette, intensity, layout), what is easier on the eyes (reduced
// motion, contrast, color-blind-safe colors), sound, the budgets, and the welcome tour.

import type { Intensity } from '../../domain/intensity'
import type { LayoutChoice } from '../../domain/layout'
import type { AccessSettings } from '../../domain/access'
import { usd } from '../../domain/budget'
import type { Swatch } from '../../theme/palette'
import { Choice } from './controls'
import type { Option } from './controls'
import type { PaneUi, ScreenText } from './kit'

type Section = { ui: PaneUi; C: Swatch; T: ScreenText }

export type SettingsActions = {
  palette: (choice: 'auto' | 'light' | 'dark') => void
  intensity: (level: Intensity) => void
  layout: (choice: LayoutChoice) => void
  access: (patch: Partial<AccessSettings>) => void
  sound: (isOn: boolean) => void
  budget: (which: 'budget' | 'week', amount: number | null) => void
  tour: () => void
}

const SESSION_PRESETS = [1, 5, 10, 20] as const
const WEEK_PRESETS = [20, 50, 100] as const

// The presets as options, with "off" first; a limit that is none of them is named beside the row.
function budgetOptions(presets: readonly number[]): Option[] {
  return [{ value: 'off' }, ...presets.map(n => ({ value: String(n), label: `$${n}` }))]
}

function budgetValue(limit: number | null, presets: readonly number[]): { value: string | null; note?: string } {
  if (limit === null) return { value: 'off' }
  return presets.includes(limit) ? { value: String(limit) } : { value: null, note: `custom ${usd(limit)}: /sonar budget <amount> sets another` }
}

export function SettingsTab({ ui, C, T, width, palette, intensity, layout, access, isSound, budget, week, act }: Section & { width: number; palette: 'auto' | 'light' | 'dark'; intensity: Intensity; layout: LayoutChoice; access: AccessSettings; isSound: boolean; budget: number | null; week: number | null; act: SettingsActions }) {
  const { Box, Button } = ui
  const session = budgetValue(budget, SESSION_PRESETS)
  const weekly = budgetValue(week, WEEK_PRESETS)
  return (
    <Box flexDirection="column" width={width}>
      <T color={C.mute} bold>Look</T>
      <Choice ui={ui} C={C} T={T} name="palette" label="Palette" options={[{ value: 'auto' }, { value: 'light' }, { value: 'dark' }]} value={palette} onPick={v => act.palette(v as 'auto' | 'light' | 'dark')} />
      <Choice ui={ui} C={C} T={T} name="intensity" label="Intensity" options={[{ value: 'calm' }, { value: 'tactical' }, { value: 'combat' }]} value={intensity} onPick={v => act.intensity(v as Intensity)} note="How much the HUD flushes, flashes and sounds as the threat rises." />
      <Choice ui={ui} C={C} T={T} name="layout" label="Layout" options={[{ value: 'auto' }, { value: 'full' }, { value: 'compact' }, { value: 'focus' }]} value={layout} onPick={v => act.layout(v as LayoutChoice)} />
      <T> </T>
      <T color={C.mute} bold>Easier on the eyes</T>
      <Choice ui={ui} C={C} T={T} name="motion" label="Motion" options={[{ value: 'full' }, { value: 'reduced' }]} value={access.isReduced ? 'reduced' : 'full'} onPick={v => act.access({ isReduced: v === 'reduced' })} note="Reduced: no decoding text, flashes or shake; the sweep is slow." />
      <Choice ui={ui} C={C} T={T} name="contrast" label="Contrast" options={[{ value: 'normal' }, { value: 'high' }]} value={access.contrast ? 'high' : 'normal'} onPick={v => act.access({ contrast: v === 'high' })} />
      <Choice ui={ui} C={C} T={T} name="colors" label="Colors" options={[{ value: 'normal' }, { value: 'safe' }]} value={access.safe ? 'safe' : 'normal'} onPick={v => act.access({ safe: v === 'safe' })} note="Safe: blue to magenta, no red against green." />
      <T> </T>
      <T color={C.mute} bold>Sound and money</T>
      <Choice ui={ui} C={C} T={T} name="sound" label="Sound" options={[{ value: 'on' }, { value: 'off' }]} value={isSound ? 'on' : 'off'} onPick={v => act.sound(v === 'on')} />
      <Choice ui={ui} C={C} T={T} name="budget" label="Budget" options={budgetOptions(SESSION_PRESETS)} value={session.value} onPick={v => act.budget('budget', v === 'off' ? null : Number(v))} {...(session.note === undefined ? {} : { note: session.note })} />
      <Choice ui={ui} C={C} T={T} name="week" label="Week budget" options={budgetOptions(WEEK_PRESETS)} value={weekly.value} onPick={v => act.budget('week', v === 'off' ? null : Number(v))} {...(weekly.note === undefined ? {} : { note: weekly.note })} />
      <T> </T>
      <Box flexDirection="row" width={width}>
        <Button key="set:tour" plain onPress={act.tour}>[ show the welcome tour again ]</Button>
      </Box>
    </Box>
  )
}
