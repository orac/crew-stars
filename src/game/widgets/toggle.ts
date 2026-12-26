import {canvas, drag} from './parts.ts'
import {drawSwitch} from './switch.ts'
import {control, fixed} from './widget.ts'

export const toggle = control({
  label: 'Lights', level: 1, size: 'half', seconds: 14, stateful: true,
  options: fixed('ON', 'OFF'),
  order: (name, value) => `Switch ${value} the ${name}`,

  mount(root, {state}, emit) {
    const svg = canvas(root, 104, 108)
    const lever = drawSwitch(svg, state, emit)
    drag(svg, lever)
    return {
      *demo(goal) {
        yield lever.flick(goal)
      }
    }
  }
})
