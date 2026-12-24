import {shuffle, type Random} from './kinds.ts'

// Within a level no first word or second word is ever reused, so half-hearing
// a name is still enough to find the control.
const FIRST = [
  'Flux', 'Glitter', 'Quantum', 'Sidechain', 'Velvet', 'Plasma', 'Turbo', 'Disco',
  'Granular', 'Lunar', 'Sassy', 'Gamma', 'Wobble', 'Cosmic', 'Analogue', 'Fermented',
  'Hyper', 'Moist', 'Polyphonic', 'Rogue', 'Sequin', 'Tachyon', 'Ultra', 'Vintage',
  'Warp', 'Xenon', 'Zesty', 'Astral', 'Bionic', 'Crispy', 'Doppler', 'Euclidean',
  'Feral', 'Gravity', 'Haunted', 'Inverse', 'Jazz', 'Karaoke', 'Lavender', 'Magnetic',
  'Neon', 'Orbital', 'Pickled', 'Recursive', 'Spicy', 'Thermal', 'Unlicensed', 'Vortex'
]
const SECOND = [
  'Manifold', 'Whisk', 'Capacitor', 'Trousers', 'Oscillator', 'Funnel', 'Gasket', 'Kettle',
  'Limiter', 'Sprocket', 'Antenna', 'Bagpipe', 'Compressor', 'Doily', 'Exhaust', 'Flange',
  'Gizmo', 'Hatch', 'Injector', 'Juicer', 'Kazoo', 'Lattice', 'Mixer', 'Nozzle',
  'Oven', 'Piston', 'Reverb', 'Spanner', 'Turbine', 'Umbrella', 'Valve', 'Widget',
  'Yoke', 'Accordion', 'Bellows', 'Chandelier', 'Decoupler', 'Engine', 'Filter', 'Gimbal',
  'Hairdryer', 'Inverter', 'Jukebox', 'Knocker', 'Lunchbox', 'Modulator', 'Noodle', 'Thruster'
]
const GAUGES = [
  'Reactor Mood', 'Cabin Pressure', 'Core Sass', 'Soup Temperature', 'Shield Fizz',
  'Bass Level', 'Existential Dread', 'Oxygen Sparkle'
]

export const controlNames = (count: number, random: Random): string[] => {
  const first = shuffle(FIRST, random)
  const second = shuffle(SECOND, random)
  // Beyond 48 controls, words repeat but the pairings stay unique.
  return Array.from({length: count}, (_, i) => {
    const lap = Math.floor(i / FIRST.length)
    return `${first[i % FIRST.length]} ${second[(i + lap) % SECOND.length]}`
  })
}

export const gaugeNames = (count: number, random: Random): string[] =>
  shuffle(GAUGES, random).slice(0, count)
export const MAX_GAUGES = GAUGES.length
