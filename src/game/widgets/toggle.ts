import {drawLabels, labelled} from '../labels.ts'
import icons from '../words/icon-pairs.txt?raw'
import words from '../words/label-pairs.txt?raw'
import {canvas, drag} from './parts.ts'
import {placeBat} from './switch.ts'
import {control} from './widget.ts'

const PIVOT = {x: 52, y: 56}

export const toggle = control({
  label: 'Toggle', level: 1, twin: 'neon', size: 'half', seconds: 14, stateful: true,
  options: labelled(words, icons),
  order: (name, value) => `Flip the ${name} to ${value}`,

  mount(root, settings, emit, _signal, stage) {
    const svg = canvas(root, 72, 116, 16)
    drawLabels(svg, settings.options, [-44, 46].map(offset => ({x: PIVOT.x, y: PIVOT.y + offset})), 70, 'middle')
    const lever = placeBat(svg, stage.place(svg), PIVOT, settings, emit)
    drag(svg, lever)
    return {
      *demo(goal) {
        yield lever.flick(goal)
      }
    }
  }
})
