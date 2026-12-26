// A lever that stays where it's put. It reports where it is as it moves.
import {clamp} from '../geometry.ts'
import {tick} from '../sound.ts'
import {gaugeStyle} from './gauge.ts'
import {canvas, drag, draw, el, set} from './parts.ts'

export const throttle = gaugeStyle({
  style: 'throttle',
  level: 6,
  names: ['Forward Velocity', 'Propeller Velocity', 'Terminal Velocity'],
  advice: ['Shout FASTER!', 'Shout SLOWER!'],
  stays: true,
  drill: {label: 'Throttle', name: 'Forward Velocity', mover: 'throttle'},

  mount(root, {name, at: start}, emit) {
    const [TOP, TRAVEL, STEP] = [17, 64, 0.01]
    /** How far the lever goes for each bit that the finger does: it's stiff, so that it can be set finely. */
    const GEARING = 0.5
    /** The middle of the lever's handle, side to side. */
    const MIDDLE = 44
    const holder = el('div', 'wheel')
    const svg = canvas(holder, 120, 100)
    draw(svg, 'rect', {x: 8, y: 2, width: 72, height: 96, rx: 6, fill: 'url(#steel)', class: 'edge'})
    for (let i = 0; i <= 8; i++) {
      const [y, long] = [TOP + (TRAVEL * i) / 8, i % 4 === 0]
      draw(svg, 'path', {d: `M${long ? 14 : 18} ${y}H24M64 ${y}H${long ? 74 : 70}`, class: 'line'})
    }
    draw(svg, 'rect', {x: 39, y: 7, width: 10, height: 84, rx: 5, class: 'well'})
    // No words needed.
    draw(svg, 'text', {x: 101, y: 29, class: 'emoji middle'}, '🐇')
    draw(svg, 'text', {x: 101, y: 92, class: 'emoji middle'}, '🐢')
    const lever = draw(svg, 'g', {class: 'throttle-lever'})
    draw(lever, 'rect', {x: 21, y: -5, width: 52, height: 18, rx: 8, fill: '#000', opacity: 0.35})
    draw(lever, 'rect', {x: 40, y: -5, width: 8, height: 10, fill: 'url(#chrome)', class: 'edge'})
    draw(lever, 'rect', {x: 18, y: -9, width: 52, height: 18, rx: 8, fill: 'url(#redball)', class: 'edge'})
    draw(lever, 'path', {d: 'M28 -3H60M28 1H60M28 5H60', stroke: '#000', 'stroke-width': 1.2, opacity: 0.45})

    let at = start
    /** Where the host was last told it is. */
    let told = start
    const tell = () => emit({to: (told = at)})
    /** Where the finger took hold, and where the lever was then. */
    let grip = {y: 0, at}
    const yOf = () => TOP + TRAVEL * (1 - at)
    const show = () => set(lever, {transform: `translate(0 ${yOf()})`})
    show()
    drag(svg, {
      down: point => (grip = {y: point.y, at}),
      move: point => {
        at = clamp(grip.at + ((grip.y - point.y) * GEARING) / TRAVEL, 0, 1)
        show()
        // Not every pixel is worth a message.
        if (Math.abs(at - told) < STEP) return
        tick()
        tell()
      },
      // But where it ends up is.
      up: () => {
        if (at !== told) tell()
      }
    })
    root.classList.add('big', 'throttle')
    root.append(holder, el('h3', '', name))
    return {
      *demo() {
        // Pushes it up some way, taking hold of it again halfway.
        for (let i = 0; i < 2; i++) {
          const y = yOf()
          yield {on: svg, path: [{x: MIDDLE, y}, {x: MIDDLE, y: y - 30}]}
        }
      }
    }
  }
})
