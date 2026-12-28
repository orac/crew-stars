// How a safe's dial works: turn it to a number or on past it, then back the other
// way for the next. It turns freely, and never has to be held still.
import {turnBetween, wrap} from './geometry.ts'

/** How far back it has to turn, in degrees, to be more than a wobble. */
const TURNED_BACK = 22
/**
 * How far short of a number, in degrees, is as good as reaching it. Without this,
 * lining it up exactly would be a toss-up between that number and the one before.
 */
const LEEWAY = 8

/** `numbers` go round the dial, clockwise from 0, and `digits` of them open it. */
export const createCombination = (numbers: number, digits: number) => {
  const STEP = 360 / numbers
  type Way = 1 | -1
  /** Turning one way: from which number's place, and the furthest it has gone since. */
  type Sweep = {way: Way; base: number; furthest: number}
  const start = (): Sweep => ({way: 1, base: 0, furthest: 0})

  /** How far round it is, in all. Clockwise is positive. */
  let angle = 0
  let sweep = start()
  /** Each number that has gone in, and the sweep that got to it. */
  let entered: {number: number; sweep: Sweep}[] = []

  const travel = ({way, base}: Sweep) => (angle - base) * way
  /** How many numbers it has reached since it began to turn this way. A number counts until the next is reached. */
  const reached = () => Math.floor((sweep.furthest + LEEWAY) / STEP)
  /** Where the last of those is. */
  const place = () => sweep.base + reached() * STEP * sweep.way
  const numberAt = (degrees: number) => wrap(Math.round(degrees / STEP), numbers)
  const isDone = () => entered.length === digits

  const enter = () => {
    const base = place()
    entered.push({number: numberAt(base), sweep})
    const way = sweep.way === 1 ? -1 : 1
    sweep = {way, base, furthest: 0}
    sweep.furthest = Math.max(0, travel(sweep))
    if (isDone()) angle = base
  }

  return {
    angle: () => angle,
    way: () => sweep.way,
    isDone,
    /** What has gone in. */
    code: () => entered.map(({number}) => number).join(''),
    /** The number that would go in next, if it has got as far as another. */
    next: () => (!isDone() && reached() ? `${numberAt(place())}` : ''),

    /** Turns it. Turning back puts in the number that it had got to: returns whether one went in. */
    turn(by: number) {
      if (isDone()) return false
      angle += by
      sweep.furthest = Math.max(sweep.furthest, travel(sweep))
      if (reached()) {
        if (sweep.furthest - travel(sweep) <= TURNED_BACK) return false
        enter()
        return true
      }
      const before = entered.at(-1)?.sweep
      if (before) {
        // If it's going on further the way it was before, it hadn't really turned back.
        if (travel(before) <= before.furthest) return false
        entered.pop()
        sweep = {...before, furthest: travel(before)}
      } else if (travel(sweep) < -TURNED_BACK) {
        // The first number can be either way round.
        sweep = {way: sweep.way === 1 ? -1 : 1, base: 0, furthest: -travel(sweep)}
      }
      return false
    },
    /** Lets go. That puts in the last number, as nothing comes after it. Otherwise it stays where it is. */
    release(cancelled = false) {
      if (cancelled || entered.length !== digits - 1 || !reached()) return false
      enter()
      return true
    },
    /** Rolls home. Returns where from, the short way round. */
    reset() {
      const from = turnBetween(0, angle)
      angle = 0
      sweep = start()
      entered = []
      return from
    }
  }
}
