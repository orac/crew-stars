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
  'BRIBE', 'INVERT', 'SUBMERGE', 'RATTLE', 'SALUTE', 'UNPLUG', 'GREASE', 'SCOLD', 'SPIN', 'DRAIN',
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
  /** What the one in its drill is called. */
  label: string
  /** How to work it. Only the drill says so, as on a panel it reads like an order. */
  hint: string
  /** Level that introduces it. No more than two things, features included, should share one. */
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
    label: 'Buttons', level: 1, seconds: 13,
    hint: 'Tap the button with that verb on it.',
    options: random => shuffle(VERBS, random).slice(0, VERBS_PER_PANEL),
    order: (name, value) => `${value} the ${name}`
  },
  toggle: {
    label: 'Lights', level: 2, seconds: 14, stateful: true,
    hint: 'Flick the switch up or down.',
    options: fixed('ON', 'OFF'),
    order: (name, value) => `Switch ${value} the ${name}`
  },
  slider: {
    label: 'Fader', level: 1, seconds: 14, stateful: true,
    hint: 'Drag the knob along.',
    options: fixed('0', '1', '2', '3', '4', '5'),
    order: (name, value) => `Slide the ${name} to ${value}`
  },
  dial: {
    label: 'Dial', level: 3, seconds: 15, stateful: true,
    hint: 'Drag it round.',
    options: fixed('1', '2', '3', '4', '5', '6', '7', '8'),
    order: (name, value) => `Turn the ${name} to ${value}`
  },
  keypad: {
    label: 'Keypad', level: 2, wide: true, seconds: 18,
    hint: 'Type the code. Tap the display if you need to start again.',
    options: fixed(),
    digits: level => Math.min(7, 3 + Math.max(0, Math.floor((level - 2) / 2))),
    secondsPerDigit: 2.5,
    target: (random, digits) =>
      Array.from({length: digits}, () => Math.floor(random() * 10)).join(''),
    order: (name, value) => `Enter ${[...value].join('-')} on the ${name}`
  },
  trace: {
    label: 'Sonar Screen', level: 3, wide: true, tall: true, seconds: 19,
    hint: 'Follow just that line with your finger.',
    options: random => shuffle(SHAPES, random).slice(0, 3),
    order: (name, value) => `Trace the ${value} on the ${name}`
  },
  lever: {
    label: 'Lever', level: 10, seconds: 14, stateful: true,
    hint: 'Drag it all the way.',
    options: fixed('UP', 'MIDDLE', 'DOWN'),
    order: (name, value) => `Throw the ${name} ${value}`
  },
  pump: {
    label: 'Bilge Pump', level: 4, seconds: 15, gradual: true,
    hint: 'Tap it that many times, then stop.',
    options: fixed('3', '4', '5', '6', '7'),
    order: (name, value) => `Pump the ${name} ${value} times`
  },
  notes: {
    label: 'Keyboard', level: 5, wide: true, seconds: 18, gradual: true,
    hint: 'Play the notes in order.',
    options: fixed(),
    target: random => shuffle(NOTES, random).slice(0, MELODY_LENGTH).join(''),
    order: (name, value) => `Play ${[...value].join('–')} on the ${name}`
  },
  trackball: {
    label: 'Trackball', level: 4, seconds: 17, stateful: true,
    hint: 'Roll the ball until that mark is in the middle.',
    options: fixed(...MARKS),
    order: (name, value) => `Roll the ${name} to the ${value}`
  },
  gearstick: {
    label: 'Gearstick', level: 6, seconds: 16, stateful: true,
    hint: 'Drag the stick along the track.',
    options: fixed(...GEARS),
    order: (name, value) => `Shift the ${name} into ${value}`
  },
  crank: {
    label: 'Winch', level: 8, seconds: 17, gradual: true,
    hint: 'Wind the handle round and round.',
    options: fixed('2', '3', '4', '5'),
    order: (name, value) => `Crank the ${name} ${value} turns`
  },
  safe: {
    label: 'Safe', level: 7,
    wide: true, seconds: 24,
    hint: 'Turn to the first number, back the other way to the next, and so on. Let go on the last.',
    options: fixed(),
    digits: level => Math.min(6, 3 + Math.max(0, Math.floor((level - 7) / 2))),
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
    label: 'Cable', level: 9, seconds: 16, stateful: true,
    hint: 'Drag the plug to that socket.',
    options: fixed(...SOCKETS),
    order: (name, value) => `Plug the ${name} into the ${value}`
  },
  guarded: {
    label: 'Big Red Switch', level: 7, seconds: 16, stateful: true,
    hint: 'Flick the cover up first, then the switch.',
    options: fixed('ON', 'OFF'),
    order: (name, value) => `Switch ${value} the ${name}`
  },
  swat: {
    label: 'Circuits', level: 10, seconds: 17,
    hint: 'Tap the bug three times. It won’t keep still.',
    options: fixed('SWATTED'),
    order: name => `Get the bug out of the ${name}`
  },
  scrub: {
    label: 'Porthole', level: 6, seconds: 16,
    hint: 'Rub it with your finger until it’s clean.',
    options: fixed('CLEAN'),
    order: name => `Scrub the ${name} clean`
  },
  charge: {
    label: 'Battery', level: 11, seconds: 17,
    hint: 'Hold the button down, and let go when it reaches that zone.',
    options: fixed(...CHARGES),
    order: (name, value) => `Charge the ${name} to ${value}`
  }
}

export const KIND_LIST = Object.keys(KINDS) as Kind[]

/** Things to learn that aren't controls dealt to a panel. */
export type Feature = 'gauges' | 'valves' | 'keys'
/** Anything that gets a drill. */
export type Topic = Kind | Feature
