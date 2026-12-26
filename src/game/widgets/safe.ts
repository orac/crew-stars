import {arc, clamp, turnBetween, wrap} from '../geometry.ts'
import {clunk, tick, tone} from '../sound.ts'
import {turnArrow} from './arrow.ts'
import {codeDisplay, codeLength} from './code.ts'
import {canvas, dragRound, draw, idler} from './parts.ts'
import {control, fixed} from './widget.ts'

/** The safe's dial goes from 0 to one less than this. */
const SAFE_NUMBERS = 6

export const safe = control({
  label: 'Safe', level: 4, after: 'phone',
  size: 'block', seconds: 32,
  hint: 'Turn it to each number, then back the other way for the next. Let go on the last one.',
  options: fixed(),
  digits: codeLength(6),
  secondsPerDigit: 7,
  // It starts at 0 and each number is a turn from the last, so it can't ask for
  // a 0 first or for the same number twice running.
  target: (random, {digits}) => {
    let code = '0'
    while (code.length <= digits) {
      const next = `${Math.floor(random() * SAFE_NUMBERS)}`
      if (next !== code.at(-1)) code += next
    }
    return code.slice(1)
  },
  order: (name, value) => `Unlock the ${name} with ${[...value].join('-')}`,

  mount(root, {digits, preview}, emit, signal) {
    const STEP = 360 / SAFE_NUMBERS
    const [CX, CY] = [70, 66]
    const CENTRE = {x: CX, y: CY}
    /** How far back it has to turn, in degrees, to be more than a wobble. */
    const TURNED_BACK = 22
    root.classList.add('safe')
    const showCode = codeDisplay(root, digits, 'Reset', () => reset())
    const svg = canvas(root, 140, 116)

    // Only the one that says which way to turn now is shown, and only in the drill.
    const arrows = {1: turnArrow(svg, CX, CY, 57, 1), [-1]: turnArrow(svg, CX, CY, 57, -1)} as Record<1 | -1, SVGElement>

    draw(svg, 'circle', {cx: CX + 2, cy: CY + 3, r: 47, fill: '#000', opacity: 0.35})
    draw(svg, 'circle', {cx: CX, cy: CY, r: 47, fill: 'url(#chrome)', class: 'edge'})
    const plate = draw(svg, 'g', {class: 'plate-turning'}) as SVGElement
    plate.style.transformOrigin = `${CX}px ${CY}px`
    draw(plate, 'circle', {cx: CX, cy: CY, r: 43, fill: '#161614'})
    for (let i = 0; i < SAFE_NUMBERS * 4; i++) {
      const long = i % 4 === 0
      draw(plate, 'path', {
        d: `M${CX} ${CY - 42}v${long ? 7 : 3}`, transform: `rotate(${(i * STEP) / 4} ${CX} ${CY})`,
        stroke: '#f4eede', 'stroke-width': long ? 1.8 : 0.8
      })
    }
    for (let i = 0; i < SAFE_NUMBERS; i++) {
      // Numbered so that turning it clockwise counts up.
      draw(plate, 'text', {
        x: CX, y: CY - 19, class: 'dial-number big middle', transform: `rotate(${-i * STEP} ${CX} ${CY})`
      }, `${i}`)
    }
    draw(plate, 'circle', {cx: CX, cy: CY, r: 15, fill: 'url(#chrome)', class: 'edge'})
    draw(plate, 'path', {
      d: `M${CX} ${CY - 11}v22M${CX - 11} ${CY}h22`, stroke: '#33312c', 'stroke-width': 4, 'stroke-linecap': 'round'
    })
    draw(svg, 'path', {d: `M${CX - 7} ${CY - 57}h14l-7 13z`, fill: '#d42d1b', class: 'edge'})

    let code = ''
    /** Where the dial is, and where it was when the last number went in. */
    let angle = 0
    let base = 0
    let direction: 1 | -1 = 1
    let done = false
    let notch = 0
    /** The furthest it has gone since the last number went in. */
    let furthest = 0

    const travel = () => (angle - base) * direction
    const number = () => wrap(Math.round(angle / STEP), SAFE_NUMBERS)
    /** Which way the drill says to turn: back again once it's on the right number. */
    const wayToGo = () => {
      if (!preview || done || !preview.startsWith(code)) return null
      const there = travel() > STEP / 2 && `${number()}` === preview[code.length]
      if (!there) return direction
      return code.length === digits - 1 ? null : -direction
    }
    const show = () => {
      plate.style.transform = `rotate(${angle}deg)`
      const another = !done && Math.round(travel() / STEP) > 0
      showCode(code + (another ? number() : ''))
      const wanted = wayToGo()
      for (const way of [1, -1] as const) arrows[way].classList.toggle('now', way === wanted)
    }
    const reset = () => {
      abandon.stop()
      code = ''
      // Rolls home the short way.
      angle = turnBetween(0, angle)
      plate.style.transition = 'none'
      plate.style.transform = `rotate(${angle}deg)`
      void plate.getBoundingClientRect()
      plate.style.transition = 'transform 0.4s'
      angle = base = notch = furthest = 0
      direction = 1
      done = false
      show()
    }
    /** Whether it has got as far as another number. */
    const moved = () => !done && Math.round(furthest / STEP) > 0
    /**
     * Puts in the number that it got to, after which it has to turn the other way.
     * Turning back does this, or for the last number, letting go. There's never any waiting.
     */
    const enter = () => {
      base += Math.round(furthest / STEP) * STEP * direction
      code += wrap(Math.round(base / STEP), SAFE_NUMBERS)
      direction = direction === 1 ? -1 : 1
      furthest = 0
      clunk()
      tone(700, 0.08, 'square')
      if (code.length < digits) return
      done = true
      angle = base
      emit(code)
      // Leave it up for a moment, then relock.
      abandon.restart(1100)
    }
    const abandon = idler(8000, signal, reset)

    show()
    dragRound(svg, CENTRE, {
      down: () => {
        if (done) reset()
        plate.style.transition = 'none'
        abandon.stop()
      },
      move: turned => {
        if (done || !turned) return
        // It can be nudged back after going too far, but not turned the wrong way.
        const wanted = travel() + turned * direction
        if (wanted < -10) arrows[direction].animate(
          [{opacity: 1}, {opacity: 0.2}, {opacity: 1}], {duration: 350}
        )
        angle = base + clamp(wanted, -10, STEP * (SAFE_NUMBERS - 1) + 10) * direction
        furthest = Math.max(furthest, travel())
        if (moved() && furthest - travel() > TURNED_BACK) enter()
        if (Math.round(angle / STEP) !== notch) {
          notch = Math.round(angle / STEP)
          tick()
        }
        show()
      },
      up: cancelled => {
        if (done) return
        plate.style.transition = 'transform 0.1s'
        angle = Math.round(angle / STEP) * STEP
        // It counts as having got to wherever it settles, even if it went too far first.
        furthest = travel()
        abandon.restart()
        if (!cancelled && moved() && code.length === digits - 1) enter()
        show()
      }
    })
    return {
      *demo(goal) {
        /** How far from the middle the finger takes hold. */
        const GRIP = 30
        let [at, from, way] = [angle, number(), direction]
        const path: {x: number; y: number; hold?: number}[] = arc(CENTRE, GRIP, 0, 1)
        for (const digit of goal) {
          const next = at + STEP * wrap((Number(digit) - from) * way, SAFE_NUMBERS) * way
          path.push(...arc(CENTRE, GRIP, at, next))
          path[path.length - 1].hold = 300
          at = next
          from = Number(digit)
          way = way === 1 ? -1 : 1
        }
        yield {on: svg, path}
      }
    }
  }
})
