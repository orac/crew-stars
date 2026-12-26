import {clamp, distance, minBy, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, drag, draw} from './parts.ts'
import {control, fixed} from './widget.ts'

const MARKS = ['CROSS', 'RING', 'STAR', 'ARROW'] as const

type Vector = [x: number, y: number, z: number]

/** Turns a point about the centre, as if the front were pushed towards (dx, dy). */
const roll = ([x, y, z]: Vector, dx: number, dy: number, angle: number): Vector => {
  const along = x * dx + y * dy
  const shift = along * Math.cos(angle) + z * Math.sin(angle) - along
  return [x + dx * shift, y + dy * shift, z * Math.cos(angle) - along * Math.sin(angle)]
}

export const trackball = control({
  label: 'Trackball', level: 3, size: 'half', seconds: 17, stateful: true,
  hint: 'Roll that mark into the middle, then let go.',
  options: fixed(...MARKS),
  order: (name, value) => `Roll the ${name} to the ${value}`,

  mount(root, {state, options}, emit, signal) {
    const R = 38
    const CENTRE = {x: 50, y: 50}
    const {x: CX, y: CY} = CENTRE
    const svg = canvas(root, 100, 100)
    draw(svg, 'circle', {cx: CX, cy: CY, r: 48, fill: 'url(#steel)', class: 'edge'})
    draw(svg, 'circle', {cx: CX, cy: CY, r: 42, fill: '#0b0b0a'})
    draw(svg, 'circle', {cx: CX, cy: CY, r: R, fill: '#e9e0c6'})

    // Flat drawings of the marks, wrapped onto the ball around their centres.
    const box = (x: number, y: number, w: number, h: number) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
    const loop = (radius: number, inner = radius, points = 24) =>
      Array.from({length: points}, (_, i) => {
        const angle = (i / points) * 2 * Math.PI
        const reach = i % 2 ? inner : radius
        return [reach * Math.sin(angle), -reach * Math.cos(angle)]
      })
    const designs: Record<string, {colour: string; paths: number[][][]}> = {
      CROSS: {colour: '#c4200f', paths: [box(-0.36, -0.12, 0.72, 0.24), box(-0.12, -0.36, 0.24, 0.72)]},
      RING: {colour: '#1f5fb8', paths: [loop(0.36), loop(0.2).reverse()]},
      STAR: {colour: '#1d1e1a', paths: [loop(0.42, 0.17, 10)]},
      ARROW: {
        colour: '#1c7a35',
        paths: [[[0, -0.4], [0.32, -0.02], [0.13, -0.02], [0.13, 0.36], [-0.13, 0.36], [-0.13, -0.02], [-0.32, -0.02]]]
      }
    }

    // Four marks around a pole, near enough that a neighbour is always in view.
    const TILT = 0.84
    const marks = options.map((name, i) => {
      const around = (i * Math.PI) / 2
      const place = ([u, v]: number[]): Vector => {
        const size = Math.hypot(u, v, 1)
        const flat: Vector = [u / size, v / size, 1 / size]
        return roll(flat, Math.cos(around), Math.sin(around), TILT)
      }
      const element = draw(svg, 'path', {fill: designs[name].colour, 'data-mark': name})
      return {name, centre: place([0, 0]), paths: designs[name].paths.map(path => path.map(place)), element}
    })
    type Mark = (typeof marks)[number]
    // Specks make the rolling visible between marks.
    let specks = Array.from({length: 70}, (_, i): Vector => {
      const z = 1 - (2 * (i + 0.5)) / 70
      const flat = Math.sqrt(1 - z * z)
      return [flat * Math.cos(i * 2.4), flat * Math.sin(i * 2.4), z]
    }).filter(speck => marks.every(({centre}) => Math.hypot(...speck.map((n, i) => n - centre[i])) > 0.5))
    const dust = draw(svg, 'path', {class: 'dust'})
    draw(svg, 'circle', {cx: CX, cy: CY, r: R, fill: 'url(#gloss)'})
    draw(svg, 'path', {d: 'M50 28v7M50 65v7M28 50h7M65 50h7', class: 'sight'})

    /** A mark that has gone far enough round the back isn't drawn at all. */
    const inView = ({centre}: Mark) => centre[2] > -0.25
    /** Where the corners of a mark's outline come on the drawing. */
    const outline = (path: Vector[]) =>
      path.map(([x, y, z]) => {
        // Points over the horizon are pulled back to the edge.
        const pull = z < 0 ? 1 / Math.hypot(x, y) : 1
        return {x: (CX + R * x * pull).toFixed(1), y: (CY + R * y * pull).toFixed(1)}
      })
    const show = () => {
      for (const mark of marks) {
        const d = mark.paths.map(path => `M${outline(path).map(({x, y}) => `${x} ${y}`).join('L')}Z`)
        mark.element.setAttribute('d', inView(mark) ? d.join('') : '')
      }
      dust.setAttribute('d', specks.filter(([, , z]) => z > 0.1)
        .map(([x, y]) => `M${(CX + R * x).toFixed(1)} ${(CY + R * y).toFixed(1)}h.01`).join(''))
    }
    const turn = (x: number, y: number, angle: number) => {
      const length = Math.hypot(x, y)
      if (!length) return
      const move = (point: Vector) => roll(point, x / length, y / length, angle)
      for (const mark of marks) {
        mark.centre = move(mark.centre)
        mark.paths = mark.paths.map(path => path.map(move))
      }
      specks = specks.map(move)
    }
    const offCentre = ({centre}: Mark) => Math.acos(clamp(centre[2], -1, 1))

    let frame = 0
    signal.addEventListener('abort', () => cancelAnimationFrame(frame))
    const settle = (mark: Mark) => {
      const [x, y] = mark.centre
      const angle = offCentre(mark)
      turn(-x, -y, angle > 0.02 ? angle * 0.35 : angle)
      show()
      if (angle > 0.02) frame = requestAnimationFrame(() => settle(mark))
    }

    const first = marks.find(({name}) => name === state)!
    turn(-first.centre[0], -first.centre[1], offCentre(first))
    show()
    let last: Point = {x: 0, y: 0}
    drag(svg, {
      down: at => {
        cancelAnimationFrame(frame)
        last = at
      },
      move: at => {
        turn(at.x - last.x, at.y - last.y, distance(at, last) / R)
        last = at
        show()
      },
      up: () => {
        const nearest = minBy(marks, offCentre)
        if (offCentre(nearest) > 0.42) return
        settle(nearest)
        clunk()
        emit(nearest.name)
      }
    })

    /** The middle of the box around a mark, as drawn. */
    const middleOf = ({paths}: Mark) => {
      const corners = paths.flatMap(outline)
      const middle = (values: string[]) => {
        const numbers = values.map(Number)
        return (Math.min(...numbers) + Math.max(...numbers)) / 2
      }
      return {x: middle(corners.map(({x}) => x)), y: middle(corners.map(({y}) => y))}
    }
    return {
      // Drags the mark to the middle, having rolled it round to the front if need be.
      *demo(goal) {
        const mark = marks.find(({name}) => name === goal)!
        for (let tries = 0; tries < 6; tries++) {
          if (!inView(mark)) {
            yield {on: svg, path: [{x: CX - 15, y: CY}, {x: CX + 22, y: CY}]}
            continue
          }
          const at = middleOf(mark)
          if (distance(at, CENTRE) < 6) return
          yield {on: svg, path: [at, {...CENTRE, hold: 150}]}
        }
      }
    }
  }
})
