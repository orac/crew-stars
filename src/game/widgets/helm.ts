// An aircraft's yoke. The further it's turned, the faster the heading changes;
// let go and it centres. Its gauge is a direction indicator: see heading.ts.
import {arc, bearingOf, clamp, distance, pointAt, turnBetween, type Point} from '../geometry.ts'
import {mountHeading} from '../heading.ts'
import {tick} from '../sound.ts'
import {gaugeStyle} from './gauge.ts'
import {sign} from './nudger.ts'
import {canvas, drag, draw, el, set} from './parts.ts'

export const helm = gaugeStyle({
  style: 'helm',
  level: 5,
  // There's only one way to be going, so only ever one of these.
  names: ['Heading'],
  advice: ['Shout RIGHT! ▶', '◀ Shout LEFT!'],
  drill: {label: 'Helm', order: 'Steer into the green', name: 'Heading', mover: 'helm'},

  face(gauge, zone) {
    const dial = el('div', 'heading')
    const move = mountHeading(dial, zone)
    gauge.prepend(dial)
    return move
  },

  mount(root, _, emit, signal) {
    const [LOCK, PERIOD, CX, CY] = [70, 100, 60, 48]
    const HUB = {x: CX, y: CY}
    const holder = el('div', 'wheel')
    const svg = canvas(holder, 120, 96)
    // The horns can poke out of the top and bottom while it's turned.
    set(svg, {viewBox: '8 14 104 68', class: 'helm-drawing'})
    draw(svg, 'circle', {cx: CX, cy: CY + 2, r: 20, fill: '#000', opacity: 0.35})
    draw(svg, 'circle', {cx: CX, cy: CY, r: 18, fill: 'url(#chrome)', class: 'edge'})
    const yoke = draw(svg, 'g', {class: 'yoke'})
    const horns = 'M22 24C15 38 17 56 28 62C38 66 44 56 60 56C76 56 82 66 92 62C103 56 105 38 98 24'
    draw(yoke, 'path', {d: horns, class: 'horns rim'})
    draw(yoke, 'path', {d: horns, class: 'horns'})
    draw(yoke, 'path', {d: horns, class: 'horns shine', transform: 'translate(-1.5 -2)'})
    draw(yoke, 'rect', {x: CX - 14, y: CY - 7, width: 28, height: 22, rx: 6, fill: 'url(#bakelite)', class: 'edge'})
    draw(yoke, 'path', {d: `M${CX} ${CY - 3}V${CY + 5}M${CX - 5} ${CY + 1}L${CX} ${CY - 4}L${CX + 5} ${CY + 1}`, class: 'chevron'})

    let angle = 0
    let last: Point = {x: 0, y: 0}
    let timer = 0
    const show = () => ((yoke as SVGElement).style.transform = `rotate(${angle}deg)`)
    const steer = () => {
      if (Math.abs(angle) > 5) emit({by: (0.034 * angle) / LOCK})
    }
    // It may be taken away while someone is holding it.
    signal.addEventListener('abort', () => clearInterval(timer))
    let turned = 0
    drag(svg, {
      down: at => {
        last = at
        turned = 0
        yoke.classList.add('held')
        clearInterval(timer)
        if (!signal.aborted) timer = window.setInterval(steer, PERIOD)
      },
      move: at => {
        // Near the hub, sideways is all that makes sense.
        const near = Math.min(distance(at, HUB), distance(last, HUB)) < 16
        turned += near ? 1.6 * (at.x - last.x) : turnBetween(bearingOf(last, HUB), bearingOf(at, HUB))
        last = at
        const before = angle
        angle = clamp(turned, -LOCK, LOCK)
        if (Math.trunc(before / 15) !== Math.trunc(angle / 15)) tick()
        show()
      },
      up: () => {
        clearInterval(timer)
        yoke.classList.remove('held')
        angle = 0
        show()
      }
    })
    root.classList.add('big', 'helm')
    root.append(sign('◀'), holder, sign('▶'), el('h3', '', 'Helm'))
    return {
      *demo() {
        // Takes hold of the left horn, turns to the right, and keeps it there.
        const GRIP = 42
        yield {on: svg, path: [...arc(HUB, GRIP, -62, 0), {...pointAt(HUB, GRIP, 6), hold: 1500}]}
      }
    }
  }
})
