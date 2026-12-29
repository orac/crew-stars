// Deals a level: who does what, what's on each panel, and what's new to them.
// It changes nothing but the career's seats and its tallies of what's been dealt.
import {emptyRecord} from './awards.ts'
import {createIcons} from './icons.ts'
import {shuffle, type Random} from './random.ts'
import {has, takeSeat, rest, withTwins, type Career, type Gauge, type Level, type PlayerId, type Seat} from './state.ts'
import {TUNING} from './tuning.ts'
import {CONTROLS, GAUGE_STYLES, GAUGES, KIND_LIST, type Kind, type Topic} from './widgets/index.ts'
import {cellsFor, deal, fits} from './widgets/widget.ts'
import {chooseGauges, controlNames} from './words.ts'
import {placeZone} from './zone.ts'

const isNewcomer = (seat: Seat) => !has(seat, 'actions')
/** What they can be given. Not a dive key, which is only dealt along with somebody else's. */
const knownKinds = (seat: Seat) => KIND_LIST.filter(kind => kind !== 'key' && has(seat, kind))
const isSmall = (kind: Kind) => CONTROLS[kind].size === 'half'
/** Goes down both sides of a panel, and takes none of it up. */
const isBeside = (kind: Kind) => CONTROLS[kind].size === 'sides'
const cells = (kind: Kind, rows: number) => cellsFor(CONTROLS[kind], rows)
/** Knows enough to fill a panel, so there's room to learn about something other than controls. */
const isSeasoned = (seat: Seat) => knownKinds(seat).some(kind => !isSmall(kind) && !isBeside(kind))

/** Least dealt first, so that everything rotates. */
const byRarity = ({timesDealt}: Career, kinds: Kind[], random: Random) =>
  shuffle(kinds, random).sort((a, b) => (timesDealt[a] ?? 0) - (timesDealt[b] ?? 0))

/** The next kind of control for a player to learn, if there are any left. */
const chooseNewKind = (
  career: Career, seat: Seat, number: number, rows: number, random: Random, chosen: Kind[]
): Kind | undefined => {
  const choices = byRarity(career, KIND_LIST.filter(kind => {
    const {level: from, after} = CONTROLS[kind]
    return kind !== 'actions' && kind !== 'key' && !withTwins(chosen).includes(kind) && !has(seat, kind) &&
      from <= number && (!after || has(seat, after)) && fits(CONTROLS[kind], rows)
  }), random)
  // Something small to begin with, then something big.
  const size = isNewcomer(seat) ? 'half' : 'block'
  if (isSeasoned(seat)) return choices[0]
  return choices.find(kind => CONTROLS[kind].size === size)
}

/** A panel of what they know, with all that's `required`. Null if that would take repeats. */
const fillPanel = (career: Career, known: Kind[], rows: number, random: Random, required: Kind[]): Kind[] | null => {
  const others = byRarity(
    career, known.filter(kind => kind !== 'actions' && !isBeside(kind) && fits(CONTROLS[kind], rows)), random)
  const small = others.filter(isSmall)
  // Everyone gets action buttons: they're quick, and the verbs keep them varied.
  const kinds: Kind[] = ['actions', ...required]
  const space = kinds.reduce((left, kind) => left - cells(kind, rows), rows * 2)
  if (!required.every(isSmall)) {
    return small.length >= space ? [...kinds, ...small.slice(0, space)] : null
  }
  const wides: (Kind | null)[] = others.filter(kind => !isSmall(kind))
  if (random() < TUNING.allSmall) wides.unshift(null)
  else wides.push(null)
  for (const wide of wides) {
    const left = space - (wide ? cells(wide, rows) : 0)
    if (left < 0 || left > small.length) continue
    return [...kinds, ...(wide ? [wide] : []), ...small.slice(0, left)]
  }
  return null
}

const dealPanel = (
  career: Career, seat: Seat, most: number, random: Random, required: Kind[]
): {rows: number; kinds: Kind[]} => {
  // The twin of something new to them can come along with it.
  const known = [...knownKinds(seat), ...withTwins(required).filter(kind => !required.includes(kind) && !has(seat, kind))]
  // Whatever goes beside the panel is as well as what fills it, not instead.
  let beside = required.find(isBeside)
  required = required.filter(kind => !isBeside(kind))
  if (!beside && known.some(isBeside) && random() < TUNING.beside) {
    [beside] = byRarity(career, known.filter(isBeside), random)
  }
  let rows = most
  let kinds = fillPanel(career, known, rows, random, required)
  if (!kinds && rows > 2) kinds = fillPanel(career, known, (rows = 2), random, required)
  if (!kinds) {
    // A beginner's panel repeats what little they have, starting with the buttons, as those vary.
    const few = [...new Set<Kind>(['actions', ...required, ...known])].filter(isSmall)
    kinds = Array.from({length: 4}, (_, i) => few[i % few.length])
  }
  kinds = shuffle(kinds, random)
  if (beside) kinds.push(beside)
  for (const kind of new Set(kinds)) career.timesDealt[kind] = (career.timesDealt[kind] ?? 0) + 1
  return {rows, kinds}
}

