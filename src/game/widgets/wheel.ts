// A ribbed wheel set edge-on into the panel.
import {tick} from '../sound.ts'
import {gaugeStyle} from './gauge.ts'
import {sign} from './nudger.ts'
import {canvas, drag, draw, el, set} from './parts.ts'

export const wheel = gaugeStyle({
  style: 'wheel',
  level: 5,
  names: [
    'Reactor Mood', 'Core Sass', 'Soup Temperature', 'Squid Proximity', 'Bass Level',
    'Existential Dread', 'Oxygen Sparkle'
  ],
  drill: {label: 'Gauge', name: 'Squid Proximity', mover: 'wheel'},

  mount(root, {name}, emit) {
    const [WIDTH, HEIGHT, NOTCH, RIBS] = [200, 46, 8, 30]
    /** Notches to a tick, so that each tick is worth about as much as one of the valve's. One for every notch sounds like more than it does. */
    const TICK = 3
    const holder = el('div', 'thumbwheel')
    const svg = canvas(holder, WIDTH, HEIGHT)
    draw(svg, 'rect', {x: 1, y: 1, width: WIDTH - 2, height: HEIGHT - 2, rx: 7, class: 'well'})
    draw(svg, 'rect', {x: 8, y: 4, width: WIDTH - 16, height: 38, rx: 4, fill: 'url(#thumbwheel)'})
    const dark = draw(svg, 'path', {class: 'rib shade'})
    const light = draw(svg, 'path', {class: 'rib'})
    const [middle, radius] = [WIDTH / 2, WIDTH / 2 - 9]
    let angle = 0
    const show = () => {
      // Ribs crowd together towards the ends as the wheel curves away.
      const ribs = Array.from({length: RIBS * 2}, (_, i) => ((i * Math.PI) / RIBS + angle) % (2 * Math.PI))
        .map(at => (at < 0 ? at + 2 * Math.PI : at))
        .filter(at => at < Math.PI)
        .map(at => middle - radius * Math.cos(at))
      set(dark, {d: ribs.map(x => `M${x.toFixed(1)} 5V41`).join('')})
      set(light, {d: ribs.map(x => `M${(x - 1.6).toFixed(1)} 5V41`).join('')})
    }
    show()
    let last = 0
    let moved = 0
    /** Notches since the last tick. */
    let unheard = 0
    drag(svg, {
      down: at => (last = at.x),
      move: at => {
        angle = (angle + (at.x - last) / radius) % (2 * Math.PI)
        moved += at.x - last
        last = at.x
        show()
        const notches = Math.trunc(moved / NOTCH)
        if (!notches) return
        moved -= notches * NOTCH
        unheard += notches
        if (Math.abs(unheard) >= TICK) {
          unheard %= TICK
          tick()
        }
        emit({by: notches * 0.01})
      }
    })
    root.append(el('h3', '', name), sign('−'), holder, sign('+'))
    return {
      *demo() {
        // A few swipes upwards.
        for (let i = 0; i < 4; i++) yield {on: svg, path: [{x: 50, y: HEIGHT / 2}, {x: 145, y: HEIGHT / 2}]}
      }
    }
  }
})
