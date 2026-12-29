// Everything that players operate. To add one, give it a file and list it here.
import {actions} from './actions.ts'
import {automatic} from './automatic.ts'
import {calendar} from './calendar.ts'
import {charge} from './charge.ts'
import {clock} from './clock.ts'
import {compass} from './compass.ts'
import {crank} from './crank.ts'
import {dial} from './dial.ts'
import type {GaugeWidget} from './gauge.ts'
import {gearstick} from './gearstick.ts'
import {guarded} from './guarded.ts'
import {helm} from './helm.ts'
import {isolator} from './isolator.ts'
import {key} from './key.ts'
import {keypad} from './keypad.ts'
import {lever} from './lever.ts'
import {neon} from './neon.ts'
import {notes} from './notes.ts'
import {patch} from './patch.ts'
import {phone} from './phone.ts'
import {pump} from './pump.ts'
import {safe} from './safe.ts'
import {scrub} from './scrub.ts'
import {slider} from './slider.ts'
import {telegraph} from './telegraph.ts'
import {throttle} from './throttle.ts'
import {toggle} from './toggle.ts'
import {trace} from './trace.ts'
import {trackball} from './trackball.ts'
import {valve} from './valve.ts'
import {wheel} from './wheel.ts'
import type {ControlWidget} from './widget.ts'

export type Kind =
  | 'actions' | 'toggle' | 'slider' | 'dial' | 'keypad' | 'compass' | 'trace' | 'calendar'
  | 'lever' | 'pump' | 'notes' | 'trackball' | 'gearstick' | 'automatic' | 'phone' | 'clock'
  | 'crank' | 'safe' | 'patch' | 'guarded' | 'scrub' | 'charge' | 'isolator' | 'key'
  | 'telegraph' | 'neon'
export type GaugeStyle = 'wheel' | 'helm' | 'throttle' | 'valve'
/** Anything that gets a drill. */
export type Topic = Kind | GaugeStyle

/** Every kind of control. The order matters, as the same seed must deal the same game. */
export const CONTROLS: Record<Kind, ControlWidget> = {
  actions, toggle, slider, dial, keypad, compass, trace, calendar, lever, pump, notes, trackball,
  gearstick, automatic, phone, clock, crank, safe, patch, guarded, scrub, charge, isolator, key,
  telegraph, neon
}
export const KIND_LIST = Object.keys(CONTROLS) as Kind[]

/** What a gauge measures, and so what moves it. In each pair, one player has each. In order, as above. */
export const GAUGES: Record<GaugeStyle, GaugeWidget> = {wheel, helm, throttle, valve}
export const GAUGE_STYLES = Object.keys(GAUGES) as GaugeStyle[]

export const TOPICS: Record<Topic, Pick<ControlWidget, 'lesson'>> = {...CONTROLS, ...GAUGES}
