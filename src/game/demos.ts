// Shows how to work a widget, to anyone who hasn't touched it for a while: a
// ghostly finger works a copy of it, laid over the real one, until they join in. Better than a paragraph of hints.
// What it does is up to the widget.
import {distance, type Point} from './geometry.ts'
import {setMuted} from './sound.ts'
import type {Stroke} from './widgets/widget.ts'

const HAND = `<svg viewBox="0 0 40 56"><path d="M14 54Q4 44 3 33Q3 28 8 30L13 35V7Q13 2 17.500 2T22 7V22Q26 20 28 24Q32 22 34 27Q38 27 38 32V42Q37 50 33 54Z" fill="#fff" stroke="#111" stroke-width="2.500" stroke-linejoin="round"/></svg>`
/** As fast as someone would who wanted you to follow, in pixels per millisecond. */
const SPEED = 0.26
/** Except that nobody wants to watch a winch for long. */
const LONGEST_MS = 4000
const POINTER = 4242
/** How long someone gets to work it out for themselves, at first and whenever they let go. */
const PATIENCE_MS = 10_000

/**
 * Plays the demonstration over `real` whenever the player isn't touching it.
 * `mount` makes a fresh copy each time round, which says what to do to it.
 * `patience` is how long to wait before the first time.
 */
export const demonstrate = (
  real: HTMLElement,
  mount: (root: HTMLElement, signal: AbortSignal) => {demo: () => Iterable<Stroke>},
  signal: AbortSignal,
  patience = PATIENCE_MS
) => {
  const cell = real.parentElement!
  let playing: AbortController | null = null
  let resume = 0

  const play = async () => {
    stop()
    const run = (playing = new AbortController())
    const copy = real.cloneNode() as HTMLElement
    copy.className = 'body demo'
    copy.inert = true
    Object.assign(copy.style, {
      top: `${real.offsetTop}px`, left: `${real.offsetLeft}px`,
      width: `${real.offsetWidth}px`, height: `${real.offsetHeight}px`
    })
    const hand = document.createElement('div')
    hand.className = 'hand'
    hand.innerHTML = HAND
    cell.append(copy)
    // Outside the cell, so that it can be over the 3D parts too.
    ;(cell.closest('#game') ?? cell).append(hand)
    cell.classList.add('showing')
    setMuted(true)
    run.signal.addEventListener('abort', () => {
      copy.remove()
      hand.remove()
      cell.classList.remove('showing')
      setMuted(false)
    })

    const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve))
    const wait = async (ms: number) => {
      const end = performance.now() + ms
      while (performance.now() < end && !run.signal.aborted) await frame()
    }
    let at: Point | null = null
    const put = (point: Point) => {
      at = point
      hand.style.transform = `translate(${point.x}px, ${point.y}px)`
    }
    /** Glides there, telling whatever is held about each step of the way. */
    const glide = async (to: Point, speed: number, moved?: (point: Point) => void) => {
      const from = at ?? to
      const ms = distance(from, to) / speed
      const start = performance.now()
      while (!run.signal.aborted) {
        const share = ms ? Math.min(1, (performance.now() - start) / ms) : 1
        put({x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share})
        moved?.(at!)
        if (share === 1) return
        await frame()
      }
    }
    const fire = (type: string, target: Element, {x, y}: Point) =>
      target.dispatchEvent(new PointerEvent(type, {clientX: x, clientY: y, pointerId: POINTER, bubbles: true}))
    const centre = (element: Element): Point => {
      const box = element.getBoundingClientRect()
      return {x: box.left + box.width / 2, y: box.top + box.height / 2}
    }

    let copied = new AbortController()
    run.signal.addEventListener('abort', () => copied.abort())
    while (!run.signal.aborted) {
      copied.abort()
      copied = new AbortController()
      copy.className = 'body demo'
      copy.replaceChildren()
      const {demo} = mount(copy, copied.signal)
      await wait(500)
      for (const stroke of demo()) {
        const button = 'press' in stroke ? stroke.press : null
        const target = 'press' in stroke ? stroke.press : stroke.on
        const matrix = 'on' in stroke ? stroke.on.getScreenCTM()! : null
        const path = 'path' in stroke
          ? stroke.path.map(({x, y, hold}) => {
              const point = new DOMPoint(x, y).matrixTransform(matrix!)
              return {x: point.x, y: point.y, hold}
            })
          : [{...centre(target), hold: 90}]
        const length = path.reduce(
          (sum, {x, y}, i) => sum + (i ? distance(path[i - 1], {x, y}) : 0), 0
        )
        const speed = Math.max(SPEED, length / LONGEST_MS)
        await glide(path[0], SPEED * 2)
        // It may have scuttled off.
        if (button) put(centre(button))
        if (run.signal.aborted) return
        hand.classList.add('down')
        target.classList.add('pressed')
        fire('pointerdown', target, at!)
        for (const {hold, ...point} of path) {
          await glide(button ? at! : point, speed, now => fire('pointermove', target, now))
          if (hold) await wait(hold)
        }
        if (run.signal.aborted) return
        fire('pointerup', target, at!)
        hand.classList.remove('down')
        target.classList.remove('pressed')
        await wait(button ? 130 : 260)
        if (run.signal.aborted) return
      }
      await wait(1300)
    }
  }
  const stop = () => {
    clearTimeout(resume)
    playing?.abort()
    playing = null
  }

  // Touches go straight through the copy to the real thing.
  let touching = false
  cell.addEventListener('pointerdown', event => {
    if (!event.isTrusted) return
    touching = true
    stop()
  }, {signal, capture: true})
  const letGo = () => {
    if (!touching) return
    touching = false
    resume = window.setTimeout(play, PATIENCE_MS)
  }
  addEventListener('pointerup', letGo, {signal})
  addEventListener('pointercancel', letGo, {signal})
  signal.addEventListener('abort', stop)
  resume = window.setTimeout(play, patience)
}
