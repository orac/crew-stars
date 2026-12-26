import {between, clamp, distance, minBy, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, draw} from './parts.ts'
import {dragStick, drawStick} from './stick.ts'
import {control, fixed} from './widget.ts'

/** In the order they come along the track. */
const POSITIONS = ['REVERSE', 'PARK', 'DRIVE', 'TURBO'] as const

export const automatic = control({
  label: 'Automatic', level: 5, after: 'gearstick', size: 'half', seconds: 16, stateful: true,
  options: fixed(...POSITIONS),
  order: (name, value) => `Put the ${name} in ${value}`,

  mount(root, {state, preview}, emit) {
    const svg = canvas(root, 130, 134)
    // One path with a corner in it: down from reverse is a dead end.
    const [LEFT, RIGHT, TOP] = [54, 98, 42]
    const path: Point[] = [{x: RIGHT, y: 82}, {x: RIGHT, y: TOP}, {x: LEFT, y: TOP}, {x: LEFT, y: 112}]
    const lengths = [40, 44, 70]
    const total = 154
    const stops = [
      {name: 'REVERSE', at: 0}, {name: 'PARK', at: 84}, {name: 'DRIVE', at: 119}, {name: 'TURBO', at: total}
    ]
    const stopFor = (wanted: string) => stops.find(({name}) => name === wanted)!
    const place = (along: number): Point => {
      let i = 0
      while (i < 2 && along > lengths[i]) along -= lengths[i++]
      return between(path[i], path[i + 1], along / lengths[i])
    }
    draw(svg, 'rect', {x: 2, y: 2, width: 126, height: 130, rx: 8, fill: 'url(#steel)', class: 'edge'})
    const track = `M${path.map(({x, y}) => `${x} ${y}`).join('L')}`
    draw(svg, 'path', {d: track, class: 'gate rim'})
    draw(svg, 'path', {d: track, class: 'gate'})
    for (const {name, at} of stops) {
      const {x, y} = place(at)
      const reverse = name === 'REVERSE'
      draw(
        svg, 'text',
        {x: reverse ? x : x - 13, y: reverse ? y + 25 : y + 5, class: `engraved ${reverse ? 'middle' : 'end'}${preview ? '' : ' letter'}`},
        preview ? name : name[0]
      )
    }
    const stick = drawStick(svg, 65)
    draw(stick.knob, 'circle', {cy: -1, r: 4, fill: '#d42d1b', class: 'edge'})

    let along = stopFor(state).at
    const show = () => stick.show(place(along))
    /** Slides along the path for as long as that brings it closer to the finger. */
    const step = (goal: Point) => {
      for (const way of [-1, 1]) {
        while (true) {
          const next = clamp(along + way, 0, total)
          if (next === along || distance(place(next), goal) >= distance(place(along), goal)) break
          along = next
        }
      }
    }
    show()
    dragStick(svg, () => place(along), step, show, () => {
      const stop = minBy(stops, stop => Math.abs(stop.at - along))
      along = stop.at
      show()
      clunk()
      emit(stop.name)
    })
    return {
      // The finger has to go round the corners rather than cut across them.
      *demo(goal) {
        const [, rightCorner, leftCorner] = path
        const end = place(stopFor(goal).at)
        const way = [place(along)]
        if (goal === 'REVERSE') way.push(leftCorner, rightCorner)
        else if (along < stopFor('PARK').at) way.push(rightCorner, leftCorner)
        way.push(end)
        yield {on: svg, path: way}
      }
    }
  }
})
