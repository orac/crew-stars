import {arc, bearingOf, turnBetween} from '../geometry.ts'
import {tone} from '../sound.ts'
import {canvas, drag, draw} from './parts.ts'
import {control, fixed} from './widget.ts'

export const crank = control({
  label: 'Winch', level: 3, size: 'half', seconds: 17,
  hint: 'Drag the handle round. Keep count, and let go after the last turn. Too many, and you have to start again.',
  options: fixed('2', '3', '4', '5'),
  order: (name, value) => `Crank the ${name} ${value} turns`,

  mount(root, _, emit) {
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
    draw(svg, 'circle', {cx: CENTRE.x, cy: CENTRE.y, r: 6, fill: 'url(#steel)', class: 'edge'})

    let last = 0
    let turned = 0
    let turns = 0
    drag(svg, {
      down: at => {
        last = bearingOf(at, CENTRE)
        turned = turns = 0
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
          tone(200 + turns * 60, 0.1)
        }
      },
      // It never says how many so far, as counting is the player's job. Nor does it
      // report until they let go, or going past the right number would do.
      up: cancelled => {
        if (turns && !cancelled) emit(`${turns}`)
      }
    })
    return {
      *demo(goal) {
        // A few degrees over, so that the last turn is sure to count.
        yield {on: svg, path: arc(CENTRE, ARM, 0, 360 * Number(goal) + 8)}
      }
    }
  }
})
