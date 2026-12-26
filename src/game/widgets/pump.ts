import {clunk, tone} from '../sound.ts'
import {button, canvas, draw, idler} from './parts.ts'
import {control, fixed} from './widget.ts'

export const pump = control({
  label: 'Bilge Pump', level: 1, size: 'half', seconds: 16,
  hint: 'Keep count, and stop after the last one. Too many, and you have to start again.',
  options: fixed('3', '4', '5', '6', '7'),
  order: (name, value) => `Pump the ${name} ${value} times`,

  mount(root, _, emit, signal) {
    /** How long without a pump means that they've finished. Longer than anyone leaves between two. */
    const PAUSE = 800
    root.classList.add('pump')
    let count = 0
    // It never says how many so far, as counting is the player's job. Nor does it
    // report until they stop, or going past the right number would do.
    const idle = idler(PAUSE, signal, () => {
      emit(`${count}`)
      count = 0
    })
    const handle = button(root, '', () => {
      count++
      stroke()
      clunk()
      tone(120 + count * 40, 0.12, 'sine')
      idle.restart()
    })
    handle.setAttribute('aria-label', 'Pump')
    // A stirrup pump: the T-handle drives down into the barrel.
    const svg = canvas(handle, 90, 108)
    draw(svg, 'ellipse', {cx: 47, cy: 99, rx: 34, ry: 7, fill: '#000', opacity: 0.35})
    const piston = draw(svg, 'g', {})
    draw(piston, 'rect', {x: 40, y: 14, width: 10, height: 52, fill: 'url(#steel)', class: 'edge'})
    draw(piston, 'rect', {x: 10, y: 5, width: 70, height: 16, rx: 8, fill: 'url(#guard)', class: 'edge'})
    draw(piston, 'rect', {x: 16, y: 7.5, width: 58, height: 4, rx: 2, fill: '#fff', opacity: 0.35})
    draw(svg, 'rect', {x: 27, y: 55, width: 36, height: 42, rx: 3, fill: 'url(#brass)', class: 'edge'})
    draw(svg, 'rect', {x: 23, y: 50, width: 44, height: 10, rx: 3, fill: 'url(#steel)', class: 'edge'})
    draw(svg, 'rect', {x: 15, y: 92, width: 60, height: 9, rx: 3, fill: 'url(#steel)', class: 'edge'})
    /** Always a whole stroke, however it's pressed, so that it can't be left down. */
    const stroke = () =>
      piston.animate(
        [{transform: 'none'}, {transform: 'translateY(30px)', offset: 0.4}, {transform: 'none'}],
        {duration: 200, easing: 'ease-out'}
      )
    return {
      *demo(goal) {
        for (let i = 0; i < Number(goal); i++) yield {press: handle}
      }
    }
  }
})
