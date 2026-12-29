// A dive key. There are two in a level, on different panels, and turning one is
// no use without the other. It springs back when released, and fires once per turn.
import {arc, clamp} from '../geometry.ts'
import {clunk, failure} from '../sound.ts'
import {canvas, dragRound, draw, flash} from './parts.ts'
import {control, fixed, type ControlWidget} from './widget.ts'

const NAME = 'Dive Key'

const spec = control({
  label: NAME, name: NAME, level: 7, size: 'half', seconds: 22,
  options: fixed('TURNED'),
  // Unlike any other order, this is for the one who has it as well, so it says who else.
  order: partner => `Turn keys with ${partner}!`,

  mount(root, _, emit) {
    const CENTRE = {x: 50, y: 50}
    const svg = canvas(root, 100, 100)
    draw(svg, 'circle', {cx: 50, cy: 50, r: 47, fill: 'url(#hazard)', class: 'edge'})
    draw(svg, 'circle', {cx: 50, cy: 50, r: 36, fill: 'url(#chrome)', class: 'edge'})
    draw(svg, 'path', {d: 'M74 21A38 38 0 0 1 88 50M81 45L88 52L95 44', class: 'key-arrow'})
    const barrel = draw(svg, 'g', {})
    draw(barrel, 'rect', {x: 43, y: 14, width: 14, height: 72, rx: 7, fill: 'url(#brass)', class: 'edge'})
    draw(barrel, 'rect', {x: 47, y: 20, width: 6, height: 14, rx: 3, fill: '#2b1c05'})
    let angle = 0
    let fired = false
    const show = () => barrel.setAttribute('transform', `rotate(${angle} 50 50)`)
    dragRound(svg, CENTRE, {
      down: () => (fired = false),
      move: turn => {
        angle = clamp(angle + turn, 0, 90)
        show()
        if (angle > 75 && !fired) {
          fired = true
          clunk()
          emit('TURNED')
        }
      },
      up: () => {
        angle = 0
        show()
      }
    })
    return {
      *demo() {
        yield {on: svg, path: arc(CENTRE, 28, 0, 100)}
      }
    }
  }
})

export const key: ControlWidget = {
  ...spec,
  lesson: (random, partner = 'somebody') => ({
    ...spec.lesson(random),
    orders: [spec.order(partner, 'TURNED')],
    hint: `You and ${partner} have a key each. Turn them at the same moment: count down out loud!`
  })
}

/** Says, on the key's own nameplate, that the other one wasn't turned with it. */
export const showDesync = (cell: HTMLElement) => {
  const plate = cell.querySelector('h3')!
  plate.textContent = 'Not together!'
  // Not for so long that it's still there when they get it right.
  setTimeout(() => (plate.textContent = NAME), 1200)
  flash(cell, 'bad')
  failure()
}
