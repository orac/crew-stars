// The stick that gearsticks and automatics are shifted with.
import {Vector3} from 'three'
import type {Stage} from '../../gfx/stage.ts'
import {walk, type Point} from '../geometry.ts'
import {drag, draw, set} from './parts.ts'

/** How far out of the panel the middle of the knob is, and how long the rod is unstretched. */
const [OUT, ROD] = [30, 30]
const AHEAD = new Vector3(0, 0, 1)

/** A stick that comes out of the track and leans over it, away from the `middle`. */
export const placeStick = (svg: SVGSVGElement, stage: Stage, middle: number, cap: 'cap_gears' | 'cap_auto') => {
  const shadow = draw(svg, 'path', {class: 'rod shade'})
  const {part, at, changed} = stage.place(svg)
  const collar = part('shift-stick', 'collar')
  const rod = part('shift-stick', 'rod')
  const knob = part('shift-stick', 'knob')
  part('shift-stick', cap, knob)
  return {
    /** Puts the foot of the stick somewhere on the track. */
    show({x, y}: Point) {
      const foot = at(x, y)
      const top = at(x + (x - middle) * 0.16, y - 25, OUT)
      const reach = top.clone().sub(foot)
      collar.position.copy(foot)
      knob.position.copy(top)
      rod.position.copy(foot)
      rod.scale.z = reach.length() / ROD
      rod.quaternion.setFromUnitVectors(AHEAD, reach.normalize())
      set(shadow, {d: `M${x} ${y}L${x + 15} ${y - 7}`})
      changed()
    }
  }
}

/** Calls `step` with points no more than a few units apart, so a flick can't jump the track. */
export const dragStick = (
  svg: SVGSVGElement, at: () => Point, step: (goal: Point) => void, show: () => void, up: () => void
) => {
  let last: Point = {x: 0, y: 0}
  let grip: Point = {x: 0, y: 0}
  drag(svg, {
    // Wherever you take hold, the stick moves with you rather than jumping.
    down: finger => {
      last = at()
      grip = {x: finger.x - last.x, y: finger.y - last.y}
    },
    move: finger => {
      const goal = {x: finger.x - grip.x, y: finger.y - grip.y}
      walk(last, goal, 3).forEach(step)
      last = goal
      show()
    },
    up
  })
}
