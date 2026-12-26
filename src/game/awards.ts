// Between levels, anyone who stood out gets a citation, deserved or otherwise.
// At the bitter end, as many as possible get one, for the whole voyage.
import {pick, shuffle, type Random} from './random.ts'

/** `ids` are of those it's for, however the giver tells people apart. */
export type Award<Id = string> = {title: string; who: string; why: string; ids: Id[]}

/** What matters about an order, in deciding who did well by it. */
export type Job<Id = string> = {holder: Id; owner: Id; control: {name: string}; allowed: number; elapsed: number}

type Tally = {done: number; missed: number; share: number; lastMissed: string; best: {name: string; seconds: number} | null}
const newTally = (): Tally => ({done: 0, missed: 0, share: 0, lastMissed: '', best: null})

type Person = {
  /** Orders they had to shout, and orders for controls on their panel. */
  shouting: Tally
  pressing: Tally
  strays: number
}
type Pair<Id> = {players: [Id, Id]; time: number; total: number}
type KeyPair<Id> = {players: [Id, Id]; done: number; failed: number}
/** Who did what. Plain data, to pass between phones. */
export type RecordData<Id = string> = {people: [Id, Person][]; gauges: Pair<Id>[]; keyPairs: KeyPair<Id>[]}

export const emptyRecord = <Id = string>(): RecordData<Id> => ({people: [], gauges: [], keyPairs: []})

/** Reads and writes a record where it lies, without copying it. */
export const createRecord = <Id = string>(data: RecordData<Id> = emptyRecord<Id>()) => {
  const {people, gauges, keyPairs} = data

  const find = (id: Id) => people.find(([other]) => other === id)?.[1]
  const person = (id: Id) => {
    let entry = find(id)
    if (!entry) people.push([id, (entry = {shouting: newTally(), pressing: newTally(), strays: 0})])
    return entry
  }
  /** The two people an order depends on; just the one if it was their own control. */
  const tallies = ({holder, owner}: Job<Id>) =>
    holder === owner
      ? [person(owner).pressing]
      : [person(holder).shouting, person(owner).pressing]

  return {
    people,
    gauges,
    keyPairs,
    /** How many orders someone shouted, and carried out, successfully. */
    totals: (id: Id) => ({
      shouted: find(id)?.shouting.done ?? 0,
      handled: find(id)?.pressing.done ?? 0
    }),
    done(job: Job<Id>) {
      for (const tally of tallies(job)) {
        tally.done++
        tally.share += job.elapsed / job.allowed
        if (!tally.best || job.elapsed < tally.best.seconds) {
          tally.best = {name: job.control.name, seconds: job.elapsed}
        }
      }
    },
    missed(job: Job<Id>) {
      for (const tally of tallies(job)) {
        tally.missed++
        tally.lastMissed = job.control.name
      }
    },
    stray: (id: Id) => void person(id).strays++,
    gauge(watcher: Id, nudger: Id, quality: number, dt: number) {
      let pair = gauges.find(({players}) => players[0] === watcher && players[1] === nudger)
      if (!pair) gauges.push((pair = {players: [watcher, nudger], time: 0, total: 0}))
      pair.time += dt
      pair.total += quality * dt
    },
    keys(players: [Id, Id], together: boolean) {
      let pair = keyPairs.find(pair => players.every(id => pair.players.includes(id)))
      if (!pair) keyPairs.push((pair = {players: [...players], done: 0, failed: 0}))
      together ? pair.done++ : pair.failed++
    }
  }
}

export type CrewRecord<Id = string> = ReturnType<typeof createRecord<Id>>

/** One lucky press isn't a talent, nor one slip a scandal. */
const ENOUGH = 3

