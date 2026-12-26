// The bits that widgets are built from. Nothing here touches the DOM until called.
import {bearingOf, turnBetween, type Point} from '../geometry.ts'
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

export const canvas = (root: HTMLElement, width: number, height: number) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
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
 * `drag` for things that turn. `down` is told the finger's bearing from `centre`,
 * and `move` how many degrees it has gone round since it was last heard from.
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
  let last = 0
  drag(svg, {
    down: at => {
      last = bearingOf(at, centre)
      on.down?.(last, at)
    },
    move: at => {
      const bearing = bearingOf(at, centre)
      const turn = turnBetween(last, bearing)
      last = bearing
      on.move?.(turn, bearing)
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
