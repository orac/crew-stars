import {Vector3} from 'three'
import {clamp, minBy} from '../geometry.ts'
import {drawLabels, labelled} from '../labels.ts'
import {clunk} from '../sound.ts'
import icons from '../words/icon-triplets.txt?raw'
import words from '../words/label-triplets.txt?raw'
import {canvas, drag, draw, set} from './parts.ts'
import {control} from './widget.ts'

/**
 * How far out of the panel the middle of the knob is, in the middle and when it's
 * thrown. The arm has to stretch for that, but pointing straight out it doesn't show.
 */
const [OUT, THROWN] = [30, 18]
/** How long the arm is unstretched. */
const ARM = 30
const AHEAD = new Vector3(0, 0, 1)

export const lever = control({
  label: 'Lever', level: 1, size: 'half', seconds: 14, stateful: true,
  options: labelled(words, icons),
  order: (name, value) => `Throw the ${name} to ${value}`,

  mount(root, {state, options}, emit, _signal, stage) {
    const svg = canvas(root, 120, 108)
    // Thrown down, its shadow goes over the edge.
    set(svg, {overflow: 'visible'})
    const PIVOT = {x: 38, y: 54}
    /** How far up or down the knob goes, and the lines for the labels, which it goes well past. */
    const [THROW, LINE] = [37, 27]
    const stops = [-THROW, 0, THROW].map(offset => PIVOT.y + offset)
    const lines = [-LINE, 0, LINE].map(offset => PIVOT.y + offset)
    let y = stops[options.indexOf(state)]
    draw(svg, 'rect', {x: 14, y: 4, width: 48, height: 100, rx: 5, fill: 'url(#steel)', class: 'edge'})
    draw(svg, 'rect', {x: 30, y: 15, width: 27, height: 89, rx: 4, fill: '#000', opacity: 0.35})
    for (const y of lines) draw(svg, 'path', {d: `M62 ${y}h8`, class: 'line'})
    const labels = drawLabels(svg, options, lines.map(y => ({x: 74, y})), 46)
    // Short labels leave room for a bigger lever.
    set(svg, {viewBox: `12 0 ${64 + labels} 108`})
    const shadow = draw(svg, 'circle', {r: 15, fill: '#000', opacity: 0.35})
    const {part, at, changed} = stage.place(svg)
    const pivot = at(PIVOT.x, PIVOT.y)
    for (const name of ['quadrant', 'hub']) part('throw-lever', name).position.copy(pivot)
    const arm = part('throw-lever', 'arm')
    arm.position.copy(pivot)
    const knob = part('throw-lever', 'knob')
    const show = () => {
      const out = OUT + (THROWN - OUT) * ((y - PIVOT.y) / THROW) ** 2
      knob.position.copy(at(PIVOT.x, y, out))
      const reach = knob.position.clone().sub(pivot)
      arm.scale.z = reach.length() / ARM
      arm.quaternion.setFromUnitVectors(AHEAD, reach.normalize())
      knob.quaternion.copy(arm.quaternion)
      set(shadow, {cx: PIVOT.x + out * 0.3, cy: y + out * 0.45})
      changed()
    }
    show()
    drag(svg, {
      move: at => {
        y = clamp(at.y, stops[0], stops[2])
        show()
      },
      up: () => {
        const stop = minBy([0, 1, 2], i => Math.abs(stops[i] - y))
        y = stops[stop]
        show()
        clunk()
        emit(options[stop])
      }
    })
    return {
      *demo(goal) {
        yield {on: svg, path: [{x: PIVOT.x, y}, {x: PIVOT.x, y: stops[options.indexOf(goal)]}]}
      }
    }
  }
})
