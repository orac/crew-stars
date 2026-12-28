import {list} from './list.ts'
import {pick, sample, shuffle, type Random} from './random.ts'
import {GAUGES, type GaugeStyle} from './widgets/index.ts'
import controlFirst from './words/control-first.txt?raw'
import controlSecond from './words/control-second.txt?raw'
import objects from './words/objects.txt?raw'
import ranks from './words/ranks.txt?raw'
import surnames from './words/surnames.txt?raw'

// A control's name is either a pair of words (Haunted Kettle) or an object (Tea Urn).
// Within a level no first word, second word or object is ever reused, so
// half-hearing a name is still enough to find the control.
const FIRST = list(controlFirst)
const SECOND = list(controlSecond)
const OBJECTS = list(objects)
// For players who haven't named themselves: Captain Halibut, Ensign Kelp.
const RANKS = list(ranks)
const SURNAMES = list(surnames)

export const crewName = (random: Random) => `${pick(RANKS, random)} ${pick(SURNAMES, random)}`

export const controlNames = (count: number, random: Random): string[] => {
  // Every second word and object is as likely as any other, so the longer list is used more.
  const drawn = sample([
    ...SECOND.map(word => ({word, needsFirst: true})),
    ...OBJECTS.map(word => ({word, needsFirst: false}))
  ], count, random)
  const wordsOf = (paired: boolean) => drawn.filter(({needsFirst}) => needsFirst === paired).map(({word}) => word)
  const second = wordsOf(true)
  const objects = wordsOf(false)
  // Enough for them all, even if few need one, so that a seed plays the same game
  // whatever the lists' lengths.
  const first = sample(FIRST, count, random)
  // Once everything's been drawn, second words repeat but the pairings stay
  // unique: each lap of the second words is one further along the first.
  const pairs = Array.from({length: count - objects.length}, (_, i) => {
    const lap = Math.floor(i / second.length)
    const place = i % second.length
    return `${first[(place + lap) % first.length]} ${second[place]}`
  })
  return shuffle([...objects, ...pairs], random)
}

/** Gauges for a level, going round the styles in the order given. */
export const chooseGauges = (count: number, styles: GaugeStyle[], random: Random) => {
  const pools = styles.map(style => shuffle(GAUGES[style].names, random).map(name => ({style, name})))
  const longest = Math.max(0, ...pools.map(({length}) => length))
  return Array.from({length: longest}, (_, i) => pools.flatMap(pool => pool[i] ?? [])).flat().slice(0, count)
}
