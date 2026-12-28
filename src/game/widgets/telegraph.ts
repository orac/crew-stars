// A ship's engine telegraph, for telling the engine room how fast to go. A real one is a whole circle, but half of it says everything.
import {arc, clamp, pointAt, turnBetween} from '../geometry.ts'
import {createDetents} from '../haptics.ts'
import {ding} from '../sound.ts'
import {canvas, dragRound, draw, set} from './parts.ts'
import {control, fixed} from './widget.ts'

/** From left to right. */
const SPEEDS = ['FULL ASTERN', 'HALF ASTERN', 'SLOW ASTERN', 'STOP', 'SLOW AHEAD', 'HALF AHEAD', 'FULL AHEAD'] as const
/** Degrees from one to the next, so that together they fill the half circle. */
const STEP = 180 / SPEEDS.length
/** How far round the first and last are from the top. */
const REACH = 90 - STEP / 2
const angleOf = (stop: number) => STEP * stop - REACH

export const telegraph = control({
  label: 'Telegraph', level: 3, size: 'row', seconds: 16, stateful: true,
  options: fixed(...SPEEDS),
  order: (name, value) => `Ring ${value} on the ${name}`,

  mount(root, {state, options}, emit) {
    const CENTRE = {x: 100, y: 102}
    const {x: CX, y: CY} = CENTRE
    /** How far out things are: the case and the face in it, the bands of speeds and directions, and the end of the grip. */
    const [CASE, FACE, OUTER, INNER, INNERMOST, GRIP] = [88, 77, 74, 50, 32, 101]
    const svg = canvas(root, 200, 113)
    const half = (radius: number, base: string) => `M${CX - radius} ${CY}A${radius} ${radius} 0 0 1 ${CX + radius} ${CY}${base}Z`
    const outside = half(CASE, `v6q0 3-3 3H${CX - CASE + 3}q-3 0-3-3`)
    draw(svg, 'path', {d: outside, transform: 'translate(1.5 2)', opacity: 0.4})
    draw(svg, 'path', {d: outside, fill: 'url(#brass)', class: 'edge'})
    draw(svg, 'path', {d: half(FACE, ''), fill: '#efe7cf', class: 'edge'})

    // The ruling: a box for each speed, and under those a band to either side for its direction.
    const curve = (radius: number, from: number, to: number) => {
      const [start, end] = [pointAt(CENTRE, radius, from), pointAt(CENTRE, radius, to)]
      return `M${start.x} ${start.y}A${radius} ${radius} 0 0 1 ${end.x} ${end.y}`
    }
    const spoke = (angle: number, from: number, to: number) => {
      const [start, end] = [pointAt(CENTRE, from, angle), pointAt(CENTRE, to, angle)]
      return `M${start.x} ${start.y}L${end.x} ${end.y}`
    }
    const edges = options.slice(1).map((_, i) => angleOf(i) + STEP / 2)
    const sides = [[-90, -STEP / 2], [STEP / 2, 90]]
    draw(svg, 'path', {
      class: 'line', fill: 'none',
      d: [
        curve(OUTER, -90, 90),
        ...edges.map(angle => spoke(angle, Math.abs(angle) < STEP ? INNERMOST : INNER, OUTER)),
        ...sides.flatMap(([from, to]) => [curve(INNER, from, to), curve(INNERMOST, from, to)])
      ].join('')
    })

    /** Stands lettering up on the dial, stretched to be tall and narrow. */
    const letter = (text: string, angle: number, radius: number, stretch: number, className: string) => {
      const {x, y} = pointAt(CENTRE, radius, angle)
      draw(svg, 'text', {
        class: `engraved middle ${className}`, y: '.35em', transform: `translate(${x} ${y}) rotate(${angle}) scale(1 ${stretch})`
      }, text)
    }
    // Everything up to a stop is in red.
    options.forEach((option, i) =>
      letter(option.split(' ')[0], angleOf(i), (OUTER + INNER) / 2, 1.35, `speed${i <= options.indexOf('STOP') ? ' astern' : ''}`))
    for (const [word, middle, className] of [['ASTERN', -(90 + STEP / 2) / 2, 'way astern'], ['AHEAD', (90 + STEP / 2) / 2, 'way']] as const) {
      [...word].forEach((char, i) => letter(char, middle + 11.5 * (i - (word.length - 1) / 2), (INNER + INNERMOST) / 2, 1.1, className))
    }

    // The lever forks round whatever it's pointing at, so as not to hide it.
    const fork = `M${CX - 4} ${CY}L${CX - 20} ${CY - 77}L${CX - 20} ${CY - 85}Q${CX} ${CY - 93} ${CX + 20} ${CY - 85}L${CX + 20} ${CY - 77}L${CX + 4} ${CY}Z` +
      `M${CX} ${CY - 13}L${CX + 16.5} ${CY - 76}Q${CX} ${CY - 81} ${CX - 16.5} ${CY - 76}Z`
    const shade = draw(svg, 'path', {d: fork, 'fill-rule': 'evenodd', opacity: 0.3})
    const lever = draw(svg, 'g', {})
    draw(lever, 'rect', {x: CX - 4.5, y: CY - GRIP, width: 9, height: 17, rx: 3, fill: 'url(#brass)', class: 'edge'})
    draw(lever, 'path', {d: fork, 'fill-rule': 'evenodd', fill: 'url(#brass)', class: 'edge'})
    draw(lever, 'circle', {cx: CX, cy: CY, r: 8, fill: 'url(#brass)', class: 'edge'})
    draw(lever, 'circle', {cx: CX, cy: CY, r: 3.5, fill: 'url(#brass)', class: 'edge'})

    let angle = angleOf(options.indexOf(state))
    /** Where the finger has pulled it to, which can be past the end. */
    let pulled = angle
    const movedTo = createDetents(options.indexOf(state))
    const show = () => {
      set(lever, {transform: `rotate(${angle} ${CX} ${CY})`})
      set(shade, {transform: `translate(1.5 2) rotate(${angle} ${CX} ${CY})`})
      movedTo((angle + REACH) / STEP)
    }
    const pull = (to: number) => {
      pulled = to
      angle = clamp(pulled, -REACH, REACH)
      show()
    }
    show()
    dragRound(svg, CENTRE, {
      // Touching another speed goes straight to it; taking hold of the lever doesn't jump.
      down: bearing => pull(Math.abs(turnBetween(angle, bearing)) > STEP / 2 ? bearing : angle),
      move: turn => pull(pulled + turn),
      up: () => {
        const stop = Math.round((angle + REACH) / STEP)
        pull(angleOf(stop))
        ding()
        emit(options[stop])
      }
    })
    return {
      *demo(goal) {
        yield {on: svg, path: arc(CENTRE, CASE, angle, angleOf(options.indexOf(goal)))}
      }
    }
  }
})
