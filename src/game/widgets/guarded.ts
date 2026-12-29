import {clamp} from '../geometry.ts'
import {clunk} from '../sound.ts'
import {canvas, drag, draw} from './parts.ts'
import {placeBat} from './switch.ts'
import {control, fixed} from './widget.ts'

const PIVOT = {x: 40, y: 54}
/** The hinge's height above the lever's pivot, and how far it's held off the panel. */
const HINGE = {up: 46, out: 3}
/** How far the cover swings, in radians, and how long that takes. */
const [OPEN, SWING_MS] = [(100 * Math.PI) / 180, 180]
/**
 * How much of the cover's length and depth is left once it's open. Lifesize, it
 * would stand tall enough to hide the control's name. Nobody can tell, as they
 * see it end on.
 */
const SHRUNK = 0.12

export const guarded = control({
  label: 'Big Red Switch', level: 4, after: 'toggle', size: 'half', seconds: 16, stateful: true, start: 'OFF',
  hint: 'It has a cover while it’s off. Slide that up first.',
  options: fixed('ON', 'OFF'),
  order: (name, value) => `Switch ${value} the ${name}`,

  mount(root, settings, emit, _signal, stage) {
    const svg = canvas(root, 90, 108, 8)
    const lamp = draw(svg, 'g', {class: 'lamp'})
    draw(lamp, 'circle', {cx: 82, cy: 24, r: 13, class: 'glow'})
    draw(lamp, 'circle', {cx: 82, cy: 24, r: 9.5, fill: 'url(#chrome)'})
    draw(lamp, 'circle', {cx: 82, cy: 24, r: 7, class: 'bulb'})
    draw(lamp, 'ellipse', {cx: 80, cy: 21, rx: 2.5, ry: 1.8, fill: '#fff', opacity: 0.7})
    const light = (state: string) => lamp.classList.toggle('lit', state === 'ON')
    light(settings.state)
    draw(svg, 'text', {x: 82, y: 54, class: 'engraved middle'}, 'ON')
    draw(svg, 'text', {x: 82, y: 90, class: 'engraved middle'}, 'OFF')
    draw(svg, 'path', {d: 'M68 50H60M68 86H60', class: 'line'})
    let open = settings.state === 'ON'
    /** What this touch has hold of. Each does one thing, then lets go. */
    let holding: 'cover' | 'switch' | null = null
    const placement = stage.place(svg)
    const lever = placeBat(svg, placement, PIVOT, settings, flipped => {
      light(flipped)
      emit(flipped)
      holding = null
      // Nothing more to guard against.
      if (flipped === 'OFF') setOpen(false)
    })
    const {part, at, changed} = placement
    const hinge = part('guard', 'hinge')
    hinge.position.copy(at(PIVOT.x, PIVOT.y - HINGE.up, HINGE.out))
    const cover = part('guard', 'cover')
    cover.position.copy(hinge.position)
    /** From 0 for shut to 1 for open. */
    let swung = 0
    const swingTo = (amount: number) => {
      swung = amount
      cover.rotation.x = -OPEN * swung
      const size = 1 + (SHRUNK - 1) * swung
      cover.scale.set(1, size, size)
      changed()
    }
    swingTo(open ? 1 : 0)

    let frame = 0
    const setOpen = (value: boolean) => {
      open = value
      cancelAnimationFrame(frame)
      const [from, to] = [swung, open ? 1 : 0]
      const start = performance.now()
      const swing = (now: number) => {
        const share = clamp((now - start) / SWING_MS, 0, 1)
        swingTo(from + (to - from) * share ** 2)
        if (share < 1) frame = requestAnimationFrame(swing)
      }
      frame = requestAnimationFrame(swing)
    }
    let from = 0
    drag(svg, {
      down: at => {
        holding = open ? 'switch' : 'cover'
        from = at.y
        if (open) lever.down(at)
      },
      move: at => {
        if (holding === 'switch') lever.move(at)
        else if (holding === 'cover' && from - at.y > 18) {
          // The switch itself then needs a flick of its own.
          holding = null
          setOpen(true)
          clunk()
        }
      },
      up: () => {
        if (holding === 'switch') lever.up()
        holding = null
      }
    })
    return {
      *demo(goal) {
        // Up the middle of the cover, from near the bottom.
        const {x} = PIVOT
        if (!open) yield {on: svg, path: [{x, y: 80}, {x, y: 30}]}
        yield lever.flick(goal)
      }
    }
  }
})
