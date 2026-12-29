// How a lever is flicked, for every kind of toggle switch, and the bat handle and
// nut that two of them have.
import type {Object3D} from 'three'
import type {Placement} from '../../gfx/stage.ts'
import {clamp, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {draw, set} from './parts.ts'
import type {Deal, Stroke} from './widget.ts'

type Settings = Pick<Deal, 'options' | 'state'>

/** `pivot` is where `lever` pivots, and `tip` how far it tips each way from straight out, in radians. Its options are up, then down. */
export const placeLever = (
  svg: SVGSVGElement, {at, changed}: Placement, lever: Object3D, pivot: Point, tip: number,
  {options, state}: Settings, onFlip: (state: string) => void
) => {
  const {x, y} = pivot
  const [up, down] = options
  /** How far up or down the end of the lever gets. */
  const reach = 30
  const shadow = draw(svg, 'path', {class: 'rod shade bat'})
  lever.position.copy(at(x, y))

  let start = 0
  const rest = () => (state === up ? -1 : 1)
  /** -1 is fully up, 1 fully down. */
  const lean = (amount: number) => {
    lever.rotation.x = amount * tip
    set(shadow, {d: `M${x} ${y}L${x + 9} ${y + amount * 22 + 13}`})
    changed()
  }
  const settle = () => lean(rest())
  settle()
  return {
    down: (at: Point) => (start = at.y),
    /** It has to be flicked: a tap does nothing but look hopeful. */
    move: (at: Point) => {
      const amount = clamp(rest() + (at.y - start) / 17, -1, 1)
      if (amount * rest() > -0.15) return lean(amount)
      state = state === up ? down : up
      start = at.y
      settle()
      clunk()
      onFlip(state)
    },
    up: settle,
    /** For demonstrations: the flick that leaves it at `goal`. */
    flick: (goal: string): Stroke => ({
      on: svg,
      path: goal === up ? [{x, y: y + reach}, {x, y: y - 24}] : [{x, y: y - reach}, {x, y: y + 26}]
    })
  }
}

export const placeBat = (
  svg: SVGSVGElement, placement: Placement, pivot: Point, settings: Settings, onFlip: (state: string) => void
) => {
  placement.part('toggle', 'nut').position.copy(placement.at(pivot.x, pivot.y))
  return placeLever(svg, placement, placement.part('toggle', 'lever'), pivot, (48 * Math.PI) / 180, settings, onFlip)
}
