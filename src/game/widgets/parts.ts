// The bits that widgets are built from. Nothing here touches the DOM until called.
import {bearingOf, clearance, turnBetween, type Point} from '../geometry.ts'
import type {Stroke} from './widget.ts'

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
) => {
  const element = document.createElement(tag)
  element.className = className
  element.append(...children)
  return element
}

/** Lights something up for a moment, as either 'good' or 'bad'. */
export const flash = (element: HTMLElement, name: string) => {
  element.classList.remove('good', 'bad')
  void element.offsetWidth // Restarts the animation if it's already running.
  element.classList.add(name)
}

/**
 * A drawing as big as fits in `root`. Cells can be tall and narrow, so it shouldn't be any wider than what's in it,
 * which can begin at `left` instead of 0.
 */
export const canvas = (root: HTMLElement, width: number, height: number, left = 0) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', `${left} 0 ${width} ${height}`)
  root.append(svg)
  return svg
}

export const draw = (
  parent: SVGElement,
  tag: string,
  attributes: Record<string, string | number>,
  text?: string
) => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
  set(element, attributes)
  if (text !== undefined) element.textContent = text
  parent.append(element)
  return element
}
export const set = (element: Element, attributes: Record<string, string | number>) => {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, `${value}`)
}

export const button = (root: HTMLElement, text: string, onPress: () => void) => {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = text
  // Act on touch, not release: it feels better when you're in a panic.
  element.addEventListener('pointerdown', onPress)
  // Keyboard presses arrive as clicks with no pointer behind them.
  element.addEventListener('click', event => event.detail === 0 && onPress())
  // Phones can leave `:active` on until the next touch, if they're busy when the finger lifts.
  element.addEventListener('pointerdown', ({isTrusted, pointerId}) => {
    // A demonstration's finger isn't real enough to capture, and presses things itself.
    if (!isTrusted) return
    element.setPointerCapture(pointerId)
    element.classList.add('pressed')
  })
  // However the touch ended.
  element.addEventListener('lostpointercapture', () => element.classList.remove('pressed'))
  root.append(element)
  return element
}

/** A push-button with a cap that travels, in one of a few plastics. */
export const cap = (root: HTMLElement, text: string, colour: string, onPress: () => void) => {
  const element = button(root, text, onPress)
  element.className = `cap ${colour}`
  return element
}

/** Follows one finger at a time, in the SVG's own coordinates. */
export const drag = (
  svg: SVGSVGElement,
  on: {down?: (at: Point) => void; move?: (at: Point) => void; up?: (cancelled: boolean) => void}
) => {
  let finger: number | null = null
  const locate = ({clientX, clientY}: PointerEvent): Point =>
    new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  const release = (event: PointerEvent) => {
    if (event.pointerId !== finger) return
    finger = null
    on.up?.(event.type === 'pointercancel')
  }
  svg.addEventListener('pointerdown', event => {
    if (finger !== null) return
    finger = event.pointerId
    // A demonstration's finger isn't real enough to capture.
    if (event.isTrusted) svg.setPointerCapture(finger)
    const at = locate(event)
    on.down?.(at)
    on.move?.(at)
  })
  svg.addEventListener('pointermove', event => {
    if (event.pointerId === finger) on.move?.(locate(event))
  })
  svg.addEventListener('pointerup', release)
  svg.addEventListener('pointercancel', release)
}

/**
 * How near the middle of a thing that turns is too near. The slightest movement
 * there swings the bearing right round, and crossing it could be a turn either way.
 */
const HUB = 8

/**
 * `drag` for things that turn. `down` is told the finger's bearing from `centre`,
 * and `move` how many degrees it has gone round since it was last heard from. Crossing the
 * middle turns nothing.
 */
export const dragRound = (
  svg: SVGSVGElement,
  centre: Point,
  on: {
    down?: (bearing: number, at: Point) => void
    move?: (turn: number, bearing: number) => void
    up?: (cancelled: boolean) => void
  }
) => {
  let last = centre
  drag(svg, {
    down: at => {
      last = at
      on.down?.(bearingOf(at, centre), at)
    },
    move: at => {
      const from = last
      last = at
      if (clearance(centre, from, at) < HUB) return
      const bearing = bearingOf(at, centre)
      on.move?.(turnBetween(bearingOf(from, centre), bearing), bearing)
    },
    up: on.up
  })
}

/** Calls back once nothing has happened for a while. */
export const idler = (ms: number, signal: AbortSignal, onIdle: () => void) => {
  let timer = 0
  signal.addEventListener('abort', () => clearTimeout(timer))
  return {
    restart: (wait = ms) => {
      clearTimeout(timer)
      timer = window.setTimeout(onIdle, wait)
    },
    stop: () => clearTimeout(timer)
  }
}

/** For demonstrations: presses the buttons in `root` that say each thing, in turn. */
export function* pressing(root: HTMLElement, labels: Iterable<string>): Generator<Stroke> {
  for (const label of labels) {
    yield {press: [...root.querySelectorAll('button')].find(({textContent}) => textContent === label)!}
  }
}
