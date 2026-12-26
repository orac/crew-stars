import {distance, type Point} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, drag, draw, set} from './parts.ts'
import {control, fixed} from './widget.ts'

const GLYPHS: Record<string, string> = {SUN: '☀', MOON: '☾', STAR: '★', HEART: '♥'}

export const patch = control({
  label: 'Cable', level: 4, size: 'half', seconds: 16, stateful: true,
  options: fixed(...Object.keys(GLYPHS)),
  order: (name, value) => `Plug the ${name} into the ${value}`,

  mount(root, {state, options}, emit) {
    const svg = canvas(root, 140, 100)
    const sockets = options.map((name, i) => ({name, x: 72 + 44 * (i % 2), y: 22 + 50 * (i >> 1)}))
    const socketOf = (wanted: string) => sockets.find(({name}) => name === wanted)!
    for (const {name, x, y} of sockets) {
      draw(svg, 'circle', {cx: x, cy: y, r: 15, fill: 'url(#chrome)', class: 'edge'})
      draw(svg, 'circle', {cx: x, cy: y, r: 9, fill: '#0b0b0b'})
      // The variation selector asks for a plain glyph rather than an emoji.
      draw(svg, 'text', {x, y: y + 26, class: 'engraved small middle'}, `${GLYPHS[name]}\uFE0E ${name}`)
    }
    const cableShadow = draw(svg, 'path', {class: 'cable shade', transform: 'translate(2 4)'})
    const cable = draw(svg, 'path', {class: 'cable'})
    const shine = draw(svg, 'path', {class: 'cable shine', transform: 'translate(-0.5 -1.5)'})
    const plug = draw(svg, 'g', {})
    draw(plug, 'circle', {r: 11, fill: 'url(#bakelite)', class: 'edge'})
    draw(plug, 'circle', {r: 6, fill: 'url(#brass)', class: 'edge'})
    const show = ({x, y}: Point) => {
      for (const path of [cableShadow, cable, shine]) {
        set(path, {d: `M4 50C30 95 ${x - 30} ${y + 30} ${x} ${y}`})
      }
      set(plug, {transform: `translate(${x} ${y})`})
    }
    let home = socketOf(state)
    let at: Point = home
    let held = false
    show(home)
    drag(svg, {
      down: point => (held = distance(point, home) < 24),
      move: point => {
        if (held) show((at = point))
      },
      up: () => {
        if (!held) return
        held = false
        const target = sockets.find(socket => distance(socket, at) < 23)
        if (target) home = target
        show(home)
        if (target) {
          clunk()
          emit(target.name)
        }
      }
    })
    return {
      *demo(goal) {
        yield {on: svg, path: [home, socketOf(goal)]}
      }
    }
  }
})
