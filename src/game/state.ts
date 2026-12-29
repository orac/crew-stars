// The whole of a game, as plain data: a copy of it is all another phone needs to
// carry on. So nothing in it is shared, or matters for being the same object.
import type {Award, Citation, RecordData} from './awards.ts'
import type {GaugeInfo, Panel} from './protocol.ts'
import {TUNING} from './tuning.ts'
import {CONTROLS, KIND_LIST, type GaugeStyle, type Kind, type Topic} from './widgets/index.ts'
import type {Progress} from './widgets/widget.ts'

/** A phone, as the network knows it. Reloading the page gives it a new one. */
export type PlayerId = string
/** A player's place in the game, which is theirs for the whole of it. */
export type SeatId = number

export type Seat = {
  id: SeatId
  /** The phone now playing it, or that last did. */
  occupant: PlayerId
  /** What they've done the drill for, and the level that was on. */
  learnt: Partial<Record<Topic, number>>
  /** How many levels they've got through with each kind of control on their panel. */
  practice: Partial<Record<Kind, number>>
  /** Its phone has since gone back to an older seat, so this one is nobody's. */
  spare?: true
}

/** A time limit that's running. */
export type Countdown = {allowed: number; elapsed: number}

export const countdown = (allowed: number): Countdown => ({allowed, elapsed: 0})
/** Later than it looks on the screen, to be kind to slow networks. */
export const expired = ({allowed, elapsed}: Countdown) => elapsed > allowed + TUNING.grace
export const msLeft = ({allowed, elapsed}: Countdown) => Math.max(0, allowed - elapsed) * 1000

/** An order to shout, for a control on `owner`'s panel. */
export type OrderTask = Countdown & {
  t: 'order'
  owner: SeatId
  /** Its ID, on that panel. */
  control: string
  value: string
  progress: Progress
  /** Counts the level's orders, so that they're dealt with in the order they were given. */
  nth: number
}

/** An order that ran out of time, as remembered for whoever should have carried it out. */
export type Overdue = Pick<OrderTask, 'control' | 'value' | 'progress'>

/** What a seat is doing. It can only be doing one thing at a time. */
export type Task =
  /** `wait` is how many seconds until their next order. */
  | {t: 'rest'; wait: number}
  | OrderTask

export const rest = (wait: number): Task => ({t: 'rest', wait})

/** A seat's part in one level. */
export type Dealt = {
  seat: SeatId
  panel: Panel
  /** What to practise before the level begins. */
  lessons: Topic[]
  ready: boolean
  task: Task
  /** What they were too late to do on their panel. Doing it now isn't a mistake, until they've done something else that was asked for. */
  overdue: Overdue[]
}
/** One with an order to shout. */
export type Holding = Dealt & {task: OrderTask}
export const isHolding = (dealt: Dealt): dealt is Holding => dealt.task.t === 'order'

export type Gauge = GaugeInfo & {
  watcher: SeatId
  nudger: SeatId
  value: number
  speed: number
  /** Seconds since the needle left the safe zone, or 0 if it's inside. */
  outFor: number
}
/** A level's two dive keys. */
export type Keys = {
  /** Who has one on their panel. */
  players: [SeatId, SeatId]
  /** Whose has been turned, and how many seconds ago, while there's still time for the other. */
  first: {seat: SeatId; ago: number} | null
  /** Seconds until they can be asked for again, which don't run down while they're being asked for. */
  dueIn: number
}

/** The level under way. A new one is a new object, so nothing is left over from the last. */
export type Level = {
  number: number
  phase: 'drill' | 'intro' | 'play' | 'over'
  /** Those dealt in, in the order they were, whether or not they're still around. */
  crew: Dealt[]
  introLeft: number
  hull: number
  progress: number
  goal: number
  boost: number
  /** How many orders have been given. */
  given: number
  recent: string[]
  /** Seconds until each control that needs to recover can be asked for again, by its ID. */
  recovering: Record<string, number>
  gauges: Gauge[]
  /** Null if nobody has one. */
  keys: Keys | null
  record: RecordData<SeatId>
}

/** What outlasts a level. */
export type Career = {
  /** Never removed, so that anyone can come back. A seat's ID is its place in the list. */
  seats: Seat[]
  timesDealt: Partial<Record<Kind, number>>
  gaugesDealt: Partial<Record<GaugeStyle, number>>
  /** What was left of the hull after each level so far. */
  hulls: number[]
  /** On the level before this one. */
  lastReport: {level: number; awards: Award<SeatId>[]} | null
  /** Every award given between levels so far, so that nobody gets the same one twice. */
  citations: Citation<SeatId>[]
  /** Who did what over the whole game. This level's is with the level. */
  record: RecordData<SeatId>
}

export type Game = Career & {level: Level}

export const seatOf = ({seats}: Career, player: PlayerId) =>
  seats.find(({occupant, spare}) => occupant === player && !spare)

/** Their seat, which is a new one if they've never had one. */
export const takeSeat = (career: Career, player: PlayerId): Seat => {
  let seat = seatOf(career, player)
  if (!seat) career.seats.push((seat = {id: career.seats.length, occupant: player, learnt: {}, practice: {}}))
  return seat
}

export const has = ({learnt}: Seat, topic: Topic) => learnt[topic] !== undefined

/** With their twins, which the same drills teach. */
export const withTwins = <T extends Topic>(topics: T[]): (T | Kind)[] =>
  topics.flatMap(topic => [topic, ...KIND_LIST.filter(kind => CONTROLS[kind].twin === topic)])

/** Action buttons need no drill, so everyone knows them from their first level. */
export const learn = ({learnt}: Seat, topics: Topic[], level: number) => {
  for (const topic of ['actions', ...withTwins(topics)] as const) learnt[topic] ??= level
}

/** For when they've got through a level with these on their panel, so that they're harder next time. */
export const practise = ({practice}: Seat, kinds: Kind[]) => {
  for (const kind of new Set(kinds)) practice[kind] = (practice[kind] ?? 0) + 1
}
