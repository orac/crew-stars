import {arc, bearingOf, turnBetween} from '../geometry.ts'
import {tone} from '../sound.ts'
import {canvas, drag, draw, idler} from './parts.ts'
import {control, fixed} from './widget.ts'

export const crank = control({
  label: 'Winch', level: 3, size: 'half', seconds: 17, gradual: true,
  hint: 'Drag the handle round. If you stop, it goes back to 0.',
  options: fixed('2', '3', '4', '5'),
  order: (name, value) => `Crank the ${name} ${value} turns`,

  mount(root, _, emit, signal) {
    const CENTRE = {x: 50, y: 50}
    /** From the centre to the middle of the handle's knob. */
    const ARM = 33
    const svg = canvas(root, 100, 100)
    draw(svg, 'circle', {cx: CENTRE.x, cy: CENTRE.y, r: 46, fill: 'url(#steel)', class: 'edge'})
    draw(svg, 'circle', {cx: CENTRE.x, cy: CENTRE.y, r: 40, class: 'well'})
    const arm = draw(svg, 'g', {})
    draw(arm, 'path', {d: 'M42 52L45 16H55L58 52Z', fill: 'url(#chrome)', class: 'edge'})
    draw(arm, 'circle', {cx: CENTRE.x, cy: CENTRE.y - ARM, r: 13, fill: 'url(#redball)', class: 'edge'})
    draw(svg, 'circle', {cx: CENTRE.x, cy: CENTRE.y, r: 16, fill: 'url(#chrome)', class: 'edge'})
    draw(svg, 'rect', {x: 40, y: 41, width: 20, height: 18, rx: 2, fill: '#120400'})
    const label = draw(svg, 'text', {x: CENTRE.x, y: 56.5, class: 'readout middle'}, '0')

    let last = 0
    let turned = 0
    let turns = 0
    const idle = idler(2000, signal, () => {
      turned = turns = 0
      label.textContent = '0'
    })
    drag(svg, {
      down: at => {
        last = bearingOf(at, CENTRE)
        idle.stop()
      },
      move: at => {
        const now = bearingOf(at, CENTRE)
        // The short way round, so that crossing the top doesn't undo a turn.
        turned += turnBetween(last, now)
        last = now
        arm.setAttribute('transform', `rotate(${now} ${CENTRE.x} ${CENTRE.y})`)
        const complete = Math.floor(Math.abs(turned) / 360)
        if (complete > turns) {
          turns = complete
          label.textContent = `${turns}`
          tone(200 + turns * 60, 0.1)
          emit(`${turns}`)
        }
      },
      up: () => idle.restart()
    })
    return {
      *demo(goal) {
        // A few degrees over, so that the last turn is sure to count.
        yield {on: svg, path: arc(CENTRE, ARM, 0, 360 * Number(goal) + 8)}
      }
    }
  }
})
