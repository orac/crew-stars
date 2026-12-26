// The stick that gearsticks and automatics are shifted with.
import {walk, type Point} from '../geometry.ts'
import {drag, draw, set} from './parts.ts'

/** A stick seen from above and in front: it comes out of the track and leans over it. */
export const drawStick = (svg: SVGSVGElement, middle: number) => {
  const collar = draw(svg, 'ellipse', {rx: 8, ry: 5.5, fill: '#2b2d2c', class: 'edge'})
  const shadow = draw(svg, 'path', {class: 'rod shade'})
  const rod = draw(svg, 'path', {class: 'rod'})
  const shine = draw(svg, 'path', {class: 'rod shine'})
  const knob = draw(svg, 'g', {})
  draw(knob, 'circle', {r: 13, fill: 'url(#bakelite)', class: 'edge'})
  return {
    knob,
    /** Puts the foot of the stick somewhere on the track. */
    show({x, y}: Point) {
      const top = {x: x + (x - middle) * 0.16, y: y - 25}
      set(collar, {cx: x, cy: y})
      set(rod, {d: `M${x} ${y}L${top.x} ${top.y}`})
      set(shine, {d: `M${x - 1.5} ${y}L${top.x - 1.5} ${top.y}`})
      set(shadow, {d: `M${x} ${y}L${x + 15} ${y - 7}`})
      set(knob, {transform: `translate(${top.x} ${top.y})`})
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
