import {pointAt} from '../geometry.ts'
import {tap} from '../haptics.ts'
import {clunk, tone} from '../sound.ts'
import {button, canvas, draw, idler, set} from './parts.ts'
import {control, fixed} from './widget.ts'

export const pump = control({
  label: 'Bilge Pump', level: 1, size: 'half', seconds: 16,
  hint: 'Keep count, and stop after the last one. Too many, and you have to start again.',
  options: fixed('3', '4', '5', '6', '7'),
  order: (name, value) => `Pump the ${name} ${value} times`,

  mount(root, _, emit, signal, stage) {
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
      tap()
      tone(120 + count * 40, 0.12, 'sine')
      idle.restart()
    })
    handle.setAttribute('aria-label', 'Pump')

    // The handle goes down on one side of its pivot, and hauls the rod up out of
    // the barrel on the other. Every stroke sends water out of the spout.
    const PIVOT = {x: 62, y: 31}
    /** From the pivot to the end of the handle, and to the pin that the rod hangs from. */
    const [LENGTH, CRANK] = [54, 24]
    /** What the rod always points at. It's deep in the barrel, or the hidden end would swing out through the side. */
    const FOOT = {x: 86, y: 90}
    /** Which way the handle points at either end of a stroke, in degrees clockwise from the top. */
    const [RAISED, LOWERED] = [-64, -116]
    const SPOUT = {x: 38, y: 86}
    const DRAIN = 101
    const svg = canvas(handle, 104, 108, 10)
    const shadows = draw(svg, 'g', {opacity: 0.35})
    draw(shadows, 'path', {d: 'M76 60H106V104H112V108H72V104H76Z'})
    draw(shadows, 'path', {d: 'M76 80H51Q43 80 43 88V94', class: 'pipe'})
    const shadow = draw(shadows, 'path', {class: 'pipe'})
    draw(svg, 'rect', {x: SPOUT.x - 21, y: DRAIN - 6, width: 42, height: 12, rx: 6, fill: 'url(#steel)', class: 'edge'})
    draw(svg, 'rect', {x: SPOUT.x - 18, y: DRAIN - 3.5, width: 36, height: 7, rx: 3.5, class: 'well'})
    const water = draw(svg, 'g', {class: 'gush'})
    const stream = draw(water, 'path', {d: `M${SPOUT.x} ${SPOUT.y}V${DRAIN}`, pathLength: 1})
    const splash = draw(water, 'path', {d: `M${SPOUT.x - 7} ${DRAIN - 2}q-3 -8 -8 -5M${SPOUT.x + 7} ${DRAIN - 2}q3 -8 8 -5`, class: 'splash'})

    const {part, at, changed} = stage.place(svg)
    const lever = part('bilge-pump', 'handle')
    const rod = part('bilge-pump', 'rod')
    for (const thing of [part('bilge-pump', 'body'), lever]) thing.position.copy(at(PIVOT.x, PIVOT.y))

    let bearing = RAISED
    const show = () => {
      lever.rotation.z = (-bearing * Math.PI) / 180
      const pin = pointAt(PIVOT, CRANK, bearing + 180)
      rod.position.copy(at(pin.x, pin.y))
      rod.rotation.z = Math.atan2(FOOT.x - pin.x, FOOT.y - pin.y)
      const end = pointAt(PIVOT, LENGTH - 6, bearing)
      set(shadow, {d: `M${pin.x + 5} ${pin.y + 8}L${end.x + 5} ${end.y + 8}`})
      changed()
    }
    show()

    /** How long the handle takes to go down, and to come back. */
    const [DOWN_MS, UP_MS] = [110, 170]
    let frame = 0
    signal.addEventListener('abort', () => cancelAnimationFrame(frame))
    /** Always a whole stroke, however it's pressed, so that it can't be left down. */
    const stroke = () => {
      cancelAnimationFrame(frame)
      const from = bearing
      const start = performance.now()
      const step = () => {
        const time = performance.now() - start
        const down = Math.min(1, time / DOWN_MS)
        const up = Math.min(1, Math.max(0, time - DOWN_MS) / UP_MS)
        const eased = (1 - Math.cos(Math.PI * up)) / 2
        bearing = up ? LOWERED + (RAISED - LOWERED) * eased : from + (LOWERED - from) * down * (2 - down)
        show()
        if (up < 1) frame = requestAnimationFrame(step)
      }
      frame = requestAnimationFrame(step)
      // It comes down in a slug, which starts above the mouth and ends below the drain.
      stream.animate([{strokeDashoffset: 1}, {strokeDashoffset: 0, offset: 0.35}, {strokeDashoffset: 0, offset: 0.6}, {strokeDashoffset: -1}], {duration: 380, delay: 40})
      splash.animate([{opacity: 0}, {opacity: 1, offset: 0.3}, {opacity: 0}], {duration: 300, delay: 150})
    }
    return {
      *demo(goal) {
        // Anywhere works, but this is where it looks as if it should. Following the handle down would take too long.
        const grip = {...pointAt(PIVOT, LENGTH - 12, RAISED), hold: 90}
        for (let i = 0; i < Number(goal); i++) yield {on: svg, path: [grip]}
      }
    }
  }
})
