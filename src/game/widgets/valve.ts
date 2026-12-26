// A handwheel, which moves its gauge a little per notch.
import {arc, pointAt} from '../geometry.ts'
import {tick} from '../sound.ts'
import {gaugeStyle} from './gauge.ts'
import {sign} from './nudger.ts'
import {canvas, dragRound, draw, el} from './parts.ts'

export const valve = gaugeStyle({
  style: 'valve',
  level: 6,
  names: ['Hull Pressure', 'Internal Pressure', 'Ballast Pressure'],
  advice: ['Too low! Shout UP!', 'Too high! Shout DOWN!'],
  drill: {label: 'Valve', name: 'Hull Pressure', mover: 'valve'},

  mount(root, {name}, emit) {
    const NOTCH = 30
    const CENTRE = {x: 50, y: 50}
    const RIM = 40
    const holder = el('div', 'wheel')
    const svg = canvas(holder, 100, 100)
    draw(svg, 'circle', {cx: 52, cy: 54, r: 46, fill: '#000', opacity: 0.35})
    const wheel = draw(svg, 'g', {})
    draw(wheel, 'path', {d: 'M50 10V90M10 50H90M22 22L78 78M22 78L78 22', class: 'spokes'})
    draw(wheel, 'circle', {cx: 50, cy: 50, r: RIM, class: 'rim shade'})
    draw(wheel, 'circle', {cx: 50, cy: 50, r: RIM, class: 'rim'})
    for (let i = 0; i < 8; i++) {
      const {x, y} = pointAt(CENTRE, RIM, 45 * i)
      draw(wheel, 'circle', {cx: x, cy: y, r: 7.5, fill: 'url(#redball)', class: 'edge'})
    }
    draw(svg, 'circle', {cx: 50, cy: 50, r: 13, fill: 'url(#brass)', class: 'edge'})
    let angle = 0
    let turned = 0
    dragRound(svg, CENTRE, {
      move: turn => {
        angle += turn
        turned += turn
        wheel.setAttribute('transform', `rotate(${angle} 50 50)`)
        const notches = Math.trunc(turned / NOTCH)
        if (!notches) return
        turned -= notches * NOTCH
        tick()
        emit({by: notches * 0.028})
      }
    })
    root.classList.add('big', 'valve')
    root.append(sign('−', '↺ Down'), holder, sign('+', '↻ Up'), el('h3', '', name))
    return {
      *demo() {
        yield {on: svg, path: arc(CENTRE, RIM - 2, -40, 470)}
      }
    }
  }
})