/** Decides who does what on a level, with no more than one new thing each, or two on their first. */
export const plan = (career: Career, players: Iterable<PlayerId>, number: number, random: Random) => {
  const {gaugesDealt} = career
  const crew = shuffle([...players], random).map(player => takeSeat(career, player))
  const seasoned = crew.filter(isSeasoned)
  const styles = shuffle(GAUGE_STYLES, random)
    .filter(style => GAUGES[style].level <= number)
    .sort((a, b) => (gaugesDealt[a] ?? 0) - (gaugesDealt[b] ?? 0))
  // Learning about one on this very level doesn't count, or trying it again would bring more.
  const isFirst = !crew.some(({learnt}) => GAUGE_STYLES.some(style => (learnt[style] ?? number) < number))
  const count = TUNING.gauges(number, seasoned.length, isFirst)
  // A small crew would all be busy learning about gauges when it's time for the dive
  // keys, which take two, so give them a gauge that they know instead.
  const knowing = (topic: Topic) => seasoned.filter(seat => has(seat, topic)).length
  if (number >= CONTROLS.key.level && knowing('key') < 2 && seasoned.length - 2 * count < 2) {
    styles.sort((a, b) => knowing(b) - knowing(a))
  }
  const chosen = chooseGauges(count, styles, random)
  const gauges: Gauge[] = chosen.map(({name, style}, i) => {
    gaugesDealt[style] = (gaugesDealt[style] ?? 0) + 1
    const {zone, middle} = placeZone(TUNING.gaugeWidth(number), random)
    return {
      id: `g${i}`,
      name,
      style,
      ...zone,
      watcher: seasoned[2 * i].id,
      nudger: seasoned[2 * i + 1].id,
      value: middle,
      speed: 0,
      outFor: 0
    }
  })

  const dutyOf = ({id}: Seat) => gauges.find(({watcher, nudger}) => watcher === id || nudger === id)
  /** Who gets the dive keys: two people or none. */
  const chooseKeyPair = (): Seat[] => {
    if (number < CONTROLS.key.level) return []
    // Gauges go to those at the front, so start from the back to spread the work.
    const willing = [...seasoned].reverse()
    // Learning takes two as well, so someone who knows it may be needed to help. Either way it's their drill for the level.
    const free = willing.filter(seat => {
      const duty = dutyOf(seat)
      return !duty || has(seat, duty.style)
    }).sort((a, b) => Number(has(a, 'key')) - Number(has(b, 'key')))
    if (free.length > 1 && !has(free[0], 'key')) return free.slice(0, 2)
    const practised = willing.filter(seat => has(seat, 'key'))
    return practised.length > 1 && random() < TUNING.keys ? practised.slice(0, 2) : []
  }
  const keyPair = chooseKeyPair()
  const isLearningKey = keyPair.some(seat => !has(seat, 'key'))

  const panels = crew.map(seat => {
    const duty = dutyOf(seat)
    const hasKey = keyPair.includes(seat)
    const lessons: Topic[] = []
    if (duty && !has(seat, duty.style)) lessons.push(duty.style)
    else if (hasKey && isLearningKey) lessons.push('key')
    // Gauge duty takes up room and attention, so there's less else to do.
    const rows = duty ? 2 : TUNING.rows(number)
    const fresh: Kind[] = []
    // With only the buttons to begin with, one more thing would make for a dull panel.
    for (let left = lessons.length ? 0 : isNewcomer(seat) ? 2 : 1; left > 0; left--) {
      const kind = chooseNewKind(career, seat, number, rows, random, fresh)
      if (kind) fresh.push(kind)
    }
    lessons.push(...fresh)
    return {
      seat,
      lessons,
      gauge: duty?.watcher === seat.id ? duty : undefined,
      nudger: duty?.nudger === seat.id ? duty : undefined,
      ...dealPanel(career, seat, rows, random, hasKey ? [...fresh, 'key'] : fresh)
    }
  })
  return {gauges, panels, keyPair}
}

export const dealLevel = (career: Career, players: Iterable<PlayerId>, number: number, random: Random): Level => {
  const {gauges, panels, keyPair} = plan(career, players, number, random)
  const names = controlNames(panels.reduce((sum, {kinds}) => sum + kinds.length, 0), random)
  const icons = createIcons(random)
  let nextId = 0

  const crew = panels.map(({seat, lessons, gauge, nudger, rows, kinds}, i) => ({
    seat: seat.id,
    panel: {
      rows,
      controls: kinds.map(kind => {
        const name = CONTROLS[kind].name ?? names.pop()!
        return {id: `c${nextId++}`, kind, name, ...deal(CONTROLS[kind], seat.practice[kind] ?? 0, random, icons)}
      }),
      gauge: gauge ? {id: gauge.id, name: gauge.name, style: gauge.style, low: gauge.low, high: gauge.high} : null,
      nudger: nudger ? {id: nudger.id, name: nudger.name, style: nudger.style, at: nudger.value} : null
    },
    lessons,
    ready: false,
    // Stagger the first orders so that not everyone shouts at once.
    task: rest(i * 0.7),
    overdue: []
  }))

  return {
    number,
    phase: 'drill',
    crew,
    introLeft: 0,
    hull: 100,
    progress: 0,
    goal: TUNING.goal(number, crew.length),
    boost: 0,
    given: 0,
    recent: [],
    recovering: {},
    gauges,
    keys: keyPair.length
      ? {players: [keyPair[0].id, keyPair[1].id], first: null, dueIn: TUNING.firstKeys}
      : null,
    record: emptyRecord()
  }
}
