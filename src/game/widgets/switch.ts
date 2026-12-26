// The bat handle, nut and lamp shared by both kinds of toggle switch, on a
// canvas of 104 by 108.
import {clamp, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {draw, set} from './parts.ts'
import type {Stroke} from './widget.ts'

export const drawSwitch = (svg: SVGSVGElement, state: string, onFlip: (state: string) => void) => {
  const [x, y, reach] = [40, 54, 30]
  const lamp = draw(svg, 'g', {class: 'lamp'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 13, class: 'glow'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 9.5, fill: 'url(#chrome)'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 7, class: 'bulb'})
  draw(lamp, 'ellipse', {cx: 80, cy: 21, rx: 2.5, ry: 1.8, fill: '#fff', opacity: 0.7})
  draw(svg, 'text', {x: 82, y: 54, class: 'engraved middle'}, 'ON')
  draw(svg, 'text', {x: 82, y: 90, class: 'engraved middle'}, 'OFF')
  draw(svg, 'path', {d: 'M68 50H60M68 86H60', class: 'line'})
  draw(svg, 'path', {
    d: `M${x - 20} ${y}l10 -17h20l10 17l-10 17h-20z`, fill: 'url(#chrome)', class: 'edge'
  })
  draw(svg, 'circle', {cx: x, cy: y, r: 10, fill: '#111'})
  const shadow = draw(svg, 'ellipse', {rx: 11, ry: 8, fill: '#000', opacity: 0.35})
  const bat = draw(svg, 'path', {fill: 'url(#steel)', class: 'edge'})
  const tip = draw(svg, 'ellipse', {rx: 9.5, fill: 'url(#chromeball)', class: 'edge'})

  let start = 0
  const rest = () => (state === 'ON' ? -1 : 1)
  /** -1 is fully up, 1 fully down. */
  const lean = (amount: number) => {
    const end = y + amount * reach
    set(bat, {d: `M${x - 5} ${y}L${x - 9} ${end}H${x + 9}L${x + 5} ${y}Z`})
    set(tip, {cx: x, cy: end, ry: 7 + 2.5 * (1 - Math.abs(amount))})
    set(shadow, {cx: x + 5, cy: end + 5})
  }
  const show = () => {
    lean(rest())
    lamp.classList.toggle('lit', state === 'ON')
  }
  show()
  return {
    down: (at: Point) => (start = at.y),
    /** It has to be flicked: a tap does nothing but look hopeful. */
    move: (at: Point) => {
      const amount = clamp(rest() + (at.y - start) / 17, -1, 1)
      if (amount * rest() > -0.15) return lean(amount)
      state = state === 'ON' ? 'OFF' : 'ON'
      start = at.y
      show()
      clunk()
      onFlip(state)
    },
    up: show,
    /** For demonstrations: the flick that leaves it at `goal`. */
    flick: (goal: string): Stroke => ({
      on: svg,
      path: goal === 'ON' ? [{x, y: y + reach}, {x, y: y - 24}] : [{x, y: y - reach}, {x, y: y + 26}]
    })
  }
}
