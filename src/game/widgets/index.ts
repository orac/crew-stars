// Everything that players operate. To add one, give it a file and list it here.
import {compass} from './compass.ts'
import {dial} from './dial.ts'
import type {GaugeWidget} from './gauge.ts'
import {helm} from './helm.ts'
import {key} from './key.ts'
import {
  actions, automatic, calendar, charge, clock, crank, guarded, gearstick, keypad, notes, phone, safe,
  scrub, slider, swat, toggle, trace, trackball
} from './legacy.ts'
import {lever} from './lever.ts'
import {patch} from './patch.ts'
import {pump} from './pump.ts'
import {throttle} from './throttle.ts'
import {valve} from './valve.ts'
import type {ControlWidget, Lesson} from './widget.ts'
import {wheel} from './wheel.ts'
import type {Random} from '../random.ts'

export type Kind =
  | 'actions' | 'toggle' | 'slider' | 'dial' | 'keypad' | 'compass' | 'trace' | 'calendar'
  | 'lever' | 'pump' | 'notes' | 'trackball' | 'gearstick' | 'automatic' | 'phone' | 'clock'
  | 'crank' | 'safe' | 'patch' | 'guarded' | 'swat' | 'scrub' | 'charge'
export type GaugeStyle = 'wheel' | 'helm' | 'throttle' | 'valve'
/** Anything that gets a drill. */
export type Topic = Kind | GaugeStyle | 'keys'

/** Every kind of control. The order matters, as the same seed must deal the same game. */
export const CONTROLS: Record<Kind, ControlWidget> = {
  actions, toggle, slider, dial, keypad, compass, trace, calendar, lever, pump, notes, trackball,
  gearstick, automatic, phone, clock, crank, safe, patch, guarded, swat, scrub, charge
}
export const KIND_LIST = Object.keys(CONTROLS) as Kind[]

/** What a gauge measures, and so what moves it. In each pair, one player has each. In order, as above. */
export const GAUGES: Record<GaugeStyle, GaugeWidget> = {wheel, helm, throttle, valve}
export const GAUGE_STYLES = Object.keys(GAUGES) as GaugeStyle[]

export const TOPICS: Record<Topic, {lesson: (random: Random) => Lesson}> = {...CONTROLS, ...GAUGES, keys: key}
