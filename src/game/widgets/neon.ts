// The plain on and off switch, with a see-through plastic lever that lights up.
import {MeshStandardMaterial} from 'three'
import {drawLabels} from '../labels.ts'
import {canvas, drag, draw, set} from './parts.ts'
import {placeLever} from './switch.ts'
import {control, fixed} from './widget.ts'

const PIVOT = {x: 52, y: 56}
const TIP = (42 * Math.PI) / 180
/** The plastic, and the light through it. */
const COLOURS = [
  {plastic: '#a84a00', light: '#ff8c1a'},
  {plastic: '#004d26', light: '#17e07a'},
  {plastic: '#04148a', light: '#2f62ff'},
  {plastic: '#7d0008', light: '#ff2a2a'}
]

export const neon = control({
  label: 'Lights', level: 1, twin: 'toggle', size: 'half', seconds: 14, stateful: true,
  options: fixed('ON', 'OFF'),
  order: (name, value) => `Switch ${value} the ${name}`,

  mount(root, settings, emit, _signal, stage) {
    const svg = canvas(root, 76, 112, 14)
    // Its glow fades out past the edge.
    set(svg, {overflow: 'visible'})
    const {plastic, light} = COLOURS[Math.floor(settings.look * COLOURS.length)]
    const glow = draw(svg, 'ellipse', {cx: PIVOT.x, cy: PIVOT.y - 18, rx: 30, ry: 34, fill: light, class: 'halo'})
    drawLabels(svg, settings.options, [-46, 47].map(offset => ({x: PIVOT.x, y: PIVOT.y + offset})), 70, 'middle')
    const material = new MeshStandardMaterial({color: plastic, emissive: light, roughness: 0.25, transparent: true})
    const illuminate = (state: string) => {
      const lit = state === 'ON'
      glow.classList.toggle('lit', lit)
      // Unlit, some of the light in the room still gets through it.
      material.emissiveIntensity = lit ? 0.9 : 0.06
      material.opacity = lit ? 1 : 0.88
    }
    illuminate(settings.state)
    const placement = stage.place(svg)
    const {part, at, group, changed} = placement
    part('neon', 'nut').position.copy(at(PIVOT.x, PIVOT.y))
    const lever = placeLever(svg, placement, part('neon', 'lever', group, material), PIVOT, TIP, settings, flipped => {
      illuminate(flipped)
      changed()
      emit(flipped)
    })
    drag(svg, lever)
    return {
      *demo(goal) {
        yield lever.flick(goal)
      }
    }
  }
})
