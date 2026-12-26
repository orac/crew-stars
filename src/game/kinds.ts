// Every kind of control in the game: what orders it can give rise to, how long
// they get, and when it first appears. How each one looks is in widgets.ts.

export type Kind =
  | 'actions' | 'toggle' | 'slider' | 'dial' | 'keypad' | 'trace'
  | 'lever' | 'pump' | 'notes' | 'trackball' | 'gearstick' | 'crank' | 'guarded' | 'safe' | 'patch'
  | 'scrub' | 'swat' | 'charge' | 'phone' | 'automatic' | 'clock' | 'compass'
  | 'calendar'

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
  'BRIBE', 'INVERT', 'SUBMERGE', 'RATTLE', 'SALUTE', 'UNPLUG', 'GREASE', 'SCOLD', 'SPIN', 'DRAIN',
  'ALIGN', 'CUDDLE', 'PURGE', 'DETUNE', 'HUMBLE', 'SERENADE', 'BLESS', 'MARINATE', 'DEGLAZE',
  'QUANTISE', 'COMPRESS', 'REVERSE', 'JIGGLE', 'CALIBRATE', 'ENGAGE', 'DETACH', 'REMIX', 'FLUFF',
  'BEDAZZLE', 'FLATTER'
] as const
/** Two to begin with, as four are a lot to read. */
const verbsPerPanel = (practice: number) => practice < 5 ? 2 : 4

export const SHAPES = [
  'CIRCLE', 'TRIANGLE', 'SQUARE', 'STAR', 'HEART', 'LIGHTNING', 'WAVE', 'INFINITY'
] as const
export const SOCKETS = ['SUN', 'MOON', 'STAR', 'HEART'] as const
export const CHARGES = ['LOW', 'HIGH', 'MAX'] as const
export const NOTES = ['C', 'D', 'E', 'F', 'G'] as const
export const MARKS = ['CROSS', 'RING', 'STAR', 'ARROW'] as const
export const GEARS = ['1ST', '2ND', '3RD', '4TH', '5TH', 'REVERSE', 'NEUTRAL'] as const
/** In the order they come along the track. */
export const POSITIONS = ['REVERSE', 'PARK', 'DRIVE', 'TURBO'] as const
export const MELODY_LENGTH = 3
/** Clockwise from the top. */
export const POINTS = [
  'NORTH', 'NORTH-EAST', 'EAST', 'SOUTH-EAST', 'SOUTH', 'SOUTH-WEST', 'WEST', 'NORTH-WEST'
] as const
/** Every five minutes round the clock, from 12:00 to 11:55. */
export const TIMES = Array.from({length: 144}, (_, i) =>
  `${Math.floor(i / 12) || 12}:${`${(i % 12) * 5}`.padStart(2, '0')}`)
export const MONTHS = [
  'JANUARY', 'FEBRUARY', 'MARCH', 'APRIL', 'MAY', 'JUNE',
  'JULY', 'AUGUST', 'SEPTEMBER', 'OCTOBER', 'NOVEMBER', 'DECEMBER'
] as const
export const YEAR = 2027
export const daysIn = (month: number) => new Date(Date.UTC(YEAR, month + 1, 0)).getUTCDate()
/** Every day of the year. */
export const DATES = MONTHS.flatMap((name, month) =>
  Array.from({length: daysIn(month)}, (_, i) => `${i + 1} ${name}`))
/** How far round a dial's first and last numbers are from the top, in degrees. */
export const DIAL_REACH = 135
/** The safe's dial goes from 0 to one less than this. */
export const SAFE_NUMBERS = 6

/** How much of a panel it takes: half a row, a whole row, or two rows where there are three. */
export type Size = 'half' | 'row' | 'block'

/** What one control was dealt, apart from its name. */
export type Deal = {
  /** The values this particular control offers. */
  options: string[]
  /** For codes, how many digits it takes; otherwise 0. */
  digits: number
  /** Current setting; empty for controls that don't hold one. */
  state: string
}

