import {clamp} from '../geometry.ts'
import {createDetents} from '../haptics.ts'
import {tick} from '../sound.ts'
import {canvas, drag, draw} from './parts.ts'
import {control, fixed} from './widget.ts'

export const slider = control({
  label: 'Fader', level: 1, size: 'half', seconds: 14, stateful: true,
  options: fixed('0', '1', '2', '3', '4', '5'),
  order: (name, value) => `Slide the ${name} to ${value}`,

  mount(root, {state, options}, emit) {
    const svg = canvas(root, 140, 84)
    const [left, span] = [16, 108]
    const gap = span / (options.length - 1)
    /** The slot the cap slides along. */
    const SLOT = {y: 32, height: 8}
    let x = left + gap * options.indexOf(state)
    options.forEach((option, i) => {
      draw(svg, 'path', {d: `M${left + gap * i} 14V58`, class: 'line'})
      draw(svg, 'text', {x: left + gap * i, y: 78, class: 'engraved middle'}, option)
    })
    draw(svg, 'rect', {x: 6, y: SLOT.y, width: 128, height: SLOT.height, rx: 4, class: 'well'})
    // A mixing-desk fader cap.
    const handle = draw(svg, 'g', {})
    draw(handle, 'rect', {x: -9, y: 14, width: 24, height: 50, rx: 3, fill: '#000', opacity: 0.35})
    draw(handle, 'rect', {x: -12, y: 10, width: 24, height: 50, rx: 3, fill: 'url(#fader)', class: 'edge'})
    draw(handle, 'path', {d: 'M0 11V59', stroke: '#fff', 'stroke-width': 2.5})
    const slidTo = createDetents(options.indexOf(state))
    const show = () => {
      handle.setAttribute('transform', `translate(${x} 0)`)
      slidTo((x - left) / gap)
    }
    show()
    drag(svg, {
      move: at => {
        x = clamp(at.x, left, left + span)
        show()
      },
      up: () => {
        const stop = Math.round((x - left) / gap)
        x = left + gap * stop
        show()
        tick()
        emit(options[stop])
      }
    })
    return {
      *demo(goal) {
        const y = SLOT.y + SLOT.height / 2
        yield {on: svg, path: [{x, y}, {x: left + gap * options.indexOf(goal), y}]}
      }
    }
  }
})
