// Every kind of control in the game: what orders it can give rise to, how long
// they get, and when it first appears. How each one looks is in widgets.ts.

export type Kind =
  | 'toggle' | 'lever' | 'slider' | 'pump' | 'trace' | 'keypad' | 'notes'
  | 'dial' | 'crank' | 'patch'
  | 'scrub' | 'swat' | 'charge'

export type Random = () => number

export const pick = <T>(options: readonly T[], random: Random): T =>
  options[Math.floor(random() * options.length)]

export const shuffle = <T>(items: readonly T[], random: Random): T[] => {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export const SHAPES = [
  'CIRCLE', 'TRIANGLE', 'SQUARE', 'STAR', 'HEART', 'LIGHTNING', 'WAVE', 'INFINITY'
] as const
export const SOCKETS = ['SUN', 'MOON', 'STAR', 'HEART'] as const
export const CHARGES = ['LOW', 'HIGH', 'MAX'] as const
export const NOTES = ['C', 'D', 'E', 'F', 'G'] as const
export const KEYPAD_LENGTH = 3
export const MELODY_LENGTH = 3

type KindInfo = {
  /** How the stats screen describes the action. */
  label: string
  /** Shown on the control itself. */
  hint: string
  /** First level it can appear in. */
  level: number
  /** Takes a whole row of the panel rather than half of one. */
  wide?: boolean
  /** Seconds allowed for an order, before scaling by level. */
  seconds: number
  /** Stays where it's put, so an order must ask for a change. */
  stateful?: boolean
  /** The values this particular control offers. */
  options: (random: Random) => string[]
  /** Picks a value to ask for; defaults to any option. */
  target?: (random: Random) => string
  order: (name: string, value: string) => string
}

const fixed = (...options: string[]) => () => options

export const KINDS: Record<Kind, KindInfo> = {
  toggle: {
    label: 'Flicking switches', hint: 'tap', level: 1, seconds: 14, stateful: true,
    options: fixed('ON', 'OFF'),
    order: (name, value) => `Switch ${value} the ${name}`
  },
  lever: {
    label: 'Throwing levers', hint: 'drag', level: 1, seconds: 14, stateful: true,
    options: fixed('UP', 'MIDDLE', 'DOWN'),
    order: (name, value) => `Throw the ${name} ${value}`
  },
  slider: {
    label: 'Setting sliders', hint: 'drag', level: 1, seconds: 14, stateful: true,
    options: fixed('0', '1', '2', '3', '4', '5'),
    order: (name, value) => `Slide the ${name} to ${value}`
  },
  pump: {
    label: 'Pumping', hint: 'tap repeatedly', level: 1, seconds: 15,
    options: fixed('3', '4', '5', '6', '7'),
    order: (name, value) => `Pump the ${name} ${value} times`
  },
  trace: {
    label: 'Tracing shapes', hint: 'pick a shape, then trace it', level: 1, wide: true, seconds: 20,
    options: random => shuffle(SHAPES, random).slice(0, 3),
    order: (name, value) => `Trace the ${value} on the ${name}`
  },
  keypad: {
    label: 'Entering codes', hint: 'tap the display to clear', level: 1, wide: true, seconds: 18,
    options: fixed(),
    target: random =>
      Array.from({length: KEYPAD_LENGTH}, () => Math.floor(random() * 10)).join(''),
    order: (name, value) => `Enter ${[...value].join('-')} on the ${name}`
  },
  notes: {
    label: 'Playing tunes', hint: 'play the notes in order', level: 1, wide: true, seconds: 18,
    options: fixed(),
    target: random => shuffle(NOTES, random).slice(0, MELODY_LENGTH).join(''),
    order: (name, value) => `Play ${[...value].join('–')} on the ${name}`
  },
  dial: {
    label: 'Turning dials', hint: 'drag round', level: 2, seconds: 15, stateful: true,
    options: fixed('1', '2', '3', '4', '5', '6', '7', '8'),
    order: (name, value) => `Turn the ${name} to ${value}`
  },
  crank: {
    label: 'Cranking', hint: 'drag round and round', level: 2, seconds: 17,
    options: fixed('2', '3', '4', '5'),
    order: (name, value) => `Crank the ${name} ${value} turns`
  },
  patch: {
    label: 'Patching cables', hint: 'drag the plug', level: 2, seconds: 16, stateful: true,
    options: fixed(...SOCKETS),
    order: (name, value) => `Plug the ${name} into the ${value}`
  },
  scrub: {
    label: 'Scrubbing gunk', hint: 'rub it clean', level: 3, seconds: 16,
    options: fixed('CLEAN'),
    order: name => `Scrub the ${name} clean`
  },
  swat: {
    label: 'Debugging', hint: 'tap the bug 3 times', level: 3, seconds: 17,
    options: fixed('SWATTED'),
    order: name => `Get the bug out of the ${name}`
  },
  charge: {
    label: 'Charging', hint: 'hold, then let go in the zone', level: 3, seconds: 17,
    options: fixed(...CHARGES),
    order: (name, value) => `Charge the ${name} to ${value}`
  }
}

export const KIND_LIST = Object.keys(KINDS) as Kind[]
