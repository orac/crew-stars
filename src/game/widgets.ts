// How each kind of control looks and responds to fingers. A widget reports
// what was done to it with `emit`; the host decides whether anyone wanted that.
import {CHARGES, MELODY_LENGTH, NOTES, type Kind} from './kinds.ts'
import type {Control} from './protocol.ts'
import {createMatcher, distance, OUTLINES, type Point} from './shapes.ts'
import {paintSlime, wipe} from './slime.ts'
import {clunk, tick, tone} from './sound.ts'

type Mount = (
  root: HTMLElement,
  control: Pick<Control, 'options' | 'state' | 'digits'>,
  emit: (value: string) => void,
  /** Aborted when the panel is taken away. */
  signal: AbortSignal
) => void

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

const canvas = (root: HTMLElement, width: number, height: number) => {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`)
  root.append(svg)
  return svg
}

const draw = (
  parent: SVGElement,
  tag: string,
  attributes: Record<string, string | number>,
  text?: string
) => {
  const element = document.createElementNS('http://www.w3.org/2000/svg', tag)
  set(element, attributes)
  if (text !== undefined) element.textContent = text
  parent.append(element)
  return element
}
const set = (element: Element, attributes: Record<string, string | number>) => {
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, `${value}`)
}

const button = (root: HTMLElement, text: string, onPress: () => void) => {
  const element = document.createElement('button')
  element.type = 'button'
  element.textContent = text
  // Act on touch, not release: it feels better when you're in a panic.
  element.addEventListener('pointerdown', onPress)
  // Keyboard presses arrive as clicks with no pointer behind them.
  element.addEventListener('click', event => event.detail === 0 && onPress())
  root.append(element)
  return element
}

/** Follows one finger at a time, in the SVG's own coordinates. */
const drag = (
  svg: SVGSVGElement,
  on: {down?: (at: Point) => void; move?: (at: Point) => void; up?: () => void}
) => {
  let finger: number | null = null
  const locate = ({clientX, clientY}: PointerEvent): Point =>
    new DOMPoint(clientX, clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  const release = (event: PointerEvent) => {
    if (event.pointerId !== finger) return
    finger = null
    on.up?.()
  }
  svg.addEventListener('pointerdown', event => {
    if (finger !== null) return
    finger = event.pointerId
    svg.setPointerCapture(finger)
    const at = locate(event)
    on.down?.(at)
    on.move?.(at)
  })
  svg.addEventListener('pointermove', event => {
    if (event.pointerId === finger) on.move?.(locate(event))
  })
  svg.addEventListener('pointerup', release)
  svg.addEventListener('pointercancel', release)
}

/** Calls back once nothing has happened for a while. */
const idler = (ms: number, signal: AbortSignal, onIdle: () => void) => {
  let timer = 0
  signal.addEventListener('abort', () => clearTimeout(timer))
  return {
    restart: (wait = ms) => {
      clearTimeout(timer)
      timer = window.setTimeout(onIdle, wait)
    },
    stop: () => clearTimeout(timer)
  }
}

/** A push-button with a cap that travels, in one of a few plastics. */
const cap = (root: HTMLElement, text: string, colour: string, onPress: () => void) => {
  const element = button(root, text, onPress)
  element.className = `cap ${colour}`
  return element
}

const actions: Mount = (root, {options}, emit) => {
  root.classList.add('actions')
  options.forEach((verb, i) =>
    cap(root, verb, ['bone', 'amber', 'red', 'bone'][i % 4], () => {
      clunk()
      emit(verb)
    })
  )
}

/** The bat handle, nut and lamp shared by both kinds of toggle switch. */
const drawSwitch = (svg: SVGSVGElement, state: string, onFlip: (state: string) => void) => {
  const [x, y, reach] = [40, 54, 30]
  const lamp = draw(svg, 'g', {class: 'lamp'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 13, class: 'glow'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 9.5, fill: 'url(#chrome)'})
  draw(lamp, 'circle', {cx: 82, cy: 24, r: 7, class: 'bulb'})
  draw(lamp, 'ellipse', {cx: 80, cy: 21, rx: 2.5, ry: 1.8, fill: '#fff', opacity: 0.7})
  draw(svg, 'text', {x: 82, y: 54, class: 'engraved middle'}, 'ON')
  draw(svg, 'text', {x: 82, y: 90, class: 'engraved middle'}, 'OFF')
  draw(svg, 'path', {d: 'M68 50H60M68 86H60', class: 'line'})
  draw(svg, 'path', {
    d: `M${x - 20} ${y}l10 -17h20l10 17l-10 17h-20z`, fill: 'url(#chrome)', class: 'edge'
  })
  draw(svg, 'circle', {cx: x, cy: y, r: 10, fill: '#111'})
  const shadow = draw(svg, 'ellipse', {rx: 11, ry: 8, fill: '#000', opacity: 0.35})
  const bat = draw(svg, 'path', {fill: 'url(#steel)', class: 'edge'})
  const tip = draw(svg, 'ellipse', {rx: 9.5, fill: 'url(#chromeball)', class: 'edge'})

  let start = 0
  const rest = () => (state === 'ON' ? -1 : 1)
  /** -1 is fully up, 1 fully down. */
  const lean = (amount: number) => {
    const end = y + amount * reach
    set(bat, {d: `M${x - 5} ${y}L${x - 9} ${end}H${x + 9}L${x + 5} ${y}Z`})
    set(tip, {cx: x, cy: end, ry: 7 + 2.5 * (1 - Math.abs(amount))})
    set(shadow, {cx: x + 5, cy: end + 5})
  }
  const show = () => {
    lean(rest())
    lamp.classList.toggle('lit', state === 'ON')
  }
  show()
  return {
    down: (at: Point) => (start = at.y),
    /** It has to be flicked: a tap does nothing but look hopeful. */
    move: (at: Point) => {
      const amount = clamp(rest() + (at.y - start) / 17, -1, 1)
      if (amount * rest() > -0.15) return lean(amount)
      state = state === 'ON' ? 'OFF' : 'ON'
      start = at.y
      show()
      clunk()
      onFlip(state)
    },
    up: show
  }
}

const toggle: Mount = (root, {state}, emit) => {
  const svg = canvas(root, 104, 108)
  drag(svg, drawSwitch(svg, state, emit))
}

const guarded: Mount = (root, {state}, emit, signal) => {
  const svg = canvas(root, 104, 108)
  const lever = drawSwitch(svg, state, flipped => {
    emit(flipped)
    idle.restart(1300)
  })
  const cover = draw(svg, 'g', {class: 'cover'})
  draw(cover, 'rect', {x: 13, y: 8, width: 54, height: 92, rx: 5, fill: 'url(#guard)', class: 'edge'})
  draw(cover, 'rect', {x: 18, y: 74, width: 44, height: 20, rx: 2, fill: 'url(#hazard)'})
  draw(cover, 'path', {d: 'M40 62V30M29 41L40 29L51 41', class: 'arrow'})
  const flipped = draw(svg, 'rect', {
    x: 13, y: 0, width: 54, height: 11, rx: 3, fill: 'url(#guard)', class: 'edge'
  })
  draw(svg, 'rect', {x: 10, y: 5, width: 60, height: 6, rx: 3, fill: 'url(#steel)', class: 'edge'})

  let open = false
  let opening = false
  let from = 0
  const show = () => {
    cover.setAttribute('visibility', open ? 'hidden' : 'visible')
    flipped.setAttribute('visibility', open ? 'visible' : 'hidden')
  }
  const idle = idler(5000, signal, () => {
    open = false
    show()
    clunk()
  })
  show()
  drag(svg, {
    down: at => {
      opening = !open
      from = at.y
      if (open) lever.down(at)
    },
    move: at => {
      if (!opening) {
        if (open) lever.move(at)
      } else if (!open && from - at.y > 18) {
        // The switch itself then needs a flick of its own.
        open = true
        show()
        clunk()
        idle.restart()
      }
    },
    up: () => {
      if (!opening) lever.up()
    }
  })
}

const lever: Mount = (root, {state, options}, emit) => {
  const svg = canvas(root, 120, 108)
  const stops = [20, 54, 88]
  let y = stops[options.indexOf(state)]
  draw(svg, 'rect', {x: 14, y: 4, width: 48, height: 100, rx: 5, fill: 'url(#steel)', class: 'edge'})
  draw(svg, 'rect', {x: 33, y: 12, width: 10, height: 84, rx: 5, class: 'well'})
  options.forEach((option, i) => {
    draw(svg, 'path', {d: `M62 ${stops[i]}h8`, class: 'line'})
    draw(svg, 'text', {x: 74, y: stops[i] + 4, class: 'engraved'}, option)
  })
  const arm = draw(svg, 'path', {class: 'rod'})
  const shadow = draw(svg, 'ellipse', {cx: 43, rx: 17, ry: 14, fill: '#000', opacity: 0.35})
  const ball = draw(svg, 'circle', {cx: 38, r: 16, fill: 'url(#redball)', class: 'edge'})
  const show = () => {
    set(arm, {d: `M38 54L38 ${y}`})
    set(shadow, {cy: y + 7})
    set(ball, {cy: y})
  }
  const nearest = () =>
    stops.reduce((best, stop, i) => (Math.abs(stop - y) < Math.abs(stops[best] - y) ? i : best), 0)
  show()
  drag(svg, {
    move: at => {
      y = clamp(at.y, stops[0], stops[2])
      show()
    },
    up: () => {
      const stop = nearest()
      y = stops[stop]
      show()
      clunk()
      emit(options[stop])
    }
  })
}

const slider: Mount = (root, {state, options}, emit) => {
  const svg = canvas(root, 140, 84)
  const gap = 108 / (options.length - 1)
  const left = 16
  let x = left + gap * options.indexOf(state)
  options.forEach((option, i) => {
    draw(svg, 'path', {d: `M${left + gap * i} 14V58`, class: 'line'})
    draw(svg, 'text', {x: left + gap * i, y: 78, class: 'engraved middle'}, option)
  })
  draw(svg, 'rect', {x: 6, y: 32, width: 128, height: 8, rx: 4, class: 'well'})
  // A mixing-desk fader cap.
  const handle = draw(svg, 'g', {})
  draw(handle, 'rect', {x: -9, y: 14, width: 24, height: 50, rx: 3, fill: '#000', opacity: 0.35})
  draw(handle, 'rect', {x: -12, y: 10, width: 24, height: 50, rx: 3, fill: 'url(#fader)', class: 'edge'})
  draw(handle, 'path', {d: 'M0 11V59', stroke: '#fff', 'stroke-width': 2.5})
  const show = () => handle.setAttribute('transform', `translate(${x} 0)`)
  show()
  drag(svg, {
    move: at => {
      x = clamp(at.x, left, left + 108)
      show()
    },
    up: () => {
      const stop = Math.round((x - left) / gap)
      x = left + gap * stop
      show()
      tick()
      emit(options[stop])
    }
  })
}

const pump: Mount = (root, _, emit, signal) => {
  root.classList.add('pump')
  let count = 0
  const counter = document.createElement('output')
  const show = () => (counter.textContent = `${count}`.padStart(2, '0'))
  const idle = idler(1800, signal, () => {
    count = 0
    show()
  })
  const handle = button(root, '', () => {
    count++
    show()
    clunk()
    tone(120 + count * 40, 0.12, 'sine')
    idle.restart()
    emit(`${count}`)
  })
  handle.setAttribute('aria-label', 'Pump')
  // A stirrup pump: the T-handle drives down into the barrel (see .piston).
  const svg = canvas(handle, 90, 108)
  draw(svg, 'ellipse', {cx: 47, cy: 99, rx: 34, ry: 7, fill: '#000', opacity: 0.35})
  const piston = draw(svg, 'g', {class: 'piston'})
  draw(piston, 'rect', {x: 40, y: 14, width: 10, height: 52, fill: 'url(#steel)', class: 'edge'})
  draw(piston, 'rect', {x: 10, y: 5, width: 70, height: 16, rx: 8, fill: 'url(#guard)', class: 'edge'})
  draw(piston, 'rect', {x: 16, y: 7.5, width: 58, height: 4, rx: 2, fill: '#fff', opacity: 0.35})
  draw(svg, 'rect', {x: 27, y: 55, width: 36, height: 42, rx: 3, fill: 'url(#brass)', class: 'edge'})
  draw(svg, 'rect', {x: 23, y: 50, width: 44, height: 10, rx: 3, fill: 'url(#steel)', class: 'edge'})
  draw(svg, 'rect', {x: 15, y: 92, width: 60, height: 9, rx: 3, fill: 'url(#steel)', class: 'edge'})
  root.append(counter)
  show()
}

type Vector = [x: number, y: number, z: number]

/** Turns a point about the centre, as if the front were pushed towards (dx, dy). */
const roll = ([x, y, z]: Vector, dx: number, dy: number, angle: number): Vector => {
  const along = x * dx + y * dy
  const shift = along * Math.cos(angle) + z * Math.sin(angle) - along
  return [x + dx * shift, y + dy * shift, z * Math.cos(angle) - along * Math.sin(angle)]
}

const trackball: Mount = (root, {state, options}, emit, signal) => {
  const R = 38
  const svg = canvas(root, 100, 100)
  draw(svg, 'circle', {cx: 50, cy: 50, r: 48, fill: 'url(#steel)', class: 'edge'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 42, fill: '#0b0b0a'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: R, fill: '#e9e0c6'})

  // Flat drawings of the marks, wrapped onto the ball around their centres.
  const box = (x: number, y: number, w: number, h: number) => [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
  const loop = (radius: number, inner = radius, points = 24) =>
    Array.from({length: points}, (_, i) => {
      const angle = (i / points) * 2 * Math.PI
      const reach = i % 2 ? inner : radius
      return [reach * Math.sin(angle), -reach * Math.cos(angle)]
    })
  const designs: Record<string, {colour: string; paths: number[][][]}> = {
    CROSS: {colour: '#c4200f', paths: [box(-0.36, -0.12, 0.72, 0.24), box(-0.12, -0.36, 0.24, 0.72)]},
    RING: {colour: '#1f5fb8', paths: [loop(0.36), loop(0.2).reverse()]},
    STAR: {colour: '#1d1e1a', paths: [loop(0.42, 0.17, 10)]},
    ARROW: {
      colour: '#1c7a35',
      paths: [[[0, -0.4], [0.32, -0.02], [0.13, -0.02], [0.13, 0.36], [-0.13, 0.36], [-0.13, -0.02], [-0.32, -0.02]]]
    }
  }

  // Four marks around a pole, near enough that a neighbour is always in view.
  const TILT = 0.84
  const marks = options.map((name, i) => {
    const around = (i * Math.PI) / 2
    const place = ([u, v]: number[]): Vector => {
      const size = Math.hypot(u, v, 1)
      const flat: Vector = [u / size, v / size, 1 / size]
      return roll(flat, Math.cos(around), Math.sin(around), TILT)
    }
    const element = draw(svg, 'path', {fill: designs[name].colour, 'data-mark': name})
    return {name, centre: place([0, 0]), paths: designs[name].paths.map(path => path.map(place)), element}
  })
  // Specks make the rolling visible between marks.
  let specks = Array.from({length: 70}, (_, i): Vector => {
    const z = 1 - (2 * (i + 0.5)) / 70
    const flat = Math.sqrt(1 - z * z)
    return [flat * Math.cos(i * 2.4), flat * Math.sin(i * 2.4), z]
  }).filter(speck => marks.every(({centre}) => Math.hypot(...speck.map((n, i) => n - centre[i])) > 0.5))
  const dust = draw(svg, 'path', {class: 'dust'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: R, fill: 'url(#gloss)'})
  draw(svg, 'path', {d: 'M50 28v7M50 65v7M28 50h7M65 50h7', class: 'sight'})

  const show = () => {
    for (const {centre, paths, element} of marks) {
      const d = paths.map(path =>
        `M${path
          .map(([x, y, z]) => {
            // Points over the horizon are pulled back to the edge.
            const pull = z < 0 ? 1 / Math.hypot(x, y) : 1
            return `${(50 + R * x * pull).toFixed(1)} ${(50 + R * y * pull).toFixed(1)}`
          })
          .join('L')}Z`
      )
      element.setAttribute('d', centre[2] > -0.25 ? d.join('') : '')
    }
    dust.setAttribute('d', specks.filter(([, , z]) => z > 0.1)
      .map(([x, y]) => `M${(50 + R * x).toFixed(1)} ${(50 + R * y).toFixed(1)}h.01`).join(''))
  }
  const turn = (x: number, y: number, angle: number) => {
    const length = Math.hypot(x, y)
    if (!length) return
    const move = (point: Vector) => roll(point, x / length, y / length, angle)
    for (const mark of marks) {
      mark.centre = move(mark.centre)
      mark.paths = mark.paths.map(path => path.map(move))
    }
    specks = specks.map(move)
  }
  const offCentre = ({centre}: (typeof marks)[number]) => Math.acos(clamp(centre[2], -1, 1))

  let frame = 0
  signal.addEventListener('abort', () => cancelAnimationFrame(frame))
  const settle = (mark: (typeof marks)[number]) => {
    const [x, y] = mark.centre
    const angle = offCentre(mark)
    turn(-x, -y, angle > 0.02 ? angle * 0.35 : angle)
    show()
    if (angle > 0.02) frame = requestAnimationFrame(() => settle(mark))
  }

  const first = marks.find(({name}) => name === state)!
  turn(-first.centre[0], -first.centre[1], offCentre(first))
  show()
  let last: Point = {x: 0, y: 0}
  drag(svg, {
    down: at => {
      cancelAnimationFrame(frame)
      last = at
    },
    move: at => {
      turn(at.x - last.x, at.y - last.y, distance(at, last) / R)
      last = at
      show()
    },
    up: () => {
      const nearest = marks.reduce((a, b) => (offCentre(b) < offCentre(a) ? b : a))
      if (offCentre(nearest) > 0.42) return
      settle(nearest)
      clunk()
      emit(nearest.name)
    }
  })
}

const gearstick: Mount = (root, {state, options}, emit) => {
  const [TOP, NEUTRAL, BOTTOM] = [35, 63, 91]
  const columns = [24, 60, 96]
  const svg = canvas(root, 120, 126)
  const gears = options.map((name, i) => ({name, x: columns[i >> 1], y: i % 2 ? BOTTOM : TOP}))
  draw(svg, 'rect', {x: 2, y: 2, width: 116, height: 122, rx: 8, fill: 'url(#steel)', class: 'edge'})
  const track = `M24 ${NEUTRAL}H96${columns.map(x => `M${x} ${TOP}V${BOTTOM}`).join('')}`
  draw(svg, 'path', {d: track, class: 'gate rim'})
  draw(svg, 'path', {d: track, class: 'gate'})
  for (const {name, x, y} of gears) {
    draw(svg, 'text', {x, y: y === TOP ? 18 : 119, class: 'engraved middle'}, name === 'REVERSE' ? 'R' : name[0])
  }
  const rod = draw(svg, 'path', {class: 'rod'})
  const shadow = draw(svg, 'circle', {r: 14, fill: '#000', opacity: 0.4})
  const knob = draw(svg, 'g', {})
  draw(knob, 'circle', {r: 14, fill: 'url(#bakelite)', class: 'edge'})
  draw(knob, 'path', {d: 'M-5 -5V5M0 -5V5M5 -5V5M-5 0H5', stroke: '#fff', 'stroke-width': 1.4})

  let {x, y} = gears.find(({name}) => name === state)!
  const show = () => {
    set(rod, {d: `M60 ${NEUTRAL}L${x} ${y}`})
    set(shadow, {cx: x + 4, cy: y + 6})
    set(knob, {transform: `translate(${x} ${y})`})
  }
  /** Moves towards the finger, but only along the track. */
  const step = (at: Point) => {
    if (y !== NEUTRAL) y = Math.abs(at.y - NEUTRAL) < 11 ? NEUTRAL : clamp(at.y, TOP, BOTTOM)
    if (y !== NEUTRAL) return
    const column = columns.reduce((a, b) => (Math.abs(b - at.x) < Math.abs(a - at.x) ? b : a))
    x = clamp(at.x, columns[0], columns[2])
    if (Math.abs(at.y - NEUTRAL) >= 11 && Math.abs(x - column) <= 11) {
      x = column
      y = clamp(at.y, TOP, BOTTOM)
    }
  }
  show()
  let last: Point = {x, y}
  let grip: Point = {x: 0, y: 0}
  drag(svg, {
    // Wherever you take hold, the stick moves with you rather than jumping.
    down: at => {
      grip = {x: at.x - x, y: at.y - y}
      last = {x, y}
    },
    move: at => {
      const goal = {x: at.x - grip.x, y: at.y - grip.y}
      // Small steps, so a quick flick still has to go round the corners.
      const steps = Math.ceil(distance(last, goal) / 3) || 1
      for (let i = 1; i <= steps; i++) {
        step({x: last.x + ((goal.x - last.x) * i) / steps, y: last.y + ((goal.y - last.y) * i) / steps})
      }
      last = goal
      show()
    },
    up: () => {
      const gear = gears.find(gear => distance(gear, {x, y}) < 15)
      if (gear) ({x, y} = gear)
      else y = NEUTRAL
      show()
      clunk()
      if (gear) emit(gear.name)
    }
  })
}

const safe: Mount = (root, {digits}, emit, signal) => {
  const STEP = 36
  root.classList.add('safe')
  const display = button(root, '', () => reset())
  display.className = 'display'
  display.style.setProperty('--digits', `${digits}`)
  display.setAttribute('aria-label', 'Start again')
  const svg = canvas(root, 116, 108)
  draw(svg, 'circle', {cx: 60, cy: 60, r: 47, fill: '#000', opacity: 0.35})
  draw(svg, 'circle', {cx: 58, cy: 57, r: 47, fill: 'url(#chrome)', class: 'edge'})
  const plate = draw(svg, 'g', {})
  draw(plate, 'circle', {cx: 58, cy: 57, r: 43, fill: '#161614'})
  for (let i = 0; i < 50; i++) {
    const long = i % 5 === 0
    draw(plate, 'path', {
      d: `M58 15V${long ? 22 : 18}`, transform: `rotate(${i * 7.2} 58 57)`,
      stroke: '#f4eede', 'stroke-width': long ? 1.8 : 0.8
    })
  }
  for (let i = 0; i < 10; i++) {
    draw(plate, 'text', {x: 58, y: 35, class: 'dial-number middle', transform: `rotate(${i * STEP} 58 57)`}, `${i}`)
  }
  draw(plate, 'circle', {cx: 58, cy: 57, r: 18, fill: 'url(#chrome)', class: 'edge'})
  draw(plate, 'path', {d: 'M58 42V72M43 57H73', stroke: '#33312c', 'stroke-width': 4, 'stroke-linecap': 'round'})
  draw(svg, 'path', {d: 'M51 2H65L58 14Z', fill: '#d42d1b', class: 'edge'})

  let code = ''
  /** Total turn. Clockwise is positive, and brings lower numbers to the top. */
  let angle = 0
  /** The furthest it's been since the last change of direction, and that direction. */
  let turningPoint = 0
  let direction = 0
  let last = 0
  let notch = 0
  let done = false

  const pointer = (at: number) => (((Math.round(-at / STEP) % 10) + 10) % 10)
  const show = () => {
    plate.setAttribute('transform', `rotate(${angle} 58 57)`)
    const current = done || !direction ? '' : `${pointer(angle)}`
    display.textContent = (code + current).padEnd(digits, '_').slice(0, digits)
  }
  const reset = () => {
    finish.stop()
    abandon.stop()
    code = ''
    angle = turningPoint = notch = direction = 0
    done = false
    show()
  }
  const enter = (digit: number) => {
    code += digit
    tone(700, 0.08, 'square')
    if (code.length < digits) return
    done = true
    clunk()
    emit(code)
    // Leave it up for a moment, then relock.
    abandon.restart(900)
  }
  /** The last number has no turn after it, so letting go is what enters it. */
  const finish = idler(650, signal, () => {
    if (!done && direction && code.length === digits - 1) {
      enter(pointer(angle))
      show()
    }
  })
  const abandon = idler(8000, signal, reset)
  const heading = (at: Point) => (Math.atan2(at.x - 58, 57 - at.y) * 180) / Math.PI

  show()
  drag(svg, {
    down: at => {
      if (done) reset()
      last = heading(at)
      finish.stop()
      abandon.stop()
    },
    move: at => {
      const turned = turnBetween(last, heading(at))
      last = heading(at)
      if (done || !turned) return
      angle += turned
      if (!direction) {
        if (Math.abs(angle) > 12) direction = Math.sign(angle)
        turningPoint = angle
      } else if ((angle - turningPoint) * direction > 0) {
        turningPoint = angle
      } else if (Math.abs(angle - turningPoint) > 15) {
        // It has gone back on itself, so where it turned round was a number.
        enter(pointer(turningPoint))
        direction = -direction
        turningPoint = angle
      }
      if (Math.round(angle / STEP) !== notch) {
        notch = Math.round(angle / STEP)
        tick()
      }
      show()
    },
    up: () => {
      if (done) return
      // Settle on the nearest number.
      angle = Math.round(angle / STEP) * STEP
      if ((angle - turningPoint) * direction > 0) turningPoint = angle
      show()
      finish.restart()
      abandon.restart()
    }
  })
}

const dial: Mount = (root, {state, options}, emit) => {
  const svg = canvas(root, 100, 100)
  const step = 360 / options.length
  let angle = step * options.indexOf(state)
  let grip = 0
  options.forEach((option, i) => {
    const radians = (step * i * Math.PI) / 180
    draw(svg, 'text', {
      x: 50 + 42 * Math.sin(radians), y: 50 - 42 * Math.cos(radians) + 4.5, class: 'engraved middle'
    }, option)
  })
  draw(svg, 'circle', {cx: 52, cy: 54, r: 31, fill: '#000', opacity: 0.35})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 31, fill: 'url(#chrome)', class: 'edge'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 28, fill: 'url(#bakelite)'})
  const knob = draw(svg, 'g', {})
  draw(knob, 'path', {d: 'M41 74L43 22Q50 17 57 22L59 74Q50 80 41 74Z', fill: 'url(#fader)', class: 'edge'})
  draw(knob, 'path', {d: 'M50 42V22', stroke: '#fff', 'stroke-width': 3.5, 'stroke-linecap': 'round'})
  const show = () => knob.setAttribute('transform', `rotate(${angle} 50 50)`)
  show()
  drag(svg, {
    // Touching a number turns straight to it; grabbing the knob doesn't jump.
    down: at => (grip = distance(at, {x: 50, y: 50}) > 31 ? 0 : heading(at) - angle),
    move: at => {
      angle = heading(at) - grip
      show()
    },
    up: () => {
      const stop = ((Math.round(angle / step) % options.length) + options.length) % options.length
      angle = step * stop
      show()
      tick()
      emit(options[stop])
    }
  })
}

const crank: Mount = (root, _, emit, signal) => {
  const svg = canvas(root, 100, 100)
  draw(svg, 'circle', {cx: 50, cy: 50, r: 46, fill: 'url(#steel)', class: 'edge'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 40, class: 'well'})
  const arm = draw(svg, 'g', {})
  draw(arm, 'path', {d: 'M42 52L45 16H55L58 52Z', fill: 'url(#chrome)', class: 'edge'})
  draw(arm, 'circle', {cx: 50, cy: 17, r: 13, fill: 'url(#redball)', class: 'edge'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 16, fill: 'url(#chrome)', class: 'edge'})
  draw(svg, 'rect', {x: 40, y: 41, width: 20, height: 18, rx: 2, fill: '#120400'})
  const label = draw(svg, 'text', {x: 50, y: 56.5, class: 'readout middle'}, '0')

  let last = 0
  let turned = 0
  let turns = 0
  const idle = idler(2000, signal, () => {
    turned = turns = 0
    label.textContent = '0'
  })
  drag(svg, {
    down: at => {
      last = heading(at)
      idle.stop()
    },
    move: at => {
      const now = heading(at)
      // The short way round, so that crossing the top doesn't undo a turn.
      turned += turnBetween(last, now)
      last = now
      arm.setAttribute('transform', `rotate(${now} 50 50)`)
      const complete = Math.floor(Math.abs(turned) / 360)
      if (complete > turns) {
        turns = complete
        label.textContent = `${turns}`
        tone(200 + turns * 60, 0.1)
        emit(`${turns}`)
      }
    },
    up: () => idle.restart()
  })
}

const charge: Mount = (root, _, emit, signal) => {
  const svg = canvas(root, 120, 62)
  const fullMs = 2600
  const zone = (level: number) => Math.floor(level * 4) - 1 // Below a quarter: none.
  // A glass discharge tube between two brass terminals.
  draw(svg, 'rect', {x: 1, y: 20, width: 118, height: 36, rx: 5, fill: 'url(#brass)', class: 'edge'})
  draw(svg, 'rect', {x: 6, y: 17, width: 108, height: 42, rx: 9, fill: '#160b1c', class: 'edge'})
  const bar = draw(svg, 'rect', {x: 6, y: 21, width: 0, height: 34, rx: 6, fill: 'url(#plasma)'})
  draw(svg, 'rect', {x: 10, y: 20, width: 100, height: 8, rx: 4, fill: '#fff', opacity: 0.22})
  CHARGES.forEach((name, i) => {
    draw(svg, 'path', {d: `M${33 + 27 * i} 14V59`, stroke: '#f4eede', 'stroke-width': 1.5})
    draw(svg, 'text', {x: 46.5 + 27 * i, y: 11, class: 'engraved small middle'}, name)
  })
  let started: number | null = null
  let frame = 0
  const level = () => (started === null ? 0 : (performance.now() - started) / fullMs)
  const reset = () => {
    started = null
    cancelAnimationFrame(frame)
    bar.setAttribute('width', '0')
  }
  const grow = () => {
    if (level() >= 1) {
      reset()
      tone(110, 0.3, 'sawtooth')
      return
    }
    bar.setAttribute('width', `${108 * level()}`)
    frame = requestAnimationFrame(grow)
  }
  signal.addEventListener('abort', reset)
  drag(svg, {
    down: () => {
      started = performance.now()
      grow()
    },
    up: () => {
      const reached = zone(level())
      reset()
      if (reached >= 0) {
        tone(400 + 200 * reached, 0.2)
        emit(CHARGES[Math.min(reached, CHARGES.length - 1)])
      }
    }
  })
}

const patch: Mount = (root, {state, options}, emit) => {
  const svg = canvas(root, 140, 100)
  const glyphs: Record<string, string> = {SUN: '☀', MOON: '☾', STAR: '★', HEART: '♥'}
  const sockets = options.map((name, i) => ({name, x: 72 + 44 * (i % 2), y: 22 + 50 * (i >> 1)}))
  for (const {name, x, y} of sockets) {
    draw(svg, 'circle', {cx: x, cy: y, r: 15, fill: 'url(#chrome)', class: 'edge'})
    draw(svg, 'circle', {cx: x, cy: y, r: 9, fill: '#0b0b0b'})
    // The variation selector asks for a plain glyph rather than an emoji.
    draw(svg, 'text', {x, y: y + 26, class: 'engraved small middle'}, `${glyphs[name]}\uFE0E ${name}`)
  }
  const cableShadow = draw(svg, 'path', {class: 'cable shade', transform: 'translate(2 4)'})
  const cable = draw(svg, 'path', {class: 'cable'})
  const shine = draw(svg, 'path', {class: 'cable shine', transform: 'translate(-0.5 -1.5)'})
  const plug = draw(svg, 'g', {})
  draw(plug, 'circle', {r: 11, fill: 'url(#bakelite)', class: 'edge'})
  draw(plug, 'circle', {r: 6, fill: 'url(#brass)', class: 'edge'})
  const show = ({x, y}: Point) => {
    for (const path of [cableShadow, cable, shine]) {
      set(path, {d: `M4 50C30 95 ${x - 30} ${y + 30} ${x} ${y}`})
    }
    set(plug, {transform: `translate(${x} ${y})`})
  }
  let home = sockets.find(({name}) => name === state)!
  let at: Point = home
  let held = false
  show(home)
  drag(svg, {
    down: point => (held = distance(point, home) < 24),
    move: point => {
      if (held) show((at = point))
    },
    up: () => {
      if (!held) return
      held = false
      const target = sockets.find(socket => distance(socket, at) < 23)
      if (target) home = target
      show(home)
      if (target) {
        clunk()
        emit(target.name)
      }
    }
  })
}

const keypad: Mount = (root, {digits}, emit, signal) => {
  let typed = ''
  root.classList.add('keypad')
  const clear = () => {
    typed = ''
    show()
  }
  const idle = idler(5000, signal, clear)
  const display = button(root, '', clear)
  display.className = 'display'
  display.style.setProperty('--digits', `${digits}`)
  display.setAttribute('aria-label', 'Clear')
  const show = () => (display.textContent = typed.padEnd(digits, '_'))
  const keys = document.createElement('div')
  keys.className = 'keys'
  root.append(keys)
  for (const digit of '1234567890') {
    button(keys, digit, () => {
      // A finished code stays up until the next key.
      if (typed.length === digits) typed = ''
      typed += digit
      show()
      tone(600 + 40 * Number(digit), 0.07, 'square')
      idle.restart()
      if (typed.length === digits) emit(typed)
    })
  }
  show()
}

const notes: Mount = (root, _, emit, signal) => {
  const pitches = [261.6, 293.7, 329.6, 349.2, 392]
  let played = ''
  // So a phrase can't start with the end of something played long ago.
  const idle = idler(4000, signal, () => (played = ''))
  root.classList.add('piano')
  NOTES.forEach((note, i) =>
    button(root, note, () => {
      tone(pitches[i], 0.4)
      played = (played + note).slice(-MELODY_LENGTH)
      idle.restart()
      if (played.length === MELODY_LENGTH) emit(played)
    })
  )
}

const scrub: Mount = (root, _, emit, signal) => {
  root.classList.add('scrub')
  const frame = document.createElement('div')
  root.append(frame)
  const svg = canvas(frame, 120, 72)
  // A porthole onto clear water, with bubbles.
  draw(svg, 'rect', {x: 1, y: 1, width: 118, height: 70, rx: 16, fill: 'url(#brass)', class: 'edge'})
  draw(svg, 'rect', {x: 7, y: 7, width: 106, height: 58, rx: 11, fill: 'url(#sea)', class: 'edge'})
  for (let i = 0; i < 24; i++) {
    draw(svg, 'circle', {
      cx: 12 + 96 * Math.random(), cy: 12 + 48 * Math.random(), r: 0.5 + 1.8 * Math.random() ** 2,
      fill: '#dff8ff', 'fill-opacity': 0.3, stroke: '#dff8ff', 'stroke-width': 0.4
    })
  }
  const slime = document.createElement('canvas')
  const SCALE = 3
  const WIPER = 9
  slime.width = 120 * SCALE
  slime.height = 72 * SCALE
  frame.append(slime)

  /** Spots that still need wiping. */
  let spots: Point[] = []
  const splat = () => {
    paintSlime(slime)
    slime.classList.remove('clean')
    spots = []
    for (let x = 10; x <= 110; x += 10) for (let y = 10; y <= 62; y += 10.4) spots.push({x, y})
  }
  const regrow = idler(1500, signal, splat)
  splat()
  const ENOUGH = 0.08
  const total = spots.length
  let last: Point | null = null
  drag(svg, {
    down: at => (last = at),
    move: at => {
      const from = last ?? at
      last = at
      if (!spots.length) return
      wipe(
        slime,
        {x: from.x * SCALE, y: from.y * SCALE},
        {x: at.x * SCALE, y: at.y * SCALE},
        WIPER * SCALE
      )
      const steps = Math.ceil(distance(from, at) / 4) || 1
      for (let i = 0; i <= steps; i++) {
        const hand = {x: from.x + ((at.x - from.x) * i) / steps, y: from.y + ((at.y - from.y) * i) / steps}
        spots = spots.filter(spot => distance(spot, hand) > WIPER + 2)
      }
      // Nobody should lose over one missed speck.
      if (spots.length <= total * ENOUGH) {
        spots = []
        slime.classList.add('clean')
        tone(1200, 0.2)
        emit('CLEAN')
        regrow.restart()
      }
    }
  })
}

const swat: Mount = (root, _, emit, signal) => {
  const svg = canvas(root, 120, 72)
  // An open hatch, with a circuit board for the bug to infest.
  draw(svg, 'rect', {x: 1, y: 1, width: 118, height: 70, rx: 4, fill: 'url(#steel)', class: 'edge'})
  draw(svg, 'rect', {x: 6, y: 6, width: 108, height: 60, rx: 2, fill: '#0d3b24', class: 'edge'})
  draw(svg, 'path', {
    d: 'M6 24H34L44 34V66M22 66V44H12M56 6V20L70 34H114M84 66V52L98 40H114M70 66V48', class: 'copper'
  })
  draw(svg, 'path', {d: 'M50 42h16v12h-16zM86 12h20v10h-20z', fill: '#111'})
  const label = draw(svg, 'text', {x: 10, y: 17, class: 'readout small'}, '')
  const bug = draw(svg, 'text', {class: 'bug middle'}, '🐛')
  let at: Point
  let hits = 0
  const scuttle = () => {
    at = {x: 18 + 84 * Math.random(), y: 26 + 30 * Math.random()}
    set(bug, {x: at.x, y: at.y + 9})
  }
  const show = () => (label.textContent = `${hits}/3`)
  scuttle()
  show()
  const timer = setInterval(scuttle, 1100)
  signal.addEventListener('abort', () => clearInterval(timer))
  drag(svg, {
    down: point => {
      if (distance(point, at) > 19) return
      hits++
      tone(500 + 150 * hits, 0.08, 'square')
      scuttle()
      if (hits === 3) {
        hits = 0
        emit('SWATTED')
      }
      show()
    }
  })
}

const trace: Mount = (root, {options}, emit) => {
  root.classList.add('scope')
  const svg = canvas(root, 100, 100)
  options.forEach((name, i) => {
    draw(svg, 'path', {
      d: `M${OUTLINES[name].map(({x, y}) => `${x} ${y}`).join('L')}`,
      class: `outline style-${i}`,
      'aria-label': name
    })
  })
  const ink = draw(svg, 'path', {class: 'ink'})
  const missed = draw(svg, 'path', {class: 'missed'})
  const matcher = createMatcher(options)
  let strokes = ''
  let last: Point | null = null
  let lifted = 0

  const restart = () => {
    matcher.reset()
    strokes = ''
    last = null
    ink.setAttribute('d', '')
    missed.setAttribute('d', '')
  }

  drag(svg, {
    down: at => {
      // Lifting a finger for a moment is fine; coming back later starts afresh.
      if (performance.now() - lifted > 2500) restart()
      strokes += `M${at.x} ${at.y}`
      last = at
    },
    move: at => {
      if (!last) return // The stroke has finished or failed; wait for a new one.
      const steps = Math.ceil(distance(last, at) / 3) || 1
      const from = last
      for (let step = 1; step <= steps; step++) {
        const result = matcher.visit({
          x: from.x + ((at.x - from.x) * step) / steps,
          y: from.y + ((at.y - from.y) * step) / steps
        })
        if (!result) continue
        if (result === 'STRAY') {
          tone(140, 0.15, 'sawtooth')
        } else {
          tone(1000, 0.2)
          emit(result)
        }
        return restart()
      }
      last = at
      strokes += `L${at.x} ${at.y}`
      ink.setAttribute('d', strokes)
      // Nearly there: point out any bits that were skipped.
      missed.setAttribute('d', matcher.remaining().map(({x, y}) => `M${x} ${y}h.01`).join(''))
    },
    up: () => {
      last = null
      lifted = performance.now()
    }
  })
}

const heading = (at: Point) => (Math.atan2(at.x - 50, 50 - at.y) * 180) / Math.PI
/** The short way round from one heading to another, in degrees. */
const turnBetween = (from: number, to: number) => ((to - from + 540) % 360) - 180

/** A handwheel for nudging someone else's gauge, a little per notch. */
export const mountValve = (root: HTMLElement, onNudge: (amount: number) => void) => {
  const NOTCH = 30
  const svg = canvas(root, 100, 100)
  draw(svg, 'circle', {cx: 52, cy: 54, r: 46, fill: '#000', opacity: 0.35})
  const wheel = draw(svg, 'g', {})
  draw(wheel, 'path', {d: 'M50 10V90M10 50H90M22 22L78 78M22 78L78 22', class: 'spokes'})
  draw(wheel, 'circle', {cx: 50, cy: 50, r: 40, class: 'rim shade'})
  draw(wheel, 'circle', {cx: 50, cy: 50, r: 40, class: 'rim'})
  for (let i = 0; i < 8; i++) {
    draw(wheel, 'circle', {
      cx: 50 + 40 * Math.sin((i * Math.PI) / 4), cy: 50 - 40 * Math.cos((i * Math.PI) / 4), r: 7.5,
      fill: 'url(#redball)', class: 'edge'
    })
  }
  draw(svg, 'circle', {cx: 50, cy: 50, r: 13, fill: 'url(#brass)', class: 'edge'})
  let angle = 0
  let last = 0
  let turned = 0
  drag(svg, {
    down: at => (last = heading(at)),
    move: at => {
      const step = turnBetween(last, heading(at))
      last = heading(at)
      angle += step
      turned += step
      wheel.setAttribute('transform', `rotate(${angle} 50 50)`)
      const notches = Math.trunc(turned / NOTCH)
      if (!notches) return
      turned -= notches * NOTCH
      tick()
      onNudge(notches * 0.028)
    }
  })
}

/** A dive key. It springs back when released, and fires once per turn. */
export const mountKey = (root: HTMLElement, onTurn: () => void) => {
  const svg = canvas(root, 100, 100)
  draw(svg, 'circle', {cx: 50, cy: 50, r: 47, fill: 'url(#hazard)', class: 'edge'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 36, fill: 'url(#chrome)', class: 'edge'})
  draw(svg, 'path', {d: 'M74 21A38 38 0 0 1 88 50M81 45L88 52L95 44', class: 'key-arrow'})
  const key = draw(svg, 'g', {})
  draw(key, 'rect', {x: 43, y: 14, width: 14, height: 72, rx: 7, fill: 'url(#brass)', class: 'edge'})
  draw(key, 'rect', {x: 47, y: 20, width: 6, height: 14, rx: 3, fill: '#2b1c05'})
  let last = 0
  let angle = 0
  let fired = false
  const show = () => key.setAttribute('transform', `rotate(${angle} 50 50)`)
  drag(svg, {
    down: at => {
      last = heading(at)
      fired = false
    },
    move: at => {
      angle = clamp(angle + turnBetween(last, heading(at)), 0, 90)
      last = heading(at)
      show()
      if (angle > 75 && !fired) {
        fired = true
        clunk()
        onTurn()
      }
    },
    up: () => {
      angle = 0
      show()
    }
  })
}

export const WIDGETS: Record<Kind, Mount> = {
  actions, toggle, guarded, lever, slider, pump, trackball, gearstick, trace, keypad, safe, notes, dial,
  crank, patch, scrub, swat, charge
}
