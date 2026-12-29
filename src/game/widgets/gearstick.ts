import {distance} from '../geometry.ts'
import {canvas, draw} from './parts.ts'
import {fitStick, type Stretch} from './stick.ts'
import {control, fixed} from './widget.ts'

const GEARS = ['1ST', '2ND', '3RD', '4TH', '5TH', 'REVERSE', 'NEUTRAL'] as const

export const gearstick = control({
  label: 'Gearstick', level: 3, size: 'half', seconds: 16, stateful: true,
  options: fixed(...GEARS),
  order: (name, value) => `Shift the ${name} into ${value}`,

  mount(root, {state, options}, emit, _signal, stage) {
    const HOME = {name: 'NEUTRAL', x: 54, y: 60}
    const APART = 25
    const [TOP, BOTTOM] = [HOME.y - APART, HOME.y + APART]
    const columns = [HOME.x - APART, HOME.x, HOME.x + APART]
    // In the corner gears, the knob hangs over the edge a little.
    const svg = canvas(root, 88, 120, 10)
    const gears = options
      .filter(name => name !== 'NEUTRAL')
      .map((name, i) => ({name, x: columns[i >> 1], y: i % 2 ? BOTTOM : TOP}))
    const track: Stretch[] = [
      [{x: columns[0], y: HOME.y}, {x: columns[2], y: HOME.y}],
      ...columns.map((x): Stretch => [{x, y: TOP}, {x, y: BOTTOM}])
    ]
    for (const {name, x, y} of gears) {
      draw(svg, 'text', {x, y: y === TOP ? TOP - 9 : BOTTOM + 19, class: 'engraved middle'}, name === 'REVERSE' ? 'R' : name[0])
    }
    for (const x of [-0.5, 0.5]) draw(svg, 'text', {x: HOME.x + x * APART, y: HOME.y - 9, class: 'engraved middle small'}, 'N')
    const stick = fitStick(svg, stage, {
      middle: HOME,
      track,
      start: gears.find(({name}) => name === state) ?? HOME,
      settle: foot => gears.find(gear => distance(gear, foot) < 13) ?? HOME
    }, ({name}) => emit(name))
    return {
      // Out to neutral, along to the gear's column, and into it.
      *demo(goal) {
        const from = gears.find(({name}) => name === state) ?? HOME
        const gear = gears.find(({name}) => name === goal)
        yield stick.along([{x: from.x, y: HOME.y}, ...(gear ? [{x: gear.x, y: HOME.y}, gear] : [HOME])])
      }
    }
  }
})
