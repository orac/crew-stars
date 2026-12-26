import {clunk} from '../sound.ts'
import {canvas, drag, draw} from './parts.ts'
import {drawSwitch} from './switch.ts'
import {control, fixed} from './widget.ts'

export const guarded = control({
  label: 'Big Red Switch', level: 4, after: 'toggle', size: 'half', seconds: 16, stateful: true,
  hint: 'It has a cover while it’s off. Slide that up first.',
  options: fixed('ON', 'OFF'),
  order: (name, value) => `Switch ${value} the ${name}`,

  mount(root, {state}, emit) {
    const COVER = {x: 13, y: 8, width: 54, height: 92}
    const svg = canvas(root, 104, 108)
    let open = state === 'ON'
    /** What this touch has hold of. Each does one thing, then lets go. */
    let holding: 'cover' | 'switch' | null = null
    const lever = drawSwitch(svg, state, flipped => {
      emit(flipped)
      holding = null
      // Nothing more to guard against.
      if (flipped === 'OFF') setOpen(false)
    })
    const cover = draw(svg, 'g', {class: 'cover'})
    draw(cover, 'rect', {...COVER, rx: 5, fill: 'url(#guard)', class: 'edge'})
    draw(cover, 'rect', {x: 18, y: 74, width: 44, height: 20, rx: 2, fill: 'url(#hazard)'})
    draw(cover, 'path', {d: 'M40 62V30M29 41L40 29L51 41', class: 'arrow'})
    const flipped = draw(svg, 'rect', {
      x: COVER.x, y: 0, width: COVER.width, height: 11, rx: 3, fill: 'url(#guard)', class: 'edge'
    })
    draw(svg, 'rect', {x: 10, y: 5, width: 60, height: 6, rx: 3, fill: 'url(#steel)', class: 'edge'})

    const setOpen = (value: boolean) => {
      open = value
      // It swings on the hinge along its top edge.
      cover.classList.toggle('open', open)
      flipped.setAttribute('visibility', open ? 'visible' : 'hidden')
    }
    setOpen(open)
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
        const x = COVER.x + COVER.width / 2
        if (!open) yield {on: svg, path: [{x, y: 80}, {x, y: 30}]}
        yield lever.flick(goal)
      }
    }
  }
})