type KindInfo = {
  /** What the one in its drill is called. */
  label: string
  /** The earliest level at which anyone can be given it. Each player then meets one new thing a level. */
  level: number
  /** One that each player should have met first. */
  after?: Kind
  size: Size
  /** Too fiddly for a panel with fewer rows than this. */
  minRows?: number
  /** Seconds allowed for an order, before scaling by level. */
  seconds: number
  /**
   * For codes: how many digits, and the extra time each one past the fewest gets.
   * `practice` is how many levels ago the player learnt it.
   */
  digits?: (practice: number) => number
  secondsPerDigit?: number
  /** Stays where it's put, so an order must ask for a change. */
  stateful?: boolean
  /** Reports steps along the way (1 pump, 2 pumps…), so extras aren't mistakes. */
  gradual?: boolean
  /** Draws up a control's options: see `Deal`. */
  options: (random: Random, practice: number) => string[]
  /** Picks a value to ask for; defaults to any option. */
  target?: (random: Random, digits: number) => string
  order: (name: string, value: string) => string
}

const fixed = (...options: string[]) => () => options

/** How long everyone's codes are to begin with. */
const FEWEST_DIGITS = 3
/** One more digit every other level of practice, up to `most`. */
const codeLength = (most: number) => (practice: number) =>
  Math.min(most, FEWEST_DIGITS + Math.floor(practice / 2))
const anyDigits = (random: Random, digits: number) =>
  Array.from({length: digits}, () => Math.floor(random() * 10)).join('')

export const KINDS: Record<Kind, KindInfo> = {
  actions: {
    label: 'Buttons', level: 1, size: 'half', seconds: 13,
    options: (random, practice) => shuffle(VERBS, random).slice(0, verbsPerPanel(practice)),
    order: (name, value) => `${value} the ${name}`
  },
  toggle: {
    label: 'Lights', level: 1, size: 'half', seconds: 14, stateful: true,
    options: fixed('ON', 'OFF'),
    order: (name, value) => `Switch ${value} the ${name}`
  },
  slider: {
    label: 'Fader', level: 1, size: 'half', seconds: 14, stateful: true,
    options: fixed('0', '1', '2', '3', '4', '5'),
    order: (name, value) => `Slide the ${name} to ${value}`
  },
  dial: {
    label: 'Dial', level: 1, size: 'half', seconds: 15, stateful: true,
    options: fixed('1', '2', '3', '4', '5', '6', '7', '8'),
    order: (name, value) => `Turn the ${name} to ${value}`
  },
  keypad: {
    label: 'Keypad', level: 2, size: 'block', seconds: 18,
    options: fixed(),
    digits: codeLength(7),
    secondsPerDigit: 2.5,
    target: anyDigits,
    order: (name, value) => `Enter ${[...value].join('-')} on the ${name}`
  },
  compass: {
    label: 'Compass', level: 2, size: 'half', seconds: 19, stateful: true, gradual: true,
    // The ones in between come once the main four are familiar.
    options: (_, practice) => POINTS.filter((_, i) => practice >= 3 || i % 2 === 0),
    order: (name, value) => `Turn the ${name} to ${value}`
  },
  trace: {
    label: 'Sonar Screen', level: 2, size: 'block', seconds: 19,
    options: random => shuffle(SHAPES, random).slice(0, 3),
    order: (name, value) => `Trace the ${value} on the ${name}`
  },
  calendar: {
    label: 'Calendar', level: 3, size: 'block', minRows: 3, seconds: 20, stateful: true,
    options: fixed(...DATES),
    // Kept on one line.
    order: (name, value) => `Set the ${name} to ${value.replace(' ', '\u00a0')}`
  },
  lever: {
    label: 'Lever', level: 1, size: 'half', seconds: 14, stateful: true,
    options: fixed('UP', 'MIDDLE', 'DOWN'),
    order: (name, value) => `Throw the ${name} ${value}`
  },
  pump: {
    label: 'Bilge Pump', level: 1, size: 'half', seconds: 15, gradual: true,
    options: fixed('3', '4', '5', '6', '7'),
    order: (name, value) => `Pump the ${name} ${value} times`
  },
  notes: {
    label: 'Keyboard', level: 4, size: 'row', seconds: 18, gradual: true,
    options: fixed(),
    target: random => shuffle(NOTES, random).slice(0, MELODY_LENGTH).join(''),
    order: (name, value) => `Play ${[...value].join('–')} on the ${name}`
  },
  trackball: {
    label: 'Trackball', level: 3, size: 'half', seconds: 17, stateful: true,
    options: fixed(...MARKS),
    order: (name, value) => `Roll the ${name} to the ${value}`
  },
  gearstick: {
    label: 'Gearstick', level: 3, size: 'half', seconds: 16, stateful: true,
    options: fixed(...GEARS),
    order: (name, value) => `Shift the ${name} into ${value}`
  },
  automatic: {
    label: 'Automatic', level: 5, after: 'gearstick', size: 'half', seconds: 16, stateful: true,
    options: fixed(...POSITIONS),
    order: (name, value) => `Put the ${name} in ${value}`
  },
  phone: {
    label: 'Telephone', level: 2, size: 'block', seconds: 23,
    options: fixed(),
    digits: codeLength(6),
    secondsPerDigit: 4.5,
    target: anyDigits,
    order: (name, value) => `Phone ${[...value].join('-')} on the ${name}`
  },
  clock: {
    label: 'Clock', level: 2, size: 'block', seconds: 19, stateful: true, gradual: true,
    options: fixed(...TIMES),
    order: (name, value) => `Set the ${name} to ${value}`
  },
  crank: {
    label: 'Winch', level: 3, size: 'half', seconds: 17, gradual: true,
    options: fixed('2', '3', '4', '5'),
    order: (name, value) => `Crank the ${name} ${value} turns`
  },
  safe: {
    label: 'Safe', level: 4, after: 'phone',
    size: 'block', seconds: 24,
    options: fixed(),
    digits: codeLength(6),
    secondsPerDigit: 5,
    // It starts at 0 and each number is a turn from the last, so it can't ask for
    // a 0 first or for the same number twice running.
    target: (random, digits) => {
      let code = '0'
      while (code.length <= digits) {
        const next = `${Math.floor(random() * SAFE_NUMBERS)}`
        if (next !== code.at(-1)) code += next
      }
      return code.slice(1)
    },
    order: (name, value) => `Unlock the ${name} with ${[...value].join('-')}`
  },
  patch: {
    label: 'Cable', level: 4, size: 'half', seconds: 16, stateful: true,
    options: fixed(...SOCKETS),
    order: (name, value) => `Plug the ${name} into the ${value}`
  },
  guarded: {
    label: 'Big Red Switch', level: 4, after: 'toggle', size: 'half', seconds: 16, stateful: true,
    options: fixed('ON', 'OFF'),
    order: (name, value) => `Switch ${value} the ${name}`
  },
  swat: {
    label: 'Circuits', level: 5, size: 'half', seconds: 17,
    options: fixed('SWATTED'),
    order: name => `Get the bug out of the ${name}`
  },
  scrub: {
    label: 'Porthole', level: 3, size: 'half', seconds: 16,
    options: fixed('CLEAN'),
    order: name => `Wipe the ${name}`
  },
  charge: {
    label: 'Battery', level: 5, size: 'half', seconds: 17,
    options: fixed(...CHARGES),
    order: (name, value) => `Charge the ${name} to ${value}`
  }
}

