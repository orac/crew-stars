// Every kind of control in the game: what orders it can give rise to, how long
// they get, and when it first appears. How each one looks is in widgets.ts.

export type Kind =
  | 'actions' | 'toggle' | 'slider' | 'dial' | 'keypad' | 'trace'
  | 'lever' | 'pump' | 'notes' | 'trackball' | 'gearstick' | 'crank' | 'guarded' | 'safe' | 'patch'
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

export const VERBS = [
  'PRIME', 'REBOOT', 'VENT', 'FLUSH', 'WAX', 'TICKLE', 'EJECT', 'DEFROST', 'POLISH', 'SOOTHE',
  'BRIBE', 'INVERT', 'IGNITE', 'RATTLE', 'SALUTE', 'UNPLUG', 'GREASE', 'SCOLD', 'SPIN', 'DRAIN',
  'ALIGN', 'CUDDLE', 'PURGE', 'DETUNE', 'HUMBLE', 'SERENADE', 'BLESS', 'MARINATE', 'DEGLAZE',
  'QUANTISE', 'COMPRESS', 'REVERSE', 'JIGGLE', 'CALIBRATE', 'ENGAGE', 'DETACH', 'REMIX', 'FLUFF',
  'BEDAZZLE', 'FLATTER'
] as const
const VERBS_PER_PANEL = 4

export const SHAPES = [
  'CIRCLE', 'TRIANGLE', 'SQUARE', 'STAR', 'HEART', 'LIGHTNING', 'WAVE', 'INFINITY'
] as const
export const SOCKETS = ['SUN', 'MOON', 'STAR', 'HEART'] as const
export const CHARGES = ['LOW', 'HIGH', 'MAX'] as const
export const NOTES = ['C', 'D', 'E', 'F', 'G'] as const
export const MARKS = ['CROSS', 'RING', 'STAR', 'ARROW'] as const
export const GEARS = ['1ST', '2ND', '3RD', '4TH', '5TH', 'REVERSE'] as const
export const MELODY_LENGTH = 3

type KindInfo = {
  /** How a briefing announces it. */
  label: string
  /** Shown on the control itself. */
  hint: string
  /** First level it can appear in. */
  level: number
  /** Takes two rows, when there are three. */
  tall?: boolean
  /** Takes a whole row of the panel rather than half of one. */
  wide?: boolean
  /** Seconds allowed for an order, before scaling by level. */
  seconds: number
  /** For codes: how many digits at a given level, and the extra time each one past three gets. */
  digits?: (level: number) => number
  secondsPerDigit?: number
  /** Stays where it's put, so an order must ask for a change. */
  stateful?: boolean
  /** Reports steps along the way (1 pump, 2 pumps…), so extras aren't mistakes. */
  gradual?: boolean
  /** The values this particular control offers. */
  options: (random: Random) => string[]
  /** Picks a value to ask for; defaults to any option. */
  target?: (random: Random, digits: number) => string
  order: (name: string, value: string) => string
}

const fixed = (...options: string[]) => () => options

