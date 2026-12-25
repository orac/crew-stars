import {shuffle, type GaugeStyle, type Random} from './kinds.ts'

// Within a level no first word or second word is ever reused, so half-hearing
// a name is still enough to find the control.
const FIRST = [
  'Flux', 'Glitter', 'Quantum', 'Sidechain', 'Velvet', 'Plasma', 'Turbo', 'Disco',
  'Granular', 'Tidal', 'Sassy', 'Gamma', 'Wobble', 'Coral', 'Analogue', 'Fermented',
  'Hyper', 'Moist', 'Polyphonic', 'Rogue', 'Sequin', 'Tentacle', 'Ultra', 'Vintage',
  'Whirly', 'Xenon', 'Zesty', 'Briny', 'Bionic', 'Crispy', 'Doppler', 'Euclidean',
  'Feral', 'Grumpy', 'Haunted', 'Inverse', 'Jazz', 'Karaoke', 'Lavender', 'Magnetic',
  'Neon', 'Nautical', 'Pickled', 'Recursive', 'Spicy', 'Thermal', 'Unlicensed', 'Vortex'
]
const SECOND = [
  'Manifold', 'Whisk', 'Capacitor', 'Trousers', 'Oscillator', 'Funnel', 'Gasket', 'Kettle',
  'Limiter', 'Sprocket', 'Antenna', 'Bagpipe', 'Compressor', 'Doily', 'Exhaust', 'Flange',
  'Gizmo', 'Hatch', 'Injector', 'Juicer', 'Kazoo', 'Lattice', 'Mixer', 'Nozzle',
  'Oven', 'Piston', 'Reverb', 'Spanner', 'Turbine', 'Umbrella', 'Valve', 'Snorkel',
  'Anchor', 'Accordion', 'Bellows', 'Chandelier', 'Decoupler', 'Engine', 'Filter', 'Gimbal',
  'Hairdryer', 'Inverter', 'Jukebox', 'Knocker', 'Lunchbox', 'Modulator', 'Noodle', 'Thruster'
]
// For panels of action buttons: PRIME the Engines, FLATTER the Torpedoes.
const OBJECTS = [
  'Engines', 'Boilers', 'Airlock', 'Torpedoes', 'Cargo Bay', 'Life Support', 'Autopilot',
  'Tea Urn', 'Mirror Ball', 'Sonar', 'Escape Pods', 'Fuel Rods', 'Mainframe', 'Hot Tub',
  'Subwoofers', 'Ballast Tanks', 'Android', 'Stabilisers', 'Kraken Alarm', 'Moon Pool', 'Radiators',
  'Bilge', 'Diving Bell', 'Drum Machine', 'Greenhouse', 'Periscope', 'Black Box', 'Squid Cannon',
  'Smoke Machine', 'Wind Chimes', 'Sick Bay', 'Propellers'
]
const GAUGES: Record<GaugeStyle, string[]> = {
  wheel: [
    'Reactor Mood', 'Core Sass', 'Soup Temperature', 'Squid Proximity', 'Bass Level',
    'Existential Dread', 'Oxygen Sparkle'
  ],
  valve: ['Hull Pressure', 'Internal Pressure', 'Ballast Pressure'],
  throttle: ['Forward Velocity', 'Propeller Velocity', 'Terminal Velocity'],
  // There's only one way to be going, so only ever one of these.
  helm: ['Heading']
}

export const controlNames = (count: number, random: Random): string[] => {
  const first = shuffle(FIRST, random)
  const second = shuffle(SECOND, random)
  // Beyond 48 controls, words repeat but the pairings stay unique.
  return Array.from({length: count}, (_, i) => {
    const lap = Math.floor(i / FIRST.length)
    return `${first[i % FIRST.length]} ${second[(i + lap) % SECOND.length]}`
  })
}

export const objectNames = (count: number, random: Random): string[] => {
  const names = shuffle(OBJECTS, random)
  return Array.from({length: count}, (_, i) => {
    const lap = Math.floor(i / names.length)
    return names[i % names.length] + (lap ? ` ${lap + 1}` : '')
  })
}

/** Gauges for a level, going round the styles in the order given. */
export const chooseGauges = (count: number, styles: GaugeStyle[], random: Random) => {
  const pools = styles.map(style => shuffle(GAUGES[style], random).map(name => ({style, name})))
  const longest = Math.max(0, ...pools.map(({length}) => length))
  return Array.from({length: longest}, (_, i) => pools.flatMap(pool => pool[i] ?? [])).flat().slice(0, count)
}
