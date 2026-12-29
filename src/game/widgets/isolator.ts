import {arc, clamp, pointAt} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, dragRound, draw, set} from './parts.ts'
import {control, fixed} from './widget.ts'

/** Which way the handle points for each, in degrees clockwise from the top. */
const BEARINGS: Record<string, number> = {ON: 0, OFF: -90}
/** How near it has to get to the other end before it goes over. */
const NEARLY = 12

export const isolator = control({
  label: 'Isolator', level: 1, size: 'half', seconds: 15, stateful: true,
  options: fixed('ON', 'OFF'),
  order: (name, value) => `Turn ${value} the ${name}`,

  mount(root, {state}, emit, _signal, stage) {
    const PIVOT = {x: 82, y: 78}
    /** From the pivot to the end of the handle. */
    const LENGTH = 62
    const svg = canvas(root, 97, 108, 17)
    draw(svg, 'text', {x: 68, y: 27, class: 'engraved end'}, 'ON')
    draw(svg, 'text', {x: 21, y: 64, class: 'engraved'}, 'OFF')
    draw(svg, 'circle', {cx: PIVOT.x, cy: PIVOT.y, r: 28, fill: 'url(#bakelite)', class: 'edge'})
    const shadow = draw(svg, 'path', {class: 'rod shade arm'})
    // A little window says how it's set, for anyone who doubts the handle.
    const flag = draw(svg, 'g', {class: 'flag'})
    draw(flag, 'rect', {x: PIVOT.x - 11, y: PIVOT.y + 13.5, width: 22, height: 11, rx: 1.5, class: 'edge'})
    const word = draw(flag, 'text', {x: PIVOT.x, y: PIVOT.y + 22.5, class: 'middle'}, '')
    const {part, at, changed} = stage.place(svg)
    const handle = part('isolator', 'handle')
    handle.position.copy(at(PIVOT.x, PIVOT.y))

    /** Where the finger has turned it to, which can be past the end. */
    let pulled = BEARINGS[state]
    const show = () => {
      const bearing = clamp(pulled, BEARINGS.OFF, BEARINGS.ON)
      handle.rotation.z = (-bearing * Math.PI) / 180
      const end = pointAt(PIVOT, LENGTH - 6, bearing)
      set(shadow, {d: `M${PIVOT.x} ${PIVOT.y}l8 12L${end.x + 8} ${end.y + 12}`})
      changed()
    }
    const label = () => {
      word.textContent = state
      flag.classList.toggle('live', state === 'ON')
    }
    const rest = () => {
      pulled = BEARINGS[state]
      show()
    }
    label()
    rest()
    dragRound(svg, PIVOT, {
      move: turn => {
        pulled += turn
        show()
        const other = state === 'ON' ? 'OFF' : 'ON'
        const gone = state === 'ON' ? pulled < BEARINGS.OFF + NEARLY : pulled > BEARINGS.ON - NEARLY
        if (!gone) return
        state = other
        label()
        clunk()
        emit(state)
      },
      // Let go part-way, it falls back to where it was.
      up: rest
    })
    return {
      *demo(goal) {
        yield {on: svg, path: arc(PIVOT, LENGTH - 12, BEARINGS[state], BEARINGS[goal])}
      }
    }
  }
})
