// The stick that gearsticks and automatics are shifted with, and the track cut in the panel for it.
import {Vector3} from 'three'
import type {Stage} from '../../gfx/stage.ts'
import {between, clamp, clearance, distance, minBy, walk, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {drag, draw, set} from './parts.ts'
import type {Stroke} from './widget.ts'

/** A straight piece of the track, level or upright. Those that meet can be passed between. */
export type Stretch = [Point, Point]
type Stop = Point & {name: string}

/** How far out of the panel the middle of the knob is, and how far behind it the stick pivots. */
const [OUT, BEHIND] = [40, 80]
/** How much higher than its foot the knob is, even in the middle, so that you can see there's a stick. */
const LEAN = 10
/** How near a turning you have to be to take it. */
const SLACK = 6
const AHEAD = new Vector3(0, 0, 1)

/** Each track's mask needs an id of its own. */
let tracks = 0

/** Cuts the track, and returns something to draw in that only shows through it. */
const cut = (svg: SVGSVGElement, track: Stretch[]) => {
  const d = track.map(([a, b]) => `M${a.x} ${a.y}L${b.x} ${b.y}`).join('')
  const id = `track-${++tracks}`
  draw(draw(svg, 'mask', {id, maskUnits: 'userSpaceOnUse'}), 'path', {d, class: 'gate hole'})
  draw(svg, 'path', {d, class: 'gate lip', transform: 'translate(0.5 1)'})
  draw(svg, 'path', {d, class: 'gate wall'})
  const inside = draw(svg, 'g', {mask: `url(#${id})`})
  draw(inside, 'path', {d, class: 'gate', transform: 'translate(-1 -1.6)'})
  return inside
}

/**
 * Puts a stick through a track around `middle`, starting at `start`. When it's let go, `settle` says
 * which stop it drops into, and `onStop` hears of it.
 */
export const fitStick = <S extends Stop>(
  svg: SVGSVGElement,
  stage: Stage,
  {middle, track, start, settle, button = false}: {
    middle: Point; track: Stretch[]; start: Point; settle: (foot: Point) => S; button?: boolean
  },
  onStop: (stop: S) => void
) => {
  // The knob's shadow can fall over the edge.
  set(svg, {overflow: 'visible'})
  const pivot = {x: middle.x, y: middle.y + (LEAN * BEHIND) / OUT}
  /** Where the knob is when the stick crosses the panel at `foot`, and the other way about. */
  const knobFor = (foot: Point) => between(pivot, foot, 1 + OUT / BEHIND)
  const footFor = (knob: Point) => between(pivot, knob, 1 / (1 + OUT / BEHIND))

  const inside = cut(svg, track)
  const dusk = draw(inside, 'linearGradient', {id: `stem-${tracks}`, gradientUnits: 'userSpaceOnUse'})
  draw(dusk, 'stop', {offset: 0, 'stop-color': '#80868a'})
  draw(dusk, 'stop', {offset: 0.45, 'stop-color': '#0d0d0b'})
  const stem = draw(inside, 'line', {stroke: `url(#stem-${tracks})`, 'stroke-width': 5.6})
  const shadow = draw(svg, 'g', {opacity: 0.35})
  const [rodShadow, knobShadow] = [draw(shadow, 'line', {stroke: '#000', 'stroke-width': 6}), draw(shadow, 'circle', {r: 12})]

  const {part, at, changed} = stage.place(svg)
  const rod = part('shift-stick', 'rod')
  const knob = part('shift-stick', 'knob')
  if (button) part('shift-stick', 'button', knob)

  let foot: Point = {x: start.x, y: start.y}
  const show = () => {
    const top = knobFor(foot)
    rod.position.copy(at(foot.x, foot.y))
    knob.position.copy(at(top.x, top.y, OUT))
    const reach = knob.position.clone().sub(rod.position)
    rod.scale.z = reach.length() / OUT
    rod.quaternion.setFromUnitVectors(AHEAD, reach.normalize())
    knob.quaternion.copy(rod.quaternion)
    const ends = {x1: foot.x, y1: foot.y, x2: pivot.x, y2: pivot.y}
    set(dusk, ends)
    set(stem, ends)
    const cast = {x: top.x + OUT * 0.4, y: top.y + OUT * 0.6}
    set(rodShadow, {x1: foot.x, y1: foot.y, x2: cast.x, y2: cast.y})
    set(knobShadow, {cx: cast.x, cy: cast.y})
    changed()
  }
  show()

  /** Moves as near to `goal` as the track around the foot allows. */
  const step = (goal: Point) => {
    const near = track.filter(([a, b]) => clearance(foot, a, b) <= SLACK).map(([a, b]) => ({
      x: clamp(goal.x, Math.min(a.x, b.x), Math.max(a.x, b.x)),
      y: clamp(goal.y, Math.min(a.y, b.y), Math.max(a.y, b.y))
    }))
    foot = minBy(near, point => distance(point, goal))
  }

  let last: Point = foot
  let grip: Point = foot
  drag(svg, {
    // Wherever you take hold, the stick moves with you rather than jumping.
    down: finger => {
      const top = knobFor(foot)
      last = foot
      grip = {x: finger.x - top.x, y: finger.y - top.y}
    },
    move: finger => {
      const goal = footFor({x: finger.x - grip.x, y: finger.y - grip.y})
      // Small steps, so that a flick can't jump the track.
      walk(last, goal, 2).forEach(step)
      last = goal
      show()
    },
    up: () => {
      const stop = settle(foot)
      foot = {x: stop.x, y: stop.y}
      show()
      clunk()
      onStop(stop)
    }
  })
  return {
    /** For demonstrations: takes the knob by way of these places on the track. */
    along: (route: Point[]): Stroke => ({on: svg, path: [foot, ...route].map(knobFor)})
  }
}
