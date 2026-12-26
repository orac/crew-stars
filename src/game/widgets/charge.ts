import {tone} from '../sound.ts'
import {canvas, drag, draw} from './parts.ts'
import {control, fixed} from './widget.ts'

const CHARGES = ['LOW', 'HIGH', 'MAX'] as const

export const charge = control({
  label: 'Battery', level: 5, size: 'half', seconds: 17,
  hint: 'Hold it down, and let go in the right zone.',
  options: fixed(...CHARGES),
  order: (name, value) => `Charge the ${name} to ${value}`,

  mount(root, _, emit, signal) {
    const svg = canvas(root, 120, 62)
    const fullMs = 2600
    /** The tube's glass, and the bar of plasma in it. */
    const [LEFT, WIDTH, TOP, HEIGHT] = [6, 108, 21, 34]
    /** The bottom one charges nothing, and each of the rest is one of the charges. */
    const ZONES = CHARGES.length + 1
    const zoneWidth = WIDTH / ZONES
    const zone = (level: number) => Math.floor(level * ZONES) - 1 // In the bottom one: none.
    // A glass discharge tube between two brass terminals.
    draw(svg, 'rect', {x: 1, y: 20, width: 118, height: 36, rx: 5, fill: 'url(#brass)', class: 'edge'})
    draw(svg, 'rect', {x: LEFT, y: 17, width: WIDTH, height: 42, rx: 9, fill: '#160b1c', class: 'edge'})
    const bar = draw(svg, 'rect', {x: LEFT, y: TOP, width: 0, height: HEIGHT, rx: 6, fill: 'url(#plasma)'})
    draw(svg, 'rect', {x: 10, y: 20, width: 100, height: 8, rx: 4, fill: '#fff', opacity: 0.22})
    CHARGES.forEach((name, i) => {
      const start = LEFT + zoneWidth * (i + 1)
      draw(svg, 'path', {d: `M${start} 14V59`, stroke: '#f4eede', 'stroke-width': 1.5})
      draw(svg, 'text', {x: start + zoneWidth / 2, y: 11, class: 'engraved small middle'}, name)
    })
    let started: number | null = null
    let frame = 0
    const level = () => (started === null ? 0 : (performance.now() - started) / fullMs)
    const reset = () => {
      started = null
      cancelAnimationFrame(frame)
      bar.setAttribute('width', '0')
    }
    const grow = () => {
      if (level() >= 1) {
        reset()
        tone(110, 0.3, 'sawtooth')
        return
      }
      bar.setAttribute('width', `${WIDTH * level()}`)
      frame = requestAnimationFrame(grow)
    }
    signal.addEventListener('abort', reset)
    drag(svg, {
      down: () => {
        started = performance.now()
        grow()
      },
      up: () => {
        const reached = zone(level())
        reset()
        if (reached >= 0) {
          tone(400 + 200 * reached, 0.2)
          emit(CHARGES[Math.min(reached, CHARGES.length - 1)])
        }
      }
    })
    return {
      *demo(goal) {
        // Let go just short of the middle of its zone.
        const share = (CHARGES.indexOf(goal as (typeof CHARGES)[number]) + 1.48) / ZONES
        yield {on: svg, path: [{x: LEFT + WIDTH / 2, y: TOP + HEIGHT / 2, hold: fullMs * share}]}
      }
    }
  }
})
