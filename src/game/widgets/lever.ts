import {clamp, minBy} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, drag, draw, set} from './parts.ts'
import {control, fixed} from './widget.ts'

export const lever = control({
  label: 'Lever', level: 1, size: 'half', seconds: 14, stateful: true,
  options: fixed('UP', 'MIDDLE', 'DOWN'),
  order: (name, value) => `Throw the ${name} ${value}`,

  mount(root, {state, options}, emit) {
    const svg = canvas(root, 120, 108)
    const stops = [20, 54, 88]
    /** Where the middle of the knob is, side to side. */
    const BALL_X = 38
    let y = stops[options.indexOf(state)]
    draw(svg, 'rect', {x: 14, y: 4, width: 48, height: 100, rx: 5, fill: 'url(#steel)', class: 'edge'})
    draw(svg, 'rect', {x: 33, y: 12, width: 10, height: 84, rx: 5, class: 'well'})
    options.forEach((option, i) => {
      draw(svg, 'path', {d: `M62 ${stops[i]}h8`, class: 'line'})
      draw(svg, 'text', {x: 74, y: stops[i] + 4, class: 'engraved'}, option)
    })
    const arm = draw(svg, 'path', {class: 'rod'})
    const shadow = draw(svg, 'ellipse', {cx: BALL_X + 5, rx: 17, ry: 14, fill: '#000', opacity: 0.35})
    const ball = draw(svg, 'circle', {cx: BALL_X, r: 16, fill: 'url(#redball)', class: 'edge'})
    const show = () => {
      set(arm, {d: `M${BALL_X} 54L${BALL_X} ${y}`})
      set(shadow, {cy: y + 7})
      set(ball, {cy: y})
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
        yield {on: svg, path: [{x: BALL_X, y}, {x: BALL_X, y: stops[options.indexOf(goal)]}]}
      }
    }
  }
})
