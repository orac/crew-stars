import {Vector3} from 'three'
import {arc} from '../geometry.ts'
import {tone} from '../sound.ts'
import {canvas, dragRound, draw, set} from './parts.ts'
import {control, fixed} from './widget.ts'

/** How far the top is tipped up the panel, so that you can see the rope round the drum. */
const TIP = (35 * Math.PI) / 180
/** So circles round it look this much shorter than they're wide. */
const SQUASH = Math.cos(TIP)
/** How far the middle of the grip is from the winch's middle, and up from its foot. */
const [ARM, GRIP] = [36, 59]
/** Where the rope is round the drum. */
const DRUM = 18.5

export const crank = control({
  label: 'Winch', level: 3, size: 'half', seconds: 17,
  hint: 'Drag the handle round. Keep count, and let go after the last turn. Too many, and you have to start again.',
  options: fixed('2', '3', '4', '5'),
  order: (name, value) => `Crank the ${name} ${value} turns`,

  mount(root, _, emit, _signal, stage) {
    const FOOT = {x: 54, y: 81}
    /** What the grip goes round. */
    const CENTRE = {x: FOOT.x, y: FOOT.y - GRIP * Math.sin(TIP)}
    const svg = canvas(root, 90, 114, 9)
    // The handle's shadow can fall over the edge.
    set(svg, {overflow: 'visible'})
    // The sheet comes in from the left and round the drum, and its tail goes back out to the right.
    const ropes = ['M21 105L35.5 73', 'M74 62L88 105'].map((d, i) => {
      const hole = {cx: i ? 88 : 21, cy: 105}
      draw(svg, 'circle', {...hole, r: 6.5, fill: 'url(#chrome)', class: 'edge'})
      draw(svg, 'circle', {...hole, r: 4.2, class: 'well'})
      draw(svg, 'path', {d, class: 'sheet shade', transform: 'translate(4 4)'})
      draw(svg, 'path', {d, class: 'sheet edging'})
      draw(svg, 'path', {d, class: 'sheet'})
      return draw(svg, 'path', {d, class: 'sheet fleck'})
    })
    const shadow = draw(svg, 'g', {opacity: 0.35})
    const drumShadow = draw(shadow, 'line', {class: 'cast', 'stroke-width': 38})
    const armShadow = draw(shadow, 'line', {class: 'cast', 'stroke-width': 8})
    const gripShadow = draw(shadow, 'line', {class: 'cast', 'stroke-width': 14})

    const {part, at, changed} = stage.place(svg)
    const base = part('winch', 'base')
    base.position.copy(at(FOOT.x, FOOT.y))
    base.rotation.x = -TIP
    const drum = part('winch', 'drum', base)
    const handle = part('winch', 'handle', base)

    /** Where the shadow falls of a point on the winch, `up` from its foot and `out` along the handle. */
    const cast = (out: number, up: number) => {
      const {x, y, z} = new Vector3(0, out, up).applyQuaternion(handle.quaternion).applyQuaternion(base.quaternion)
      return [FOOT.x + x + z * 0.4, FOOT.y - y + z * 0.6]
    }
    const shade = (line: Element, [x1, y1]: number[], [x2, y2]: number[]) => set(line, {x1, y1, x2, y2})

    /** How far the drum has gone round, in degrees. */
    let hauled = 0
    const show = (bearing: number) => {
      const towards = (bearing * Math.PI) / 180
      handle.rotation.z = -Math.atan2(Math.sin(towards) * SQUASH, Math.cos(towards))
      drum.rotation.z = (-hauled * Math.PI) / 180
      for (const rope of ropes) set(rope, {'stroke-dashoffset': (-hauled * Math.PI * DRUM) / 180})
      shade(drumShadow, cast(0, 0), cast(0, 35))
      shade(armShadow, cast(0, 44), cast(ARM, 44))
      shade(gripShadow, cast(ARM, 46), cast(ARM, 70))
      changed()
    }
    show(0)

    let turned = 0
    let turns = 0
    dragRound(svg, CENTRE, {
      down: () => {
        turned = turns = 0
      },
      move: (turn, bearing) => {
        turned += turn
        // Like the real thing, it hauls in whichever way you crank it, but backwards is a lower gear.
        hauled += turn > 0 ? turn : -turn / 3
        show(bearing)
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
        const path = arc(CENTRE, ARM, 0, 360 * Number(goal) + 8)
        yield {on: svg, path: path.map(({x, y}) => ({x, y: CENTRE.y + (y - CENTRE.y) * SQUASH}))}
      }
    }
  }
})
