// How the HUD looks and how loud it is, as last read from the store: the intensity, the layout
// choice and the accessibility settings. Kept for the readers that cannot wait on the store.

import { NO_ACCESS } from '../domain/access'
import type { AccessSettings } from '../domain/access'
import { DEFAULT_INTENSITY, effectsOf } from '../domain/intensity'
import type { Effects, Intensity } from '../domain/intensity'
import type { LayoutChoice } from '../domain/layout'

export class Look {
  intensity: Intensity = DEFAULT_INTENSITY
  layout: LayoutChoice = 'auto'
  access: AccessSettings = NO_ACCESS

  // What is on: the intensity's effects, less what reduced motion takes away (a flash, a shake, a
  // hum and the scanlines are all motion). Calm colors and toasts are left as the intensity has them.
  get effects(): Effects {
    const e = effectsOf(this.intensity)
    return this.access.isReduced ? { ...e, flash: false, shake: false, scanlines: false, hum: false, trails: false } : e
  }
}
