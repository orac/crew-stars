import {arc, clamp, distance, turnBetween} from '../geometry.ts'
import {createDetents} from '../haptics.ts'
import {tick} from '../sound.ts'
import {canvas, dragRound, draw} from './parts.ts'
import {control, fixed} from './widget.ts'

/** How far round the first and last numbers are from the top, in degrees. */
const REACH = 135

export const dial = control({
  label: 'Dial', level: 1, size: 'half', seconds: 15, stateful: true,
  options: fixed('1', '2', '3', '4', '5', '6', '7', '8'),
  order: (name, value) => `Turn the ${name} to ${value}`,

  mount(root, {state, options}, emit) {
    // Like a knob on an amplifier, it stops at each end, with a gap at the bottom.
    const svg = canvas(root, 100, 90)
    const CENTRE = {x: 50, y: 50}
    const KNOB = 31
    const step = (2 * REACH) / (options.length - 1)
    const angleOf = (stop: number) => step * stop - REACH
    const within = (angle: number) => clamp(angle, -REACH, REACH)
    let angle = angleOf(options.indexOf(state))
    /** Where the finger has turned it to, which can be past the end. */
    let pulled = angle
    options.forEach((option, i) => {
      const turn = angleOf(i)
      const radians = (turn * Math.PI) / 180
      draw(svg, 'text', {
        x: 50 + 43 * Math.sin(radians), y: 50 - 43 * Math.cos(radians) + 4.5, class: 'engraved middle'
      }, option)
      draw(svg, 'path', {d: 'M50 16.5V13', class: 'line', transform: `rotate(${turn} 50 50)`})
    })
    draw(svg, 'circle', {cx: 52, cy: 54, r: KNOB, fill: '#000', opacity: 0.35})
    draw(svg, 'circle', {cx: 50, cy: 50, r: KNOB, fill: 'url(#chrome)', class: 'edge'})
    draw(svg, 'circle', {cx: 50, cy: 50, r: 28, fill: 'url(#bakelite)'})
    const knob = draw(svg, 'g', {class: 'knob'})
    draw(knob, 'path', {d: 'M41 74L43 22Q50 17 57 22L59 74Q50 80 41 74Z', fill: 'url(#fader)', class: 'edge'})
    draw(knob, 'path', {d: 'M50 42V22', stroke: '#fff', 'stroke-width': 3.5, 'stroke-linecap': 'round'})
    const turnedTo = createDetents(options.indexOf(state))
    const show = () => {
      knob.setAttribute('transform', `rotate(${angle} 50 50)`)
      turnedTo((angle + REACH) / step)
    }
    show()
    dragRound(svg, CENTRE, {
      // Touching a number turns straight to it; grabbing the knob doesn't jump.
      down: (bearing, at) => {
        pulled = distance(at, CENTRE) > KNOB ? turnBetween(0, bearing) : angle
        angle = within(pulled)
        show()
      },
      move: turn => {
        pulled += turn
        angle = within(pulled)
        show()
      },
      up: () => {
        const stop = Math.round((angle + REACH) / step)
        angle = angleOf(stop)
        show()
        tick()
        emit(options[stop])
      }
    })
    return {
      *demo(goal) {
        // By the edge of the knob, so that it's taken hold of rather than turned at once.
        yield {on: svg, path: arc(CENTRE, KNOB - 1, angle, angleOf(options.indexOf(goal)))}
      }
    }
  }
})
