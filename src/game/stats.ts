import type {Kind} from './kinds.ts'

export type ActionStat = {
  kind: Kind
  done: number
  missed: number
  /** Mean time taken when done, and that time as a share of the time allowed. */
  seconds: number
  share: number
}

type Tally = {done: number; missed: number; seconds: number; share: number}

/** Tallies every order of a game by the kind of action it asked for. */
export const createStats = () => {
  const tallies = new Map<Kind, Tally>()
  const tally = (kind: Kind) => {
    let entry = tallies.get(kind)
    if (!entry) {
      entry = {done: 0, missed: 0, seconds: 0, share: 0}
      tallies.set(kind, entry)
    }
    return entry
  }
  return {
    done(kind: Kind, seconds: number, allowed: number) {
      const entry = tally(kind)
      entry.done++
      entry.seconds += seconds
      entry.share += seconds / allowed
    },
    missed(kind: Kind) {
      tally(kind).missed++
    },
    list: (): ActionStat[] =>
      [...tallies].map(([kind, {done, missed, seconds, share}]) => ({
        kind,
        done,
        missed,
        seconds: done ? seconds / done : 0,
        share: done ? share / done : 0
      }))
  }
}

const missRate = ({done, missed}: ActionStat) => missed / (done + missed)

/** "Consistently" needs at least two examples, so one fluke isn't a verdict. */
export const consistentlyFast = (stats: ActionStat[]): ActionStat[] =>
  stats
    .filter(({done, missed, share}) => done >= 2 && missed === 0 && share <= 0.45)
    .sort((a, b) => a.share - b.share)

export const consistentlyMissed = (stats: ActionStat[]): ActionStat[] =>
  stats
    .filter(stat => stat.missed >= 2 && missRate(stat) >= 0.4)
    .sort((a, b) => missRate(b) - missRate(a))

export const worstFirst = (stats: ActionStat[]): ActionStat[] =>
  [...stats].sort((a, b) => missRate(b) - missRate(a) || b.share - a.share)
