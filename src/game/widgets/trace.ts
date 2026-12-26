import {walk, type Point} from '../geometry.ts'
import {shuffle} from '../random.ts'
import {createMatcher, OUTLINES} from '../shapes.ts'
import {tone} from '../sound.ts'
import {canvas, drag, draw} from './parts.ts'
import {control} from './widget.ts'

export const SHAPES = [
  'CIRCLE', 'TRIANGLE', 'SQUARE', 'STAR', 'HEART', 'LIGHTNING', 'WAVE', 'INFINITY'
] as const

export const trace = control({
  label: 'Sonar Screen', level: 2, size: 'block', seconds: 19,
  hint: 'Draw over the whole of that outline. The others are only there to confuse you.',
  options: random => shuffle(SHAPES, random).slice(0, 3),
  order: (name, value) => `Trace the ${value} on the ${name}`,

  mount(root, {options}, emit) {
    root.classList.add('scope')
    const svg = canvas(root, 100, 100)
    options.forEach((name, i) => {
      draw(svg, 'path', {
        d: `M${OUTLINES[name].map(({x, y}) => `${x} ${y}`).join('L')}`,
        class: `outline style-${i}`,
        'aria-label': name
      })
    })
    const ink = draw(svg, 'path', {class: 'ink'})
    const missed = draw(svg, 'path', {class: 'missed'})
    const matcher = createMatcher(options)
    let strokes = ''
    let last: Point | null = null
    let lifted = 0

    const restart = () => {
      matcher.reset()
      strokes = ''
      last = null
      ink.setAttribute('d', '')
      missed.setAttribute('d', '')
    }

    drag(svg, {
      down: at => {
        // Lifting a finger for a moment is fine; coming back later starts afresh.
        if (performance.now() - lifted > 2500) restart()
        strokes += `M${at.x} ${at.y}`
        last = at
      },
      move: at => {
        if (!last) return // The stroke has finished or failed; wait for a new one.
        for (const point of walk(last, at, 3)) {
          const result = matcher.visit(point)
          if (!result) continue
          if (result === 'STRAY') {
            tone(140, 0.15, 'sawtooth')
          } else {
            tone(1000, 0.2)
            emit(result)
          }
          return restart()
        }
        last = at
        strokes += `L${at.x} ${at.y}`
        ink.setAttribute('d', strokes)
        // Nearly there: point out any bits that were skipped.
        missed.setAttribute('d', matcher.remaining().map(({x, y}) => `M${x} ${y}h.01`).join(''))
      },
      up: () => {
        last = null
        lifted = performance.now()
      }
    })
    return {
      *demo(goal) {
        yield {on: svg, path: OUTLINES[goal]}
      }
    }
  }
})
