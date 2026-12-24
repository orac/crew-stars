// Between levels, anyone who stood out gets a citation, deserved or otherwise.
import {pick, shuffle, type Random} from './kinds.ts'
import type {Order} from './host.ts'

export type Award = {title: string; who: string; why: string}

type Tally = {done: number; missed: number; share: number; lastMissed: string; best: {name: string; seconds: number} | null}
const newTally = (): Tally => ({done: 0, missed: 0, share: 0, lastMissed: '', best: null})

type Person = {
  /** Orders they had to shout, and orders for controls on their panel. */
  shouting: Tally
  pressing: Tally
  strays: number
}
type Pair = {players: [string, string]; time: number; total: number}
type KeyPair = {players: [string, string]; done: number; failed: number}
/** Plain data, to pass between phones. */
export type SavedRecord = {people: [string, Person][]; gauges: Pair[]; keyPairs: KeyPair[]}

const gaugeId = (players: string[]) => players.join('/')
const keysId = (players: string[]) => [...players].sort().join('/')

export const createRecord = (saved?: SavedRecord) => {
  const people = new Map(saved?.people)
  const gauges = new Map(saved?.gauges.map(pair => [gaugeId(pair.players), pair]))
  const keys = new Map(saved?.keyPairs.map(pair => [keysId(pair.players), pair]))

  const person = (id: string) => {
    let entry = people.get(id)
    if (!entry) people.set(id, (entry = {shouting: newTally(), pressing: newTally(), strays: 0}))
    return entry
  }
  /** The two people an order depends on; just the one if it was their own control. */
  const tallies = ({holder, owner}: Order) =>
    holder === owner
      ? [person(owner).pressing]
      : [person(holder).shouting, person(owner).pressing]

  return {
    people,
    gauges,
    keyPairs: keys,
    save: (): SavedRecord => ({
      people: [...people], gauges: [...gauges.values()], keyPairs: [...keys.values()]
    }),
    done(order: Order) {
      for (const tally of tallies(order)) {
        tally.done++
        tally.share += order.elapsed / order.allowed
        if (!tally.best || order.elapsed < tally.best.seconds) {
          tally.best = {name: order.control.name, seconds: order.elapsed}
        }
      }
    },
    missed(order: Order) {
      for (const tally of tallies(order)) {
        tally.missed++
        tally.lastMissed = order.control.name
      }
    },
    stray: (id: string) => void person(id).strays++,
    gauge(watcher: string, nudger: string, quality: number, dt: number) {
      const id = gaugeId([watcher, nudger])
      const pair = gauges.get(id) ?? {players: [watcher, nudger], time: 0, total: 0}
      pair.time += dt
      pair.total += quality * dt
      gauges.set(id, pair)
    },
    keys(players: [string, string], together: boolean) {
      const id = keysId(players)
      const pair = keys.get(id) ?? {players, done: 0, failed: 0}
      together ? pair.done++ : pair.failed++
      keys.set(id, pair)
    }
  }
}

export type CrewRecord = ReturnType<typeof createRecord>

const MAX_AWARDS = 3
/** One lucky press isn't a talent, nor one slip a scandal. */
const ENOUGH = 3

const share = ({done, share}: Tally) => share / done
const missRate = ({done, missed}: Tally) => missed / (done + missed)
const isGood = (tally: Tally) => tally.done >= ENOUGH && !tally.missed && share(tally) <= 0.42
const isBad = (tally: Tally) => tally.missed >= 2 && missRate(tally) >= 0.4
const isLate = (tally: Tally) => tally.done >= ENOUGH && !tally.missed && share(tally) >= 0.65

