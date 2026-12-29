import {arc, pointAt, turnBetween, wrap} from '../geometry.ts'
import {clunk, tick} from '../sound.ts'
import {canvas, dragRound, draw, set} from './parts.ts'
import {control} from './widget.ts'

/** Clockwise from the top. */
export const POINTS = [
  'NORTH', 'NORTH-EAST', 'EAST', 'SOUTH-EAST', 'SOUTH', 'SOUTH-WEST', 'WEST', 'NORTH-WEST'
]

export const compass = control({
  label: 'Compass', level: 2, size: 'half', seconds: 19, stateful: true, gradual: true,
  hint: 'The knob takes a lot of turning. Let go with the right letter under the arrow.',
  // The ones in between come once the main four are familiar.
  options: (_, practice) => POINTS.filter((_, i) => practice >= 2 || i % 2 === 0),
  order: (name, value) => `Turn the ${name} to ${value}`,

  mount(root, {state, options}, emit) {
    const [CX, CY] = [50, 56]
    const CENTRE = {x: CX, y: CY}
    /** Turns of the knob to go right round the compass. */
    const GEARING = 6
    const step = 360 / options.length
    const svg = canvas(root, 100, 101)
    const spot = (angle: number, radius: number) => {
      const {x, y} = pointAt(CENTRE, radius, angle)
      return `${x} ${y}`
    }
    /** Where the card is turned to when it shows an option. */
    const cardAt = (option: string) => -step * options.indexOf(option)

    draw(svg, 'circle', {cx: CX, cy: CY, r: 42, fill: '#efe7cf'})
    const card = draw(svg, 'g', {class: 'card'})
    for (let i = 0; i < 32; i++) {
      draw(card, 'path', {d: `M${CX} ${CY - 41}v${i % 4 ? 2.5 : 5}`, class: 'hour-mark', transform: `rotate(${11.25 * i} ${CX} ${CY})`})
    }
    options.forEach((option, i) => {
      const name = option.split('-').map(([initial]) => initial).join('')
      draw(card, 'text', {
        x: CX, y: CY - 27.5, transform: `rotate(${step * i} ${CX} ${CY})`,
        class: `engraved middle ${option === 'NORTH' ? 'north ' : ''}point`
      }, name)
    })
    // The casing has a window in it, so only a little of the card shows at a time.
    const EDGE = 58
    draw(svg, 'path', {
      d: `M${CX - 44} ${CY}a44 44 0 1 0 88 0a44 44 0 1 0 -88 0`
        + `M${spot(-EDGE, 40)}A40 40 0 0 1 ${spot(EDGE, 40)}L${spot(EDGE, 26)}A26 26 0 0 0 ${spot(-EDGE, 26)}Z`,
      fill: 'url(#brass)', 'fill-rule': 'evenodd', class: 'edge'
    })
    draw(svg, 'path', {d: `M${CX} ${CY - 38}l-5.5 -11h11Z`, fill: '#c4170a', class: 'edge'})

    draw(svg, 'circle', {cx: CX + 1.5, cy: CY + 2.5, r: 24, fill: '#000', opacity: 0.4})
    const knob = draw(svg, 'g', {})
    draw(knob, 'circle', {cx: CX, cy: CY, r: 24, fill: 'url(#bakelite)', class: 'edge'})
    for (let i = 0; i < 20; i++) {
      draw(knob, 'path', {d: `M${CX} ${CY - 23}v4`, class: 'knurl', transform: `rotate(${18 * i} ${CX} ${CY})`})
    }
    draw(knob, 'circle', {cx: CX, cy: CY - 11, r: 6.5, fill: 'url(#chrome)', class: 'edge'})

    /** How far the knob has been turned, in all. */
    let turned = cardAt(state) * GEARING
    const show = () => {
      set(knob, {transform: `rotate(${turned % 360} ${CX} ${CY})`})
      set(card, {transform: `rotate(${(turned / GEARING) % 360} ${CX} ${CY})`})
    }
    show()
    dragRound(svg, CENTRE, {
      move: turn => {
        const before = turned
        turned += turn
        if (Math.floor(before / 45) !== Math.floor(turned / 45)) tick()
        show()
      },
      up: () => {
        const place = Math.round(-turned / GEARING / step)
        // Settles if it's close, or else waits for another go at the knob.
        if (Math.abs(-turned / GEARING - place * step) > 13) return
        turned = -place * step * GEARING
        show()
        clunk()
        emit(options[wrap(place, options.length)])
      }
    })
    return {
      *demo(goal) {
        const turn = turnBetween(turned / GEARING, cardAt(goal))
        yield {on: svg, path: arc(CENTRE, 15, 0, GEARING * turn)}
      }
    }
  }
})
