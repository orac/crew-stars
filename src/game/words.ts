import {list} from './list.ts'
import {pick, shuffle, type Random} from './random.ts'
import {GAUGES, type GaugeStyle} from './widgets/index.ts'
import controlFirst from './words/control-first.txt?raw'
import controlSecond from './words/control-second.txt?raw'
import objects from './words/objects.txt?raw'
import ranks from './words/ranks.txt?raw'
import surnames from './words/surnames.txt?raw'

// Within a level no first word or second word is ever reused, so half-hearing
// a name is still enough to find the control.
const FIRST = list(controlFirst)
const SECOND = list(controlSecond)
// For panels of action buttons: PRIME the Engines, FLATTER the Torpedoes.
const OBJECTS = list(objects)
// For players who haven't named themselves: Captain Halibut, Ensign Kelp.
const RANKS = list(ranks)
const SURNAMES = list(surnames)

export const crewName = (random: Random) => `${pick(RANKS, random)} ${pick(SURNAMES, random)}`

export const controlNames = (count: number, random: Random): string[] => {
  const first = shuffle(FIRST, random)
  const second = shuffle(SECOND, random)
  // With more controls than words, the words repeat but the pairings stay
  // unique: each lap of the first words is one further along the second.
  return Array.from({length: count}, (_, i) => {
    const lap = Math.floor(i / first.length)
    const place = i % first.length
    return `${first[place]} ${second[(place + lap) % second.length]}`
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
  const pools = styles.map(style => shuffle(GAUGES[style].names, random).map(name => ({style, name})))
  const longest = Math.max(0, ...pools.map(({length}) => length))
  return Array.from({length: longest}, (_, i) => pools.flatMap(pool => pool[i] ?? [])).flat().slice(0, count)
}
