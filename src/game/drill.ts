// Trying something new for real, before the dive.
import type {Stage} from '../gfx/stage.ts'
import {demonstrate} from './demos.ts'
import {success} from './sound.ts'
import {TOPICS, type Topic} from './widgets/index.ts'
import {el, flash} from './widgets/parts.ts'

/** A drill, set up afresh each time. Its `elements` have to be on the page before it's started. */
export const createDrill = (topic: Topic) => {
  const {label, order, hint, mount} = TOPICS[topic].lesson(Math.random)
  const body = el('div', 'body')
  const cell = el('section', `cell ${topic}-cell`, el('h3', '', label), body)
  const praise = el('p', '', order)
  const screen = el('div', 'screen', praise)
  return {
    screen,
    elements: [screen, cell, ...(hint ? [el('p', 'hint', hint)] : [])],
    /** `onDone` is called once, when they've managed it. `patience` is how long until it's demonstrated, or Infinity for never. */
    start(stage: Stage, signal: AbortSignal, onDone: () => void, patience?: number) {
      const over = new AbortController()
      signal.addEventListener('abort', () => over.abort())
      mount(body, () => {
        if (over.signal.aborted) return true
        over.abort()
        flash(cell, 'good')
        success()
        praise.textContent = '✓'
        onDone()
        return true
      }, signal, stage)
      if (patience === Infinity) return
      // A ghostly finger shows them how, on a copy laid over the real one.
      demonstrate(body, (root, signal) => mount(root, () => flash(root, 'good'), signal, stage), over.signal, patience)
    }
  }
}
