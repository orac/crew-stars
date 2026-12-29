import {arc, clamp, distance, minBy, pointAt, turnBetween} from '../geometry.ts'
import {createDetents} from '../haptics.ts'
import {clunk, tick} from '../sound.ts'
import {turnArrow} from './arrow.ts'
import {anyDigits, codeDisplayWithCap, codeEntry, codeLength} from './code.ts'
import {canvas, dragRound, draw, idler} from './parts.ts'
import {control, fixed} from './widget.ts'

export const phone = control({
  label: 'Telephone', level: 2, size: 'block', seconds: 30,
  hint: 'Pull each number round to the stop, then let go. It goes back by itself.',
  options: fixed(),
  digits: codeLength(6),
  secondsPerDigit: 6.5,
  target: anyDigits,
  order: (name, value) => `Dial ${[...value].join('-')} on the ${name}`,

  mount(root, {name, digits, preview}, emit, signal) {
    /** Where the finger stop is, clockwise from the top, and the gap between holes. */
    const [STOP, GAP] = [120, 30]
    const [CX, CY] = [73, 71]
    const CENTRE = {x: CX, y: CY}
    /** How far out the holes are, and how far the first is from the stop. */
    const [HOLES_AT, FIRST] = [41, 60]
    /** How big the label in the middle is, which is as big as the holes allow. */
    const LABEL = 29
    root.classList.add('dialled')
    const show = codeDisplayWithCap(root, digits, 'Hang up', () => entry.clear())
    const entry = codeEntry(digits, show, emit)

    const svg = canvas(root, 146, 130)
    draw(svg, 'circle', {cx: CX + 1, cy: CY + 2, r: 57, fill: '#000', opacity: 0.4})
    draw(svg, 'circle', {cx: CX, cy: CY, r: 57, fill: 'url(#bakelite)', class: 'edge'})
    draw(svg, 'circle', {cx: CX, cy: CY, r: 53, fill: '#efe7cf'})
    const spot = (heading: number, radius: number) => pointAt(CENTRE, radius, heading)
    // One is nearest the stop and nought the furthest, anticlockwise, as they were.
    const holes = [...'1234567890'].map((digit, i) => ({digit, heading: STOP - FIRST - GAP * i, turn: FIRST + GAP * i}))
    for (const {digit, heading} of holes) {
      const {x, y} = spot(heading, HOLES_AT)
      draw(svg, 'text', {x, y: y + 5.5, class: 'engraved middle phone-number'}, digit)
    }
    const wheel = draw(svg, 'g', {})
    const ring = (x: number, y: number, r: number) =>
      `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
    draw(wheel, 'path', {
      d: ring(CX, CY, 53) + holes.map(({heading}) => {
        const {x, y} = spot(heading, HOLES_AT)
        return ring(x, y, 9.6)
      }).join(''),
      fill: 'url(#chrome)', 'fill-rule': 'evenodd', class: 'edge'
    })
    // Its name goes in the middle, as the number did on a real one, so the style sheet hides it from the top.
    draw(svg, 'circle', {cx: CX, cy: CY, r: LABEL, fill: '#efe7cf', class: 'edge'})
    const words = name.split(' ')
    const size = Math.min(15, (1.75 * LABEL) / (Math.max(...words.map(({length}) => length)) * 0.52))
    words.forEach((word, i) => {
      const y = CY + size * (i - (words.length - 1) / 2 + 0.36)
      draw(svg, 'text', {x: CX, y, class: 'engraved middle exchange', style: `font-size: ${size}px`}, word)
    })
    const [inner, outer] = [spot(STOP, 33), spot(STOP + 3, 56)]
    draw(svg, 'path', {d: `M${outer.x} ${outer.y}L${inner.x} ${inner.y}`, class: 'finger-stop shade'})
    draw(svg, 'path', {d: `M${outer.x} ${outer.y}L${inner.x} ${inner.y}`, class: 'finger-stop'})

    // Which way to pull it. Only the drill says so, and not while it springs back,
    // which needs no help.
    const pull = turnArrow(svg, CX, CY, 63, 1, 48)
    const point = (returning: boolean) => pull.classList.toggle('now', !!preview && !returning)
    point(false)

    let turned = 0
    let held: (typeof holes)[number] | null = null
    let frame = 0
    signal.addEventListener('abort', () => cancelAnimationFrame(frame))
    // Every number passed is felt, either way, and so are the stop and getting back to where it started.
    const turnedTo = createDetents(0)
    const turn = (to: number) => {
      turned = to
      turnedTo(turned / GAP)
      wheel.setAttribute('transform', `rotate(${turned} ${CX} ${CY})`)
    }
    /** The spring takes it back, clicking once for each number it passes. */
    const goBack = () => {
      cancelAnimationFrame(frame)
      if (!turned) return point(false)
      point(true)
      let before = performance.now()
      const step = (now: number) => {
        const next = Math.max(0, turned - Math.max(0, now - before) * 0.55)
        before = now
        if (Math.floor(next / GAP) < Math.floor(turned / GAP)) tick()
        turn(next)
        if (next) frame = requestAnimationFrame(step)
        else point(false)
      }
      frame = requestAnimationFrame(step)
    }
    const idle = idler(8000, signal, entry.clear)

    show('')
    dragRound(svg, CENTRE, {
      down: (heading, at) => {
        const off = (hole: (typeof holes)[number]) => Math.abs(turnBetween(hole.heading, heading))
        const nearest = minBy(holes, off)
        const out = distance(at, CENTRE)
        held = out > 22 && out < 62 && off(nearest) < 18 ? nearest : null
        if (!held) return
        cancelAnimationFrame(frame)
        turn(0)
        point(false)
        idle.stop()
      },
      move: by => {
        if (!held) return
        turn(clamp(turned + by, 0, held.turn))
        if (turned < held.turn - 7) return
        // It has reached the stop.
        turn(held.turn)
        const {digit} = held
        held = null
        point(true) // Time to let go.
        clunk()
        entry.add(digit)
      },
      up: () => {
        held = null
        idle.restart()
        goBack()
      }
    })
    return {
      *demo(goal) {
        for (const digit of goal) {
          const {heading} = holes.find(hole => hole.digit === digit)!
          yield {on: svg, path: arc(CENTRE, HOLES_AT, heading, STOP)}
        }
      }
    }
  }
})
