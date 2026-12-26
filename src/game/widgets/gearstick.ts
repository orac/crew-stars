import {clamp, distance, minBy, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, draw} from './parts.ts'
import {dragStick, drawStick} from './stick.ts'
import {control, fixed} from './widget.ts'

const GEARS = ['1ST', '2ND', '3RD', '4TH', '5TH', 'REVERSE', 'NEUTRAL'] as const

export const gearstick = control({
  label: 'Gearstick', level: 3, size: 'half', seconds: 16, stateful: true,
  options: fixed(...GEARS),
  order: (name, value) => `Shift the ${name} into ${value}`,

  mount(root, {state, options}, emit) {
    const [TOP, NEUTRAL, BOTTOM] = [45, 73, 101]
    const columns = [24, 60, 96]
    const HOME = {x: columns[1], y: NEUTRAL}
    const svg = canvas(root, 120, 134)
    const gears = options
      .filter(name => name !== 'NEUTRAL')
      .map((name, i) => ({name, x: columns[i >> 1], y: i % 2 ? BOTTOM : TOP}))
    draw(svg, 'rect', {x: 2, y: 2, width: 116, height: 130, rx: 8, fill: 'url(#steel)', class: 'edge'})
    const track = `M${columns[0]} ${NEUTRAL}H${columns[2]}${columns.map(x => `M${x} ${TOP}V${BOTTOM}`).join('')}`
    draw(svg, 'path', {d: track, class: 'gate rim'})
    draw(svg, 'path', {d: track, class: 'gate'})
    for (const {name, x, y} of gears) {
      draw(svg, 'text', {x, y: y === TOP ? 30 : 126, class: 'engraved middle'}, name === 'REVERSE' ? 'R' : name[0])
    }
    for (const x of [42, 78]) draw(svg, 'text', {x, y: 61, class: 'engraved middle small'}, 'N')
    const stick = drawStick(svg, HOME.x)
    draw(stick.knob, 'path', {d: 'M-5 -5V5M0 -5V5M5 -5V5M-5 0H5', stroke: '#fff', 'stroke-width': 1.4})

    let {x, y} = gears.find(({name}) => name === state) ?? HOME
    const show = () => stick.show({x, y})
    /** Moves towards the finger, but only along the track. */
    const step = (at: Point) => {
      if (y !== NEUTRAL) y = Math.abs(at.y - NEUTRAL) < 11 ? NEUTRAL : clamp(at.y, TOP, BOTTOM)
      if (y !== NEUTRAL) return
      const column = minBy(columns, column => Math.abs(column - at.x))
      x = clamp(at.x, columns[0], columns[2])
      if (Math.abs(at.y - NEUTRAL) >= 11 && Math.abs(x - column) <= 11) {
        x = column
        y = clamp(at.y, TOP, BOTTOM)
      }
    }
    show()
    dragStick(svg, () => ({x, y}), step, show, () => {
      const gear = gears.find(gear => distance(gear, {x, y}) < 15)
      ;({x, y} = gear ?? HOME)
      show()
      clunk()
      emit(gear?.name ?? 'NEUTRAL')
    })
    return {
      // Out to neutral, along to the gear's column, and into it.
      *demo(goal) {
        const gear = gears.find(({name}) => name === goal)
        const path = [{x, y}, {x, y: NEUTRAL}]
        if (gear) path.push({x: gear.x, y: NEUTRAL}, gear)
        yield {on: svg, path}
      }
    }
  }
})
