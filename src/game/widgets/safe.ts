import {createCombination} from '../combination.ts'
import {arc, wrap} from '../geometry.ts'
import {clunk, tick, tone} from '../sound.ts'
import {turnArrow} from './arrow.ts'
import {codeDisplayWithCap, codeLength} from './code.ts'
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
    root.classList.add('dialled')
    const showCode = codeDisplayWithCap(root, digits, 'Reset', () => reset())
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

    const dial = createCombination(SAFE_NUMBERS, digits)
    /** Which way the drill says to turn: back again once it's on the right number. */
    const wayToGo = () => {
      const code = dial.code()
      if (!preview || dial.isDone() || !preview.startsWith(code)) return null
      if (dial.next() !== preview[code.length]) return dial.way()
      return code.length === digits - 1 ? null : -dial.way()
    }
    const show = () => {
      plate.style.transform = `rotate(${dial.angle()}deg)`
      showCode(dial.code() + dial.next())
      const wanted = wayToGo()
      for (const way of [1, -1] as const) arrows[way].classList.toggle('now', way === wanted)
    }
    const reset = () => {
      abandon.stop()
      plate.style.transition = 'none'
      plate.style.transform = `rotate(${dial.reset()}deg)`
      void plate.getBoundingClientRect()
      plate.style.transition = 'transform 0.4s'
      show()
    }
    const abandon = idler(8000, signal, reset)
    /** For when a number has gone in. */
    const enter = () => {
      clunk()
      tone(700, 0.08, 'square')
      if (!dial.isDone()) return
      emit(dial.code())
      // Leave it up for a moment, then relock.
      abandon.restart(1100)
    }

    show()
    dragRound(svg, CENTRE, {
      down: () => {
        if (dial.isDone()) reset()
        plate.style.transition = 'none'
        abandon.stop()
      },
      move: turned => {
        if (dial.isDone() || !turned) return
        const before = dial.next()
        if (dial.turn(turned)) enter()
        // It ticks as each number is reached.
        if (dial.next() && dial.next() !== before) tick()
        show()
      },
      up: cancelled => {
        if (dial.isDone()) return
        // The last number settles into place.
        plate.style.transition = 'transform 0.1s'
        abandon.restart()
        if (dial.release(cancelled)) enter()
        show()
      }
    })
    return {
      *demo(goal) {
        /** How far from the middle the finger takes hold. */
        const GRIP = 30
        let [at, from, way] = [0, 0, 1]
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