const share = ({done, share}: Tally) => share / done
const missRate = ({done, missed}: Tally) => missed / (done + missed)
const isGood = (tally: Tally) => tally.done >= ENOUGH && !tally.missed && share(tally) <= 0.42
const isBad = (tally: Tally) => tally.missed >= 2 && missRate(tally) >= 0.4
const isLate = (tally: Tally) => tally.done >= ENOUGH && !tally.missed && share(tally) >= 0.65
const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`
const seconds = ({best}: Tally) => Math.max(0.1, best!.seconds).toFixed(1)

type Needle = Pick<Pair<never>, 'time' | 'total'>
type Turns = Pick<KeyPair<never>, 'done' | 'failed'>
const quality = ({time, total}: Needle) => total / time

/** Everyone, or every pair, that an award might go to. */
type Among<T> = <Id>(record: RecordData<Id>) => [Id[], T][]
const people: Among<Person> = ({people}) => people.map(([id, person]) => [[id], person])
// The two are never the same: the host pairs off different seats.
const gaugePairs: Among<Needle> = ({gauges}) => gauges.map(pair => [pair.players, pair])
const keyPairsOf: Among<Turns> = ({keyPairs}) => keyPairs.map(pair => [pair.players, pair])

/**
 * One thing to be won. With a `score`, only whoever scores most is nominated, or
 * the first of them; without one, all who qualify are.
 */
const award = <T>(
  titles: string[],
  among: Among<T>,
  qualifies: (of: T) => unknown,
  why: (of: T) => string,
  score?: (of: T) => number
) => ({
  titles,
  nominees: <Id>(record: RecordData<Id>) => {
    const found = among(record).filter(([, of]) => qualifies(of))
    if (score) found.sort(([, a], [, b]) => score(b) - score(a)).splice(1)
    return found.map(([ids, of]) => ({ids, why: why(of)}))
  }
})

type Ceremony = {
  praise: ReturnType<typeof award>[]
  blame: ReturnType<typeof award>[]
  most: number
  blameFirst?: boolean
  /** Whether an award that nobody can win still takes its turn, which affects the order of the rest. */
  unwonTakeTurns?: boolean
}

/** Mixes praise with blame, and spreads them around, no more than one to each person. */
const ceremony = ({praise, blame, most, blameFirst, unwonTakeTurns}: Ceremony) => <Id>(
  record: CrewRecord<Id>,
  nameOf: (id: Id) => string,
  random: Random
): Award<Id>[] => {
  const turns = (awards: Ceremony['praise']) => shuffle(awards.flatMap(({titles, nominees}) => {
    const found = nominees<Id>(record).map(nominee => ({titles, ...nominee}))
    return unwonTakeTurns && !found.length ? [null] : found
  }), random)
  const [good, bad] = [turns(praise), turns(blame)]
  const [first, second] = blameFirst ? [bad, good] : [good, bad]
  const queue: typeof good = []
  while (first.length || second.length) queue.push(...first.splice(0, 1), ...second.splice(0, 1))

  const honoured = new Set<Id>()
  const given: Award<Id>[] = []
  for (const nominee of queue) {
    if (given.length === most) break
    if (!nominee || nominee.ids.some(id => honoured.has(id))) continue
    const {titles, ids, why} = nominee
    ids.forEach(id => honoured.add(id))
    given.push({title: pick(titles, random), who: ids.map(nameOf).join(' & '), why, ids})
  }
  return given
}

/** For a level just cleared. */
export const giveAwards = ceremony({
  most: 3,
  praise: [
    award(['The Golden Foghorn', 'Voice of the Deep', 'Royal Shakespeare Company Audition Slip'],
      people, p => isGood(p.shouting),
      ({shouting}) => `${shouting.done} orders shouted, ${shouting.done} obeyed at once. Passing whales have complained.`,
      p => -share(p.shouting)),
    award(['Fastest Fingers in the Fleet', 'The Quicksilver Thumb', 'Commendation for Suspicious Competence'],
      people, p => isGood(p.pressing),
      ({pressing}) => `Never missed, and dealt with the ${pressing.best!.name} in ${seconds(pressing)} seconds.`,
      p => -share(p.pressing)),
    award(['The Steady Hands Trophy', 'Joint Chiefs of Vibes'],
      gaugePairs, pair => pair.time >= 10 && quality(pair) >= 0.55,
      () => 'Kept the needle right where the engineers like it.'),
    award(['The Synchronised Swimming Gold'],
      keyPairsOf, ({done, failed}) => done && !failed,
      () => 'Turned their keys as one, first time.')
  ],
  blame: [
    award(['Order of the Inaudible Mumble', 'The Whispering Clam Prize', 'Lifetime Achievement in Thinking It Really Loudly'],
      people, p => isBad(p.shouting),
      ({shouting}) => `${shouting.missed} orders went unheeded. The ${shouting.lastMissed} never knew you cared.`,
      p => missRate(p.shouting)),
    award(['Medal for Selective Hearing', 'The Out-of-Office Starfish', 'Distinguished Service to Absolutely Nobody'],
      people, p => isBad(p.pressing),
      ({pressing}) => `Ignored ${pressing.missed} pleas for help, leaving the ${pressing.lastMissed} to its fate.`,
      p => missRate(p.pressing)),
    award(['The Nick of Time Cup', 'Certificate of Unbearable Suspense'],
      people, p => isLate(p.pressing),
      ({pressing}) => `Did all ${pressing.done} jobs, each at the last possible moment.`, p => share(p.pressing)),
    award(['The Percussive Maintenance Ribbon', 'Grand Prix for Pressing Things', 'Honorary Cat on a Keyboard'],
      people, p => p.strays >= 6 && p.strays > p.pressing.done,
      ({strays}) => `Operated ${strays} controls that nobody had asked for.`, p => p.strays),
    award(['The Wobbly Needle', 'Co-Directors of Entropy'],
      gaugePairs, pair => pair.time >= 10 && quality(pair) < 0,
      () => 'Between them, steered the submarine upwards.'),
    award(['Two Left Hands, Jointly Held', 'The Awkward Handshake'],
      keyPairsOf, ({failed}) => failed >= 2,
      ({failed}) => `Turned their keys at different times. ${failed} times.`)
  ]
})

/**
 * For the whole game. Unlike a level's, these always find somebody. Each goes to
 * whoever deserves it most, or not at all: an award for the second most orders
 * would be a lie.
 */
export const giveHonours = ceremony({
  most: 5,
  blameFirst: true,
  unwonTakeTurns: true,
  praise: [
    award(['The Barnacle Medal for Actually Doing Things', 'Hardest-Working Hands in the Wreckage'],
      people, p => p.pressing.done >= 3,
      p => `Dealt with ${plural(p.pressing.done, 'order')} over the whole voyage. It wasn’t enough.`,
      p => p.pressing.done),
    award(['The Lost-at-Sea Foghorn', 'Last Voice Heard on the Black Box'],
      people, p => p.shouting.done >= 3,
      p => `Got ${plural(p.shouting.done, 'order')} obeyed by sheer volume.`, p => p.shouting.done),
    award(['The Greased Eel', 'Fastest Reflexes on the Seabed'],
      people, p => p.pressing.done >= 3,
      ({pressing}) => `Once dealt with the ${pressing.best!.name} in ${seconds(pressing)} seconds. Nobody can take that away.`,
      p => -p.pressing.best!.seconds),
    award(['Joint Keepers of the Needle'],
      gaugePairs, pair => pair.time >= 20 && quality(pair) > 0.4,
      () => 'Whatever sank us, it wasn’t their gauge.', quality),
    award(['Two Souls, One Key'],
      keyPairsOf, ({done, failed}) => done > failed,
      ({done}) => `Turned their keys together ${plural(done, 'time')}. Have they considered figure skating?`,
      ({done}) => done)
  ],
  blame: [
    award(['Chief Suspect', 'The Anchor Award for Dragging Us Down'],
      people, p => p.pressing.missed >= 2,
      p => `${plural(p.pressing.missed, 'order')} fell on deaf ears. The last was for the ${p.pressing.lastMissed}.`,
      p => p.pressing.missed),
    award(['The Message in a Bottle', 'Posthumous Prize for Being Ignored'],
      people, p => p.shouting.missed >= 2,
      p => `Warned everyone about the ${p.shouting.lastMissed}. ${plural(p.shouting.missed, 'order')} went unanswered in all.`,
      p => p.shouting.missed),
    award(['Minister for Pressing Everything', 'The Octopus Award for Excess Arms'],
      people, p => p.strays >= 6,
      p => `Used the wrong control ${p.strays} times. One of them was probably the plug.`, p => p.strays),
    award(['The Slowest Heartbeat', 'Grand Master of Leaving It Late'],
      people, p => p.pressing.done >= 5 && share(p.pressing) > 0.5,
      p => `Used up ${Math.round(share(p.pressing) * 100)}% of the time available, on average, to savour it.`,
      p => share(p.pressing)),
    award(['Joint Suspects in the Matter of the Gauge'],
      gaugePairs, pair => pair.time >= 20 && quality(pair) < 0.1,
      () => 'The needle never knew a moment’s peace.', pair => -quality(pair)),
    award(['The Broken Metronome, Shared'],
      keyPairsOf, ({done, failed}) => failed > done,
      ({failed}) => `Failed to turn two keys at once, ${plural(failed, 'time')}.`, ({failed}) => failed)
  ]
})
