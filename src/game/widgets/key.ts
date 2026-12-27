// A dive key. It springs back when released, and fires once per turn.
import {arc, clamp} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, dragRound, draw} from './parts.ts'
import type {Widget} from './widget.ts'

export const key: Widget<null, void> = {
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
          emit()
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
  },

  lesson() {
    return {
      label: 'Dive Key',
      order: 'Turn your key',
      hint: 'Two of you each get a key, and must turn them together. Count down out loud!',
      mount: (root, done, signal, stage) => {
        const mounted = key.mount(root, null, done, signal, stage)
        return {demo: () => mounted.demo()}
      }
    }
  }
}
