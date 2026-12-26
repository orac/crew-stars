import {distance, type Point} from '../geometry.ts'
import {tone} from '../sound.ts'
import {canvas, drag, draw, set} from './parts.ts'
import {control, fixed} from './widget.ts'

export const swat = control({
  label: 'Circuits', level: 5, size: 'half', seconds: 17,
  hint: 'Tap the bug three times. It won’t keep still.',
  options: fixed('SWATTED'),
  order: name => `Get the bug out of the ${name}`,

  mount(root, _, emit, signal) {
    /** How many times the bug has to be hit. */
    const BLOWS = 3
    const svg = canvas(root, 120, 72)
    // An open hatch, with a circuit board for the bug to infest.
    draw(svg, 'rect', {x: 1, y: 1, width: 118, height: 70, rx: 4, fill: 'url(#steel)', class: 'edge'})
    draw(svg, 'rect', {x: 6, y: 6, width: 108, height: 60, rx: 2, fill: '#0d3b24', class: 'edge'})
    draw(svg, 'path', {
      d: 'M6 24H34L44 34V66M22 66V44H12M56 6V20L70 34H114M84 66V52L98 40H114M70 66V48', class: 'copper'
    })
    draw(svg, 'path', {d: 'M50 42h16v12h-16zM86 12h20v10h-20z', fill: '#111'})
    const label = draw(svg, 'text', {x: 10, y: 17, class: 'readout small'}, '')
    const bug = draw(svg, 'text', {class: 'bug middle'}, '🐛')
    let at: Point
    let hits = 0
    const scuttle = () => {
      at = {x: 18 + 84 * Math.random(), y: 26 + 30 * Math.random()}
      set(bug, {x: at.x, y: at.y + 9})
    }
    const show = () => (label.textContent = `${hits}/${BLOWS}`)
    scuttle()
    show()
    const timer = setInterval(scuttle, 1100)
    signal.addEventListener('abort', () => clearInterval(timer))
    drag(svg, {
      down: point => {
        if (distance(point, at) > 19) return
        hits++
        tone(500 + 150 * hits, 0.08, 'square')
        scuttle()
        if (hits === BLOWS) {
          hits = 0
          emit('SWATTED')
        }
        show()
      }
    })
    return {
      *demo() {
        // The finger goes wherever the bug is at the time.
        for (let i = 0; i < BLOWS; i++) yield {press: bug}
      }
    }
  }
})
