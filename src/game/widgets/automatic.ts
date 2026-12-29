import {distance, minBy, type Point} from '../geometry.ts'
import {canvas, draw} from './parts.ts'
import {fitStick} from './stick.ts'
import {control, fixed} from './widget.ts'

const POSITIONS = ['REVERSE', 'PARK', 'DRIVE', 'TURBO'] as const

export const automatic = control({
  label: 'Automatic', level: 5, after: 'gearstick', size: 'half', seconds: 16, stateful: true,
  options: fixed(...POSITIONS),
  order: (name, value) => `Put the ${name} in ${value}`,

  mount(root, {state, preview}, emit, _signal, stage) {
    // Whole words need more room.
    const [MAIN, WIDTH, LEFT] = preview ? [60, 134, 0] : [46, 64, 22]
    const svg = canvas(root, WIDTH, 122, LEFT)
    // Straight down from park to turbo, but reverse is off to the side of park.
    const SIDE = MAIN + 16
    const [park, drive, turbo, reverse] = [
      {name: 'PARK', x: MAIN, y: 39}, {name: 'DRIVE', x: MAIN, y: 66},
      {name: 'TURBO', x: MAIN, y: 93}, {name: 'REVERSE', x: SIDE, y: 59}
    ]
    const stops = [park, drive, turbo, reverse]
    const turning = {x: SIDE, y: park.y}
    for (const {name, x, y} of stops) {
      const aside = x === SIDE
      draw(
        svg, 'text',
        {x: x + (aside ? 11 : -11), y: y + (preview ? 5 : 6.5), class: `engraved${aside ? '' : ' end'}${preview ? '' : ' letter'}`},
        preview ? name : name[0]
      )
    }
    const start = stops.find(({name}) => name === state)!
    const stick = fitStick(svg, stage, {
      middle: {x: (MAIN + SIDE) / 2, y: drive.y},
      track: [[park, turbo], [park, turning], [turning, reverse]],
      start,
      settle: foot => minBy(stops, stop => distance(stop, foot)),
      button: true
    }, ({name}) => emit(name))
    return {
      // The finger has to go round the corners rather than cut across them.
      *demo(goal) {
        const end = stops.find(({name}) => name === goal)!
        const corners: Point[] = [turning, park]
        if (start.x === end.x) corners.length = 0
        else if (end === reverse) corners.reverse()
        yield stick.along([...corners, end])
      }
    }
  }
})