export const KINDS: Record<Kind, KindInfo> = {
  actions: {
    label: 'action buttons', hint: '', level: 1, seconds: 13,
    options: random => shuffle(VERBS, random).slice(0, VERBS_PER_PANEL),
    order: (name, value) => `${value} the ${name}`
  },
  toggle: {
    label: 'toggle switches', hint: 'flick', level: 1, seconds: 14, stateful: true,
    options: fixed('ON', 'OFF'),
    order: (name, value) => `Switch ${value} the ${name}`
  },
  slider: {
    label: 'faders', hint: 'drag', level: 1, seconds: 14, stateful: true,
    options: fixed('0', '1', '2', '3', '4', '5'),
    order: (name, value) => `Slide the ${name} to ${value}`
  },
  dial: {
    label: 'dials', hint: 'drag round', level: 1, seconds: 15, stateful: true,
    options: fixed('1', '2', '3', '4', '5', '6', '7', '8'),
    order: (name, value) => `Turn the ${name} to ${value}`
  },
  keypad: {
    label: 'keypads', hint: 'tap the display to clear', level: 1, wide: true, seconds: 18,
    options: fixed(),
    digits: level => Math.min(7, 3 + Math.floor((level - 1) / 2)),
    secondsPerDigit: 2.5,
    target: (random, digits) =>
      Array.from({length: digits}, () => Math.floor(random() * 10)).join(''),
    order: (name, value) => `Enter ${[...value].join('-')} on the ${name}`
  },
  trace: {
    label: 'tracing screens', hint: 'trace one of the lines', level: 1, wide: true, tall: true, seconds: 19,
    options: random => shuffle(SHAPES, random).slice(0, 3),
    order: (name, value) => `Trace the ${value} on the ${name}`
  },
  lever: {
    label: 'levers', hint: 'drag', level: 2, seconds: 14, stateful: true,
    options: fixed('UP', 'MIDDLE', 'DOWN'),
    order: (name, value) => `Throw the ${name} ${value}`
  },
  pump: {
    label: 'pumps', hint: 'tap repeatedly', level: 2, seconds: 15, gradual: true,
    options: fixed('3', '4', '5', '6', '7'),
    order: (name, value) => `Pump the ${name} ${value} times`
  },
  notes: {
    label: 'keyboards', hint: 'play the notes in order', level: 2, wide: true, seconds: 18, gradual: true,
    options: fixed(),
    target: random => shuffle(NOTES, random).slice(0, MELODY_LENGTH).join(''),
    order: (name, value) => `Play ${[...value].join('–')} on the ${name}`
  },
  trackball: {
    label: 'trackballs', hint: 'roll a mark to the middle', level: 3, seconds: 17, stateful: true,
    options: fixed(...MARKS),
    order: (name, value) => `Roll the ${name} to the ${value}`
  },
  gearstick: {
    label: 'gearsticks', hint: 'follow the track', level: 3, seconds: 16, stateful: true,
    options: fixed(...GEARS),
    order: (name, value) => `Shift the ${name} into ${value}`
  },
  crank: {
    label: 'cranks', hint: 'wind it round', level: 3, seconds: 17, gradual: true,
    options: fixed('2', '3', '4', '5'),
    order: (name, value) => `Crank the ${name} ${value} turns`
  },
  safe: {
    label: 'safe locks', hint: 'turn to a number, then back the other way for the next', level: 4,
    wide: true, seconds: 24,
    options: fixed(),
    digits: level => Math.min(6, 3 + Math.max(0, Math.floor((level - 4) / 2))),
    secondsPerDigit: 5,
    // It starts at 0 and changes direction for each number, so it can't ask
    // for a 0 first or for the same number twice running.
    target: (random, digits) => {
      let code = '0'
      while (code.length <= digits) {
        const next = `${Math.floor(random() * 10)}`
        if (next !== code.at(-1)) code += next
      }
      return code.slice(1)
    },
    order: (name, value) => `Unlock the ${name} with ${[...value].join('-')}`
  },
  patch: {
    label: 'patch cables', hint: 'drag the plug', level: 4, seconds: 16, stateful: true,
    options: fixed(...SOCKETS),
    order: (name, value) => `Plug the ${name} into the ${value}`
  },
  guarded: {
    label: 'guarded switches', hint: 'flick the cover up first', level: 4, seconds: 16, stateful: true,
    options: fixed('ON', 'OFF'),
    order: (name, value) => `Switch ${value} the ${name}`
  },
  swat: {
    label: 'bugs', hint: 'tap the bug 3 times', level: 7, seconds: 17,
    options: fixed('SWATTED'),
    order: name => `Get the bug out of the ${name}`
  },
  scrub: {
    label: 'gunk', hint: 'rub it clean', level: 6, seconds: 16,
    options: fixed('CLEAN'),
    order: name => `Scrub the ${name} clean`
  },
  charge: {
    label: 'chargers', hint: 'hold, then let go in the zone', level: 8, seconds: 17,
    options: fixed(...CHARGES),
    order: (name, value) => `Charge the ${name} to ${value}`
  }
}

export const KIND_LIST = Object.keys(KINDS) as Kind[]
