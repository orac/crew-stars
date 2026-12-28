// The bat handle, nut and lamp shared by both kinds of toggle switch, on a
// canvas of 104 by 108.
import type {Placement} from '../../gfx/stage.ts'
import {clamp, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {draw, set} from './parts.ts'
import type {Stroke} from './widget.ts'

/** Where the lever pivots. */
export const PIVOT = {x: 40, y: 54}
/** How far it tips each way from straight out, in radians. */
const TIP = (48 * Math.PI) / 180

export const placeSwitch = (
  svg: SVGSVGElement, {part, at, changed}: Placement, state: string, onFlip: (state: string) => void
) => {
  const {x, y} = PIVOT
  /** How far up or down the end of the lever gets. */
  const reach = 30
  const lamp = draw(svg, 'g', {class: 'lamp'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 13, class: 'glow'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 9.5, fill: 'url(#chrome)'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 7, class: 'bulb'})
  draw(lamp, 'ellipse', {cx: 80, cy: 21, rx: 2.5, ry: 1.8, fill: '#fff', opacity: 0.7})
  draw(svg, 'text', {x: 82, y: 54, class: 'engraved middle'}, 'ON')
  draw(svg, 'text', {x: 82, y: 90, class: 'engraved middle'}, 'OFF')
  draw(svg, 'path', {d: 'M68 50H60M68 86H60', class: 'line'})
  const shadow = draw(svg, 'path', {class: 'rod shade bat'})
  part('toggle', 'nut').position.copy(at(x, y))
  const lever = part('toggle', 'lever')
  lever.position.copy(at(x, y))

  let start = 0
  const rest = () => (state === 'ON' ? -1 : 1)
  /** -1 is fully up, 1 fully down. */
  const lean = (amount: number) => {
    lever.rotation.x = amount * TIP
    set(shadow, {d: `M${x} ${y}L${x + 9} ${y + amount * 22 + 13}`})
    changed()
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