export const KIND_LIST = Object.keys(KINDS) as Kind[]

export const fits = (kind: Kind, rows: number) => rows >= (KINDS[kind].minRows ?? 0)

/** How many of a panel's half-row cells it takes. */
export const cellsFor = (kind: Kind, rows: number) => {
  const {size} = KINDS[kind]
  return size === 'half' ? 1 : size === 'block' && rows > 2 ? 4 : 2
}

export const deal = (kind: Kind, practice: number, random: Random): Deal => {
  const {options: offer, digits, stateful} = KINDS[kind]
  const options = offer(random, practice)
  return {options, digits: digits?.(practice) ?? 0, state: stateful ? pick(options, random) : ''}
}

/** A value to ask a control for: never the one it's already at. */
export const ask = (kind: Kind, {options, digits, state}: Deal, random: Random) => {
  const {stateful, target} = KINDS[kind]
  return target
    ? target(random, digits)
    : pick(options.filter(option => !stateful || option !== state), random)
}

/** Seconds allowed for an order, before scaling by level. */
export const secondsFor = (kind: Kind, digits: number) => {
  const {seconds, secondsPerDigit = 0} = KINDS[kind]
  return seconds + secondsPerDigit * Math.max(0, digits - FEWEST_DIGITS)
}

/** What a gauge measures, and so what moves it. In each pair, one player has each. */
export type GaugeStyle = 'wheel' | 'helm' | 'throttle' | 'valve'
/** The drill for each. */
export const GAUGE_TOPICS = {
  wheel: 'gauges', helm: 'helm', throttle: 'throttle', valve: 'valves'
} as const satisfies Record<GaugeStyle, string>

/** Things to learn that aren't controls dealt to a panel. */
export type Feature = (typeof GAUGE_TOPICS)[GaugeStyle] | 'keys'
/** Anything that gets a drill. */
export type Topic = Kind | Feature
