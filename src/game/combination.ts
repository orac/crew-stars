// How a safe's dial works: turn it to a number, then back the other way for the
// next. It turns freely, and never has to be held still.
import {turnBetween, wrap} from './geometry.ts'

/** How far back it has to turn, in degrees, to be more than a wobble. */
const TURNED_BACK = 22

/** `numbers` go round the dial, clockwise from 0, and `digits` of them open it. */
export const createCombination = (numbers: number, digits: number) => {
  const STEP = 360 / numbers
  type Way = 1 | -1
  /** How far round it is, in all. Clockwise is positive. */
  let angle = 0
  /** Which way it's being turned, where it was when it began to be, and the furthest it has gone since. */
  let way: Way = 1
  let base = 0
  let furthest = 0
  /** Each number that has gone in, and how things were before it did. */
  let entered: {number: number; way: Way; base: number}[] = []

  const numberAt = (degrees: number) => wrap(Math.round(degrees / STEP), numbers)
  const travel = () => (angle - base) * way
  const isDone = () => entered.length === digits
  const hasMoved = (distance: number) => !isDone() && Math.round(distance / STEP) > 0

  const enter = () => {
    const at = base + Math.round(furthest / STEP) * STEP * way
    entered.push({number: numberAt(at), way, base})
    base = at
    way = way === 1 ? -1 : 1
    furthest = Math.max(0, travel())
    if (isDone()) angle = at
  }

  return {
    angle: () => angle,
    way: () => way,
    isDone,
    /** What has gone in. */
    code: () => entered.map(({number}) => number).join(''),
    /** The number that would go in next, if it has got as far as another. */
    next: () => (hasMoved(travel()) ? `${numberAt(angle)}` : ''),

    /** Turns it. Turning back puts in the number that it had got to: returns whether one went in. */
    turn(by: number) {
      if (isDone()) return false
      angle += by
      furthest = Math.max(furthest, travel())
      if (hasMoved(furthest)) {
        if (furthest - travel() <= TURNED_BACK) return false
        enter()
        return true
      }
      if (travel() < -TURNED_BACK) {
        // It's going on the way it was before, so it hadn't really turned back.
        const last = entered.pop()
        way = last?.way ?? (way === 1 ? -1 : 1)
        base = last?.base ?? base
        furthest = travel()
      }
      return false
    },
    /** Lets go, so it settles on the nearest number. That puts in the last one, as nothing comes after it. */
    release(cancelled = false) {
      if (isDone()) return false
      angle = Math.round(angle / STEP) * STEP
      furthest = Math.max(0, travel())
      if (cancelled || entered.length < digits - 1 || !hasMoved(furthest)) return false
      enter()
      return true
    },
    /** Rolls home. Returns where from, the short way round. */
    reset() {
      const from = turnBetween(0, angle)
      angle = base = furthest = 0
      way = 1
      entered = []
      return from
    }
  }
}
