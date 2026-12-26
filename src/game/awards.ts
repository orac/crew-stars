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

export const giveAwards = <Id>(
  {people, gauges, keyPairs}: CrewRecord<Id>,
  nameOf: (id: Id) => string,
  random: Random
): Award<Id>[] => {
  type Nominee = {ids: Id[]; award: keyof typeof TITLES; why: string}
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

  for (const {players, time, total} of gauges) {
    if (time < 10 || players[0] === players[1]) continue
    const quality = total / time
    if (quality >= 0.55) {
      good.push({ids: players, award: 'goodGauge', why: 'Kept the needle right where the engineers like it.'})
    } else if (quality < 0) {
      bad.push({ids: players, award: 'badGauge', why: 'Between them, steered the submarine upwards.'})
    }
  }
  for (const {players, done, failed} of keyPairs) {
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
  const honoured = new Set<Id>()
  const awards: Award<Id>[] = []
  for (const {ids, award, why} of queue) {
    if (awards.length === MAX_AWARDS || ids.some(id => honoured.has(id))) continue
    ids.forEach(id => honoured.add(id))
    awards.push({title: pick(TITLES[award], random), who: ids.map(nameOf).join(' & '), why, ids})
  }
  return awards
}

const HONOURS = {
  workhorse: ['The Barnacle Medal for Actually Doing Things', 'Hardest-Working Hands in the Wreckage'],
  loudest: ['The Lost-at-Sea Foghorn', 'Last Voice Heard on the Black Box'],
  quickest: ['The Greased Eel', 'Fastest Reflexes on the Seabed'],
  deaf: ['Chief Suspect', 'The Anchor Award for Dragging Us Down'],
  unheeded: ['The Message in a Bottle', 'Posthumous Prize for Being Ignored'],
  stray: ['Minister for Pressing Everything', 'The Octopus Award for Excess Arms'],
  late: ['The Slowest Heartbeat', 'Grand Master of Leaving It Late'],
  steady: ['Joint Keepers of the Needle'],
  wobbly: ['Joint Suspects in the Matter of the Gauge'],
  inSync: ['Two Souls, One Key'],
  outOfSync: ['The Broken Metronome, Shared']
}
const MAX_HONOURS = 5

/** Awards for the whole game. Unlike a level's, these always find somebody. */
export const giveHonours = <Id>(
  {people, gauges, keyPairs}: CrewRecord<Id>,
  nameOf: (id: Id) => string,
  random: Random
): Award<Id>[] => {
  type Honour = {award: keyof typeof HONOURS; nominees: {ids: Id[]; score: number; why: string}[]}
  const plural = (n: number, thing: string) => `${n} ${thing}${n === 1 ? '' : 's'}`
  const each = (
    award: keyof typeof HONOURS,
    qualifies: (person: Person) => unknown,
    score: (person: Person) => number,
    why: (person: Person) => string
  ): Honour => ({
    award,
    nominees: [...people]
      .filter(([, person]) => qualifies(person))
      .map(([id, person]) => ({ids: [id], score: score(person), why: why(person)}))
  })
  const steady = gauges.filter(({time, players}) => time >= 20 && players[0] !== players[1])
  const quality = ({total, time}: Pair<Id>) => total / time

  const praise: Honour[] = [
    each('workhorse', p => p.pressing.done >= 3, p => p.pressing.done, p =>
      `Dealt with ${plural(p.pressing.done, 'order')} over the whole voyage. It wasn’t enough.`),
    each('loudest', p => p.shouting.done >= 3, p => p.shouting.done, p =>
      `Got ${plural(p.shouting.done, 'order')} obeyed by sheer volume.`),
    each('quickest', p => p.pressing.done >= 3, p => -p.pressing.best!.seconds, p =>
      `Once dealt with the ${p.pressing.best!.name} in ${Math.max(0.1, p.pressing.best!.seconds).toFixed(1)} seconds. Nobody can take that away.`),
    {award: 'steady', nominees: steady.filter(pair => quality(pair) > 0.4).map(pair => ({
      ids: pair.players, score: quality(pair), why: 'Whatever sank us, it wasn’t their gauge.'
    }))},
    {award: 'inSync', nominees: keyPairs.filter(({done, failed}) => done > failed).map(pair => ({
      ids: pair.players, score: pair.done, why: `Turned their keys together ${plural(pair.done, 'time')}. Have they considered figure skating?`
    }))}
  ]
  const blame: Honour[] = [
    each('deaf', p => p.pressing.missed >= 2, p => p.pressing.missed, p =>
      `${plural(p.pressing.missed, 'order')} fell on deaf ears. The last was for the ${p.pressing.lastMissed}.`),
    each('unheeded', p => p.shouting.missed >= 2, p => p.shouting.missed, p =>
      `Warned everyone about the ${p.shouting.lastMissed}. ${plural(p.shouting.missed, 'order')} went unanswered in all.`),
    each('stray', p => p.strays >= 6, p => p.strays, p =>
      `Used the wrong control ${p.strays} times. One of them was probably the plug.`),
    each('late', p => p.pressing.done >= 5 && share(p.pressing) > 0.5, p => share(p.pressing), p =>
      `Used up ${Math.round(share(p.pressing) * 100)}% of the time available, on average, to savour it.`),
    {award: 'wobbly', nominees: steady.filter(pair => quality(pair) < 0.1).map(pair => ({
      ids: pair.players, score: -quality(pair), why: 'The needle never knew a moment’s peace.'
    }))},
    {award: 'outOfSync', nominees: keyPairs.filter(({done, failed}) => failed > done).map(pair => ({
      ids: pair.players, score: pair.failed, why: `Failed to turn two keys at once, ${plural(pair.failed, 'time')}.`
    }))}
  ]

  const queue: Honour[] = []
  const [good, bad] = [shuffle(praise, random), shuffle(blame, random)]
  while (good.length || bad.length) queue.push(...bad.splice(0, 1), ...good.splice(0, 1))
  const honoured = new Set<Id>()
  const awards: Award<Id>[] = []
  for (const {award, nominees} of queue) {
    if (awards.length === MAX_HONOURS) break
    // It goes to whoever deserves it most, or not at all: an award for the
    // second most orders would be a lie.
    const top = nominees.sort((a, b) => b.score - a.score)[0]
    if (!top || top.ids.some(id => honoured.has(id))) continue
    top.ids.forEach(id => honoured.add(id))
    awards.push({title: pick(HONOURS[award], random), who: top.ids.map(nameOf).join(' & '), why: top.why, ids: top.ids})
  }
  return awards
}
