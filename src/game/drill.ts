// Trying something new for real, before the dive.
import type {Stage} from '../gfx/stage.ts'
import {demonstrate} from './demos.ts'
import {ding, success} from './sound.ts'
import {TOPICS, type Topic} from './widgets/index.ts'
import {el, flash} from './widgets/parts.ts'

/** For a drill done with somebody else, at the same time. */
export type Shared = {
  /** Their name. */
  partner: string
  /** This player has done their part. Whether that was any good is for `finish` to say. */
  attempt: () => void
}

/** A drill, set up afresh each time. Its `elements` have to be on the page before it's started. */
export const createDrill = (topic: Topic, shared?: Shared) => {
  const {label, orders, hint, mount} = TOPICS[topic].lesson(Math.random, shared?.partner)
  const body = el('div', 'body')
  const cell = el('section', `cell ${topic}-cell`, el('h3', '', label), body)
  /** The order they're on, and praise for them once there are no more. */
  const words = el('p', '', orders[0])
  const screen = el('div', 'screen', words)
  let finish = () => {}
  return {
    screen,
    cell,
    elements: [screen, cell, ...(hint ? [el('p', 'hint', hint)] : [])],
    /** Ends a shared drill that's been started, once both have managed it. Any other ends itself. */
    finish: () => finish(),
    /** `onDone` is called once, when they've managed it. `patience` is how long until it's demonstrated, or Infinity for never. */
    start(stage: Stage, signal: AbortSignal, onDone: () => void, patience?: number) {
      const over = new AbortController()
      signal.addEventListener('abort', () => over.abort())
      finish = () => {
        if (over.signal.aborted) return
        over.abort()
        flash(cell, 'good')
        success()
        words.textContent = '✓'
        onDone()
      }
      let managed = 0
      mount(body, () => {
        if (over.signal.aborted) return true
        if (shared) return shared.attempt()
        if (++managed < orders.length) {
          words.textContent = orders[managed]
          flash(cell, 'good')
          return ding()
        }
        finish()
        return true
      }, signal, stage)
      if (patience === Infinity) return
      // A ghostly finger shows them how, on a copy laid over the real one.
      demonstrate(body, (root, signal) => mount(root, () => flash(root, 'good'), signal, stage), over.signal, patience)
    }
  }
}
