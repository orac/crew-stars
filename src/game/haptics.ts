// What players feel. It's only ever extra, as iPhones don't let a page shake them, so those just go without. Nothing here touches the phone until called.
import {isMuted} from './sound.ts'

/** As long as a phone's own feedback for a tap, more or less, in milliseconds. */
const TAP = 10

let buzzingUntil = 0
/** Shakes the phone for this many milliseconds, or for the first of these, then not for the second, and so on. */
export const buzz = (pattern: number | number[]) => {
  navigator.vibrate?.(pattern)
  buzzingUntil = performance.now() + [pattern].flat().reduce((sum, ms) => sum + ms, 0)
}

/** The slightest tick, for something that's been pressed or has clicked into place. A phone can only do one thing at a time, so it gives way to a buzz. */
export const tap = () => {
  if (!isMuted() && performance.now() >= buzzingUntil) navigator.vibrate?.(TAP)
}

/** How far something has to get from a detent to feel it again, as a share of the gap between two. Fingers tremble. */
const CLEAR = 0.25

/** For something that clicks at every whole number, and starts out in the one at `position`. Returns what to tell of each move, which taps if that got to a detent or went past any. */
export const createDetents = (position: number) => {
  let last: number | null = Math.round(position)
  return (to: number) => {
    const nearest = to > position ? Math.floor(to) : Math.ceil(to)
    const passed = to > position ? nearest > position : nearest < position
    position = to
    if (passed && nearest !== last) {
      last = nearest
      tap()
    }
    if (last !== null && Math.abs(to - last) > CLEAR) last = null
  }
}