const TITLES = {
  goodShout: ['The Golden Foghorn', 'Voice of the Deep', 'Royal Shakespeare Company Audition Slip'],
  badShout: ['Order of the Inaudible Mumble', 'The Whispering Clam Prize', 'Lifetime Achievement in Thinking It Really Loudly'],
  goodPress: ['Fastest Fingers in the Fleet', 'The Quicksilver Thumb', 'Commendation for Suspicious Competence'],
  badPress: ['Medal for Selective Hearing', 'The Out-of-Office Starfish', 'Distinguished Service to Absolutely Nobody'],
  late: ['The Nick of Time Cup', 'Certificate of Unbearable Suspense'],
  stray: ['The Percussive Maintenance Ribbon', 'Grand Prix for Pressing Things', 'Honorary Cat on a Keyboard'],
  goodGauge: ['The Steady Hands Trophy', 'Joint Chiefs of Vibes'],
  badGauge: ['The Wobbly Needle', 'Co-Directors of Entropy'],
  goodKeys: ['The Synchronised Swimming Gold'],
  badKeys: ['Two Left Hands, Jointly Held', 'The Awkward Handshake']
}

export const giveAwards = (
  {people, gauges, keyPairs}: CrewRecord,
  nameOf: (id: string) => string,
  random: Random
): Award[] => {
  type Nominee = {ids: string[]; award: keyof typeof TITLES; why: string}
  const good: Nominee[] = []
  const bad: Nominee[] = []

  /** Nominates whoever is most extreme among those who qualify. */
  const nominate = (
    list: Nominee[],
    award: keyof typeof TITLES,
    qualifies: (person: Person) => boolean,
    score: (person: Person) => number,
    why: (person: Person) => string
  ) => {
    const [top] = [...people]
      .filter(([, person]) => qualifies(person))
      .sort(([, a], [, b]) => score(b) - score(a))
    if (top) list.push({ids: [top[0]], award, why: why(top[1])})
  }

  nominate(good, 'goodShout', p => isGood(p.shouting), p => -share(p.shouting), ({shouting}) =>
    `${shouting.done} orders shouted, ${shouting.done} obeyed at once. Passing whales have complained.`)
  nominate(good, 'goodPress', p => isGood(p.pressing), p => -share(p.pressing), ({pressing}) =>
    `Never missed, and dealt with the ${pressing.best!.name} in ${Math.max(0.1, pressing.best!.seconds).toFixed(1)} seconds.`)
  nominate(bad, 'badShout', p => isBad(p.shouting), p => missRate(p.shouting), ({shouting}) =>
    `${shouting.missed} orders went unheeded. The ${shouting.lastMissed} never knew you cared.`)
  nominate(bad, 'badPress', p => isBad(p.pressing), p => missRate(p.pressing), ({pressing}) =>
    `Ignored ${pressing.missed} pleas for help, leaving the ${pressing.lastMissed} to its fate.`)
  nominate(bad, 'late', p => isLate(p.pressing), p => share(p.pressing), ({pressing}) =>
    `Did all ${pressing.done} jobs, each at the last possible moment.`)
  nominate(bad, 'stray', p => p.strays >= 6 && p.strays > p.pressing.done, p => p.strays, ({strays}) =>
    `Operated ${strays} controls that nobody had asked for.`)

  for (const {players, time, total} of gauges.values()) {
    if (time < 10 || players[0] === players[1]) continue
    const quality = total / time
    if (quality >= 0.55) {
      good.push({ids: players, award: 'goodGauge', why: 'Kept the needle right where the engineers like it.'})
    } else if (quality < 0) {
      bad.push({ids: players, award: 'badGauge', why: 'Between them, steered the submarine upwards.'})
    }
  }
  for (const {players, done, failed} of keyPairs.values()) {
    if (done && !failed) {
      good.push({ids: players, award: 'goodKeys', why: 'Turned their keys as one, first time.'})
    } else if (failed >= 2) {
      bad.push({ids: players, award: 'badKeys', why: `Turned their keys at different times. ${failed} times.`})
    }
  }

  // Mix praise with ridicule, and spread it around.
  const [praise, ridicule] = [shuffle(good, random), shuffle(bad, random)]
  const queue: Nominee[] = []
  while (praise.length || ridicule.length) {
    queue.push(...praise.splice(0, 1), ...ridicule.splice(0, 1))
  }
  const honoured = new Set<string>()
  const awards: Award[] = []
  for (const {ids, award, why} of queue) {
    if (awards.length === MAX_AWARDS || ids.some(id => honoured.has(id))) continue
    ids.forEach(id => honoured.add(id))
    awards.push({title: pick(TITLES[award], random), who: ids.map(nameOf).join(' & '), why})
  }
  return awards
}
