// How each kind of control looks and responds to fingers. A widget reports
// what was done to it with `emit`; the host decides whether anyone wanted that.
import {
  CHARGES, daysIn, DIAL_REACH, MELODY_LENGTH, MONTHS, NOTES, SAFE_NUMBERS, TIMES, YEAR, type Kind
} from './kinds.ts'
import type {Control} from './protocol.ts'
import {createMatcher, distance, OUTLINES, type Point} from './shapes.ts'
import {creep, paintSlime, wipe} from './slime.ts'
import {clunk, tick, tone} from './sound.ts'

type Mount = (
  root: HTMLElement,
  /** `preview` is for the one in a drill, which can explain itself more. */
  control: Pick<Control, 'options' | 'state' | 'digits'> & {preview?: boolean},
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
    // A demonstration's finger isn't real enough to capture.
    if (event.isTrusted) svg.setPointerCapture(finger)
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
  root.classList.toggle('pair', options.length === 2)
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

const guarded: Mount = (root, {state}, emit) => {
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
  draw(cover, 'rect', {x: 13, y: 8, width: 54, height: 92, rx: 5, fill: 'url(#guard)', class: 'edge'})
  draw(cover, 'rect', {x: 18, y: 74, width: 44, height: 20, rx: 2, fill: 'url(#hazard)'})
  draw(cover, 'path', {d: 'M40 62V30M29 41L40 29L51 41', class: 'arrow'})
  const flipped = draw(svg, 'rect', {
    x: 13, y: 0, width: 54, height: 11, rx: 3, fill: 'url(#guard)', class: 'edge'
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

/** A stick seen from above and in front: it comes out of the track and leans over it. */
const drawStick = (svg: SVGSVGElement, middle: number) => {
  const collar = draw(svg, 'ellipse', {rx: 8, ry: 5.5, fill: '#2b2d2c', class: 'edge'})
  const shadow = draw(svg, 'path', {class: 'rod shade'})
  const rod = draw(svg, 'path', {class: 'rod'})
  const shine = draw(svg, 'path', {class: 'rod shine'})
  const knob = draw(svg, 'g', {})
  draw(knob, 'circle', {r: 13, fill: 'url(#bakelite)', class: 'edge'})
  return {
    knob,
    /** Puts the foot of the stick somewhere on the track. */
    show({x, y}: Point) {
      const top = {x: x + (x - middle) * 0.16, y: y - 25}
      set(collar, {cx: x, cy: y})
      set(rod, {d: `M${x} ${y}L${top.x} ${top.y}`})
      set(shine, {d: `M${x - 1.5} ${y}L${top.x - 1.5} ${top.y}`})
      set(shadow, {d: `M${x} ${y}L${x + 15} ${y - 7}`})
      set(knob, {transform: `translate(${top.x} ${top.y})`})
    }
  }
}

/** Calls `step` with points no more than a few units apart, so a flick can't jump the track. */
const dragStick = (
  svg: SVGSVGElement, at: () => Point, step: (goal: Point) => void, show: () => void, up: () => void
) => {
  let last: Point = {x: 0, y: 0}
  let grip: Point = {x: 0, y: 0}
  drag(svg, {
    // Wherever you take hold, the stick moves with you rather than jumping.
    down: finger => {
      last = at()
      grip = {x: finger.x - last.x, y: finger.y - last.y}
    },
    move: finger => {
      const goal = {x: finger.x - grip.x, y: finger.y - grip.y}
      const steps = Math.ceil(distance(last, goal) / 3) || 1
      for (let i = 1; i <= steps; i++) {
        step({x: last.x + ((goal.x - last.x) * i) / steps, y: last.y + ((goal.y - last.y) * i) / steps})
      }
      last = goal
      show()
    },
    up
  })
}

const gearstick: Mount = (root, {state, options}, emit) => {
  const [TOP, NEUTRAL, BOTTOM] = [45, 73, 101]
  const columns = [24, 60, 96]
  const svg = canvas(root, 120, 134)
  const gears = options
    .filter(name => name !== 'NEUTRAL')
    .map((name, i) => ({name, x: columns[i >> 1], y: i % 2 ? BOTTOM : TOP}))
  draw(svg, 'rect', {x: 2, y: 2, width: 116, height: 130, rx: 8, fill: 'url(#steel)', class: 'edge'})
  const track = `M24 ${NEUTRAL}H96${columns.map(x => `M${x} ${TOP}V${BOTTOM}`).join('')}`
  draw(svg, 'path', {d: track, class: 'gate rim'})
  draw(svg, 'path', {d: track, class: 'gate'})
  for (const {name, x, y} of gears) {
    draw(svg, 'text', {x, y: y === TOP ? 30 : 126, class: 'engraved middle'}, name === 'REVERSE' ? 'R' : name[0])
  }
  for (const x of [42, 78]) draw(svg, 'text', {x, y: 61, class: 'engraved middle small'}, 'N')
  const stick = drawStick(svg, 60)
  draw(stick.knob, 'path', {d: 'M-5 -5V5M0 -5V5M5 -5V5M-5 0H5', stroke: '#fff', 'stroke-width': 1.4})

  let {x, y} = gears.find(({name}) => name === state) ?? {x: 60, y: NEUTRAL}
  const show = () => stick.show({x, y})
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
  dragStick(svg, () => ({x, y}), step, show, () => {
    const gear = gears.find(gear => distance(gear, {x, y}) < 15)
    ;({x, y} = gear ?? {x: 60, y: NEUTRAL})
    show()
    clunk()
    emit(gear?.name ?? 'NEUTRAL')
  })
}

const automatic: Mount = (root, {state, preview}, emit) => {
  const svg = canvas(root, 130, 134)
  // One path with a corner in it: down from reverse is a dead end.
  const [LEFT, RIGHT, TOP] = [54, 98, 42]
  const path: Point[] = [{x: RIGHT, y: 82}, {x: RIGHT, y: TOP}, {x: LEFT, y: TOP}, {x: LEFT, y: 112}]
  const lengths = [40, 44, 70]
  const total = 154
  const stops = [
    {name: 'REVERSE', at: 0}, {name: 'PARK', at: 84}, {name: 'DRIVE', at: 119}, {name: 'TURBO', at: total}
  ]
  const place = (along: number): Point => {
    let i = 0
    while (i < 2 && along > lengths[i]) along -= lengths[i++]
    const [a, b] = [path[i], path[i + 1]]
    const share = along / lengths[i]
    return {x: a.x + (b.x - a.x) * share, y: a.y + (b.y - a.y) * share}
  }
  draw(svg, 'rect', {x: 2, y: 2, width: 126, height: 130, rx: 8, fill: 'url(#steel)', class: 'edge'})
  const track = `M${path.map(({x, y}) => `${x} ${y}`).join('L')}`
  draw(svg, 'path', {d: track, class: 'gate rim'})
  draw(svg, 'path', {d: track, class: 'gate'})
  for (const {name, at} of stops) {
    const {x, y} = place(at)
    const reverse = name === 'REVERSE'
    draw(
      svg, 'text',
      {x: reverse ? x : x - 13, y: reverse ? y + 25 : y + 5, class: `engraved ${reverse ? 'middle' : 'end'}${preview ? '' : ' letter'}`},
      preview ? name : name[0]
    )
  }
  const stick = drawStick(svg, 65)
  draw(stick.knob, 'circle', {cy: -1, r: 4, fill: '#d42d1b', class: 'edge'})

  let along = stops.find(({name}) => name === state)!.at
  const show = () => stick.show(place(along))
  /** Slides along the path for as long as that brings it closer to the finger. */
  const step = (goal: Point) => {
    for (const way of [-1, 1]) {
      while (true) {
        const next = clamp(along + way, 0, total)
        if (next === along || distance(place(next), goal) >= distance(place(along), goal)) break
        along = next
      }
    }
  }
  show()
  dragStick(svg, () => place(along), step, show, () => {
    const stop = stops.reduce((a, b) => (Math.abs(b.at - along) < Math.abs(a.at - along) ? b : a))
    along = stop.at
    show()
    clunk()
    emit(stop.name)
  })
}

/** An arrow round a dial, clockwise from the top or the other way. Hidden unless it has the class `now`. */
const turnArrow = (svg: SVGSVGElement, cx: number, cy: number, radius: number, way: 1 | -1, end = 66) => {
  const at = (degrees: number, reach: number) => {
    const angle = (way * degrees * Math.PI) / 180
    return `${cx + reach * Math.sin(angle)} ${cy - reach * Math.cos(angle)}`
  }
  const group = draw(svg, 'g', {class: 'turn'})
  const back = (11 * 57) / radius
  const d = `M${at(17, radius)}A${radius} ${radius} 0 0 ${way === 1 ? 1 : 0} ${at(end, radius)}`
    + `M${at(end - back, radius - 8)}L${at(end + 2, radius)}L${at(end - back - 2, radius + 8)}`
  draw(group, 'path', {d, class: 'casing'})
  draw(group, 'path', {d, class: 'face'})
  return group
}

const safe: Mount = (root, {digits, preview}, emit, signal) => {
  const STEP = 360 / SAFE_NUMBERS
  const [CX, CY] = [70, 66]
  root.classList.add('safe')
  const display = button(root, '', () => reset())
  display.className = 'display'
  display.style.setProperty('--digits', `${digits}`)
  display.setAttribute('aria-label', 'Start again')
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
  let last = 0
  let notch = 0
  let settled = 0

  const travel = () => (angle - base) * direction
  const number = () => ((Math.round(angle / STEP) % SAFE_NUMBERS) + SAFE_NUMBERS) % SAFE_NUMBERS
  const show = () => {
    plate.style.transform = `rotate(${angle}deg)`
    const moved = !done && Math.round(travel() / STEP) > 0
    display.textContent = (code + (moved ? number() : '')).padEnd(digits, '_')
    for (const way of [1, -1] as const) {
      arrows[way].classList.toggle('now', !!preview && !done && way === direction)
    }
  }
  const reset = () => {
    dwell.stop()
    abandon.stop()
    code = ''
    // Rolls home the short way.
    angle = ((angle + 180) % 360 + 360) % 360 - 180
    plate.style.transition = 'none'
    plate.style.transform = `rotate(${angle}deg)`
    void plate.getBoundingClientRect()
    plate.style.transition = 'transform 0.4s'
    angle = base = notch = 0
    direction = 1
    done = false
    show()
  }
  /** Stopping on a number is what enters it, and then the arrow flips. */
  const dwell = idler(650, signal, () => {
    if (done || Math.round(travel() / STEP) < 1) return
    angle = Math.round(angle / STEP) * STEP
    code += number()
    base = angle
    direction = direction === 1 ? -1 : 1
    clunk()
    tone(700, 0.08, 'square')
    if (code.length === digits) {
      done = true
      emit(code)
      // Leave it up for a moment, then relock.
      abandon.restart(1100)
    }
    show()
  })
  const abandon = idler(8000, signal, reset)
  const heading = (at: Point) => (Math.atan2(at.x - CX, CY - at.y) * 180) / Math.PI

  show()
  drag(svg, {
    down: at => {
      if (done) reset()
      plate.style.transition = 'none'
      last = heading(at)
      settled = angle
      abandon.stop()
      dwell.restart()
    },
    move: at => {
      const turned = turnBetween(last, heading(at))
      last = heading(at)
      if (done || !turned) return
      // It can be nudged back after going too far, but not turned the wrong way.
      const wanted = travel() + turned * direction
      if (wanted < -10) arrows[direction].animate(
        [{opacity: 1}, {opacity: 0.2}, {opacity: 1}], {duration: 350}
      )
      angle = base + clamp(wanted, -10, STEP * (SAFE_NUMBERS - 1) + 10) * direction
      if (Math.abs(angle - settled) > 5) {
        settled = angle
        dwell.restart()
      }
      if (Math.round(angle / STEP) !== notch) {
        notch = Math.round(angle / STEP)
        tick()
      }
      show()
    },
    up: () => {
      if (done) return
      plate.style.transition = 'transform 0.1s'
      angle = Math.round(angle / STEP) * STEP
      show()
      dwell.restart()
      abandon.restart()
    }
  })
}

const phone: Mount = (root, {digits, preview}, emit, signal) => {
  /** Where the finger stop is, clockwise from the top, and the gap between holes. */
  const [STOP, GAP] = [120, 30]
  const [CX, CY] = [73, 71]
  root.classList.add('safe')
  let dialled = ''
  const clear = () => {
    dialled = ''
    show()
  }
  const display = button(root, '', clear)
  display.className = 'display'
  display.style.setProperty('--digits', `${digits}`)
  display.setAttribute('aria-label', 'Start again')
  const show = () => (display.textContent = dialled.padEnd(digits, '_'))

  const svg = canvas(root, 146, 130)
  draw(svg, 'circle', {cx: CX + 1, cy: CY + 2, r: 57, fill: '#000', opacity: 0.4})
  draw(svg, 'circle', {cx: CX, cy: CY, r: 57, fill: 'url(#bakelite)', class: 'edge'})
  draw(svg, 'circle', {cx: CX, cy: CY, r: 53, fill: '#efe7cf'})
  const spot = (heading: number, radius: number): Point => ({
    x: CX + radius * Math.sin((heading * Math.PI) / 180), y: CY - radius * Math.cos((heading * Math.PI) / 180)
  })
  // One is nearest the stop and nought the furthest, anticlockwise, as they were.
  const holes = [...'1234567890'].map((digit, i) => ({digit, heading: STOP - 60 - GAP * i, turn: 60 + GAP * i}))
  for (const {digit, heading} of holes) {
    const {x, y} = spot(heading, 41)
    draw(svg, 'text', {x, y: y + 5.5, class: 'engraved middle phone-number'}, digit)
  }
  const wheel = draw(svg, 'g', {})
  const ring = (x: number, y: number, r: number) =>
    `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`
  draw(wheel, 'path', {
    d: ring(CX, CY, 53) + holes.map(({heading}) => {
      const {x, y} = spot(heading, 41)
      return ring(x, y, 9.6)
    }).join(''),
    fill: 'url(#chrome)', 'fill-rule': 'evenodd', class: 'edge'
  })
  draw(svg, 'circle', {cx: CX, cy: CY, r: 22, fill: '#efe7cf', class: 'edge'})
  draw(svg, 'text', {x: CX, y: CY - 2, class: 'engraved middle exchange'}, 'SEABED')
  draw(svg, 'text', {x: CX, y: CY + 10, class: 'engraved middle exchange'}, 'EXCHANGE')
  const [inner, outer] = [spot(STOP, 33), spot(STOP + 3, 56)]
  draw(svg, 'path', {d: `M${outer.x} ${outer.y}L${inner.x} ${inner.y}`, class: 'finger-stop shade'})
  draw(svg, 'path', {d: `M${outer.x} ${outer.y}L${inner.x} ${inner.y}`, class: 'finger-stop'})

  // Pull it round clockwise, then let it spring back. Only the drill says so.
  const pull = turnArrow(svg, CX, CY, 63, 1, 48)
  const spring = turnArrow(svg, CX, CY, 63, -1, 48)
  const point = (returning: boolean) => {
    pull.classList.toggle('now', !!preview && !returning)
    spring.classList.toggle('now', !!preview && returning)
  }
  point(false)

  let turned = 0
  let held: (typeof holes)[number] | null = null
  let last = 0
  let frame = 0
  signal.addEventListener('abort', () => cancelAnimationFrame(frame))
  const turn = (to: number) => {
    turned = to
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
  const idle = idler(8000, signal, clear)
  const angleOf = (at: Point) => (Math.atan2(at.x - CX, CY - at.y) * 180) / Math.PI

  show()
  drag(svg, {
    down: at => {
      const heading = angleOf(at)
      const off = (hole: (typeof holes)[number]) => Math.abs(turnBetween(hole.heading, heading))
      const nearest = holes.reduce((a, b) => (off(b) < off(a) ? b : a))
      const out = distance(at, {x: CX, y: CY})
      held = out > 22 && out < 62 && off(nearest) < 18 ? nearest : null
      if (!held) return
      cancelAnimationFrame(frame)
      turn(0)
      point(false)
      last = heading
      idle.stop()
    },
    move: at => {
      if (!held) return
      const heading = angleOf(at)
      turn(clamp(turned + turnBetween(last, heading), 0, held.turn))
      last = heading
      if (turned < held.turn - 7) return
      // It has reached the stop. A finished number stays up until the next.
      turn(held.turn)
      if (dialled.length === digits) dialled = ''
      dialled += held.digit
      held = null
      point(true) // Time to let go.
      clunk()
      show()
      if (dialled.length === digits) emit(dialled)
    },
    up: () => {
      held = null
      idle.restart()
      goBack()
    }
  })
}

const dial: Mount = (root, {state, options}, emit) => {
  // Like a knob on an amplifier, it stops at each end, with a gap at the bottom.
  const svg = canvas(root, 100, 90)
  const step = (2 * DIAL_REACH) / (options.length - 1)
  const within = (angle: number) => Math.max(-DIAL_REACH, Math.min(DIAL_REACH, angle))
  let angle = step * options.indexOf(state) - DIAL_REACH
  /** Where the finger has turned it to, which can be past the end. */
  let pulled = angle
  let last = 0
  options.forEach((option, i) => {
    const turn = step * i - DIAL_REACH
    const radians = (turn * Math.PI) / 180
    draw(svg, 'text', {
      x: 50 + 43 * Math.sin(radians), y: 50 - 43 * Math.cos(radians) + 4.5, class: 'engraved middle'
    }, option)
    draw(svg, 'path', {d: 'M50 16.5V13', class: 'line', transform: `rotate(${turn} 50 50)`})
  })
  draw(svg, 'circle', {cx: 52, cy: 54, r: 31, fill: '#000', opacity: 0.35})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 31, fill: 'url(#chrome)', class: 'edge'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 28, fill: 'url(#bakelite)'})
  const knob = draw(svg, 'g', {class: 'knob'})
  draw(knob, 'path', {d: 'M41 74L43 22Q50 17 57 22L59 74Q50 80 41 74Z', fill: 'url(#fader)', class: 'edge'})
  draw(knob, 'path', {d: 'M50 42V22', stroke: '#fff', 'stroke-width': 3.5, 'stroke-linecap': 'round'})
  const show = () => knob.setAttribute('transform', `rotate(${angle} 50 50)`)
  show()
  drag(svg, {
    // Touching a number turns straight to it; grabbing the knob doesn't jump.
    down: at => {
      last = heading(at)
      pulled = distance(at, {x: 50, y: 50}) > 31 ? turnBetween(0, last) : angle
      angle = within(pulled)
      show()
    },
    move: at => {
      pulled += turnBetween(last, heading(at))
      last = heading(at)
      angle = within(pulled)
      show()
    },
    up: () => {
      const stop = Math.round((angle + DIAL_REACH) / step)
      angle = step * stop - DIAL_REACH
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

const compass: Mount = (root, {state, options}, emit) => {
  const [CX, CY] = [50, 56]
  /** Turns of the knob to go right round the compass. */
  const GEARING = 6
  const step = 360 / options.length
  const svg = canvas(root, 100, 101)
  const spot = (angle: number, radius: number) =>
    `${CX + radius * Math.sin((angle * Math.PI) / 180)} ${CY - radius * Math.cos((angle * Math.PI) / 180)}`

  draw(svg, 'circle', {cx: CX, cy: CY, r: 42, fill: '#efe7cf'})
  const card = draw(svg, 'g', {class: 'card'})
  for (let i = 0; i < 32; i++) {
    draw(card, 'path', {d: `M${CX} ${CY - 41}v${i % 4 ? 2.5 : 5}`, class: 'hour-mark', transform: `rotate(${11.25 * i} ${CX} ${CY})`})
  }
  options.forEach((option, i) => {
    const name = option.split('-').map(([initial]) => initial).join('')
    draw(card, 'text', {
      x: CX, y: CY - 27.5, transform: `rotate(${step * i} ${CX} ${CY})`,
      class: `engraved middle ${option === 'NORTH' ? 'north ' : ''}point`
    }, name)
  })
  // The casing has a window in it, so only a little of the card shows at a time.
  const EDGE = 58
  draw(svg, 'path', {
    d: `M${CX - 44} ${CY}a44 44 0 1 0 88 0a44 44 0 1 0 -88 0`
      + `M${spot(-EDGE, 40)}A40 40 0 0 1 ${spot(EDGE, 40)}L${spot(EDGE, 26)}A26 26 0 0 0 ${spot(-EDGE, 26)}Z`,
    fill: 'url(#brass)', 'fill-rule': 'evenodd', class: 'edge'
  })
  draw(svg, 'path', {d: `M${CX} ${CY - 38}l-5.5 -11h11Z`, fill: '#c4170a', class: 'edge'})

  draw(svg, 'circle', {cx: CX + 1.5, cy: CY + 2.5, r: 24, fill: '#000', opacity: 0.4})
  const knob = draw(svg, 'g', {})
  draw(knob, 'circle', {cx: CX, cy: CY, r: 24, fill: 'url(#bakelite)', class: 'edge'})
  for (let i = 0; i < 20; i++) {
    draw(knob, 'path', {d: `M${CX} ${CY - 23}v4`, class: 'knurl', transform: `rotate(${18 * i} ${CX} ${CY})`})
  }
  draw(knob, 'circle', {cx: CX, cy: CY - 11, r: 6.5, fill: 'url(#chrome)', class: 'edge'})

  let turned = -step * options.indexOf(state) * GEARING
  const show = () => {
    set(knob, {transform: `rotate(${turned % 360} ${CX} ${CY})`})
    set(card, {transform: `rotate(${(turned / GEARING) % 360} ${CX} ${CY})`})
  }
  show()
  const angleOf = (at: Point) => (Math.atan2(at.x - CX, CY - at.y) * 180) / Math.PI
  let last = 0
  drag(svg, {
    down: at => (last = angleOf(at)),
    move: at => {
      const before = turned
      turned += turnBetween(last, angleOf(at))
      last = angleOf(at)
      if (Math.floor(before / 45) !== Math.floor(turned / 45)) tick()
      show()
    },
    up: () => {
      const place = Math.round(-turned / GEARING / step)
      // Settles if it's close, or else waits for another go at the knob.
      if (Math.abs(-turned / GEARING - place * step) > 13) return
      turned = -place * step * GEARING
      show()
      clunk()
      emit(options[((place % options.length) + options.length) % options.length])
    }
  })
}

const clock: Mount = (root, {state}, emit) => {
  const svg = canvas(root, 100, 100)
  draw(svg, 'circle', {cx: 51, cy: 52, r: 48, fill: '#000', opacity: 0.4})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 48.5, fill: 'url(#brass)', class: 'edge'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 43.5, fill: '#efe7cf', class: 'edge'})
  for (let i = 0; i < 60; i++) {
    const onHour = i % 5 === 0
    draw(svg, 'path', {
      d: `M50 7.5V${onHour ? 11.5 : 9.5}`, class: onHour ? 'hour-mark' : 'minute-mark',
      transform: `rotate(${6 * i} 50 50)`
    })
  }
  for (let hour = 1; hour <= 12; hour++) {
    const angle = (hour * Math.PI) / 6
    draw(svg, 'text', {
      x: 50 + 32.5 * Math.sin(angle), y: 50 - 32.5 * Math.cos(angle) + 3.6, class: 'engraved middle clock-number'
    }, `${hour}`)
  }

  // A red bead on the end of each hand says that it's for dragging.
  const LENGTHS = {hour: 21, minute: 39}
  const hand = (name: 'hour' | 'minute', width: number, bead: number) => {
    const group = draw(svg, 'g', {class: `${name}-hand`})
    const end = 50 - LENGTHS[name]
    draw(group, 'path', {
      d: `M${50 - width} 57L${50 - width / 2} ${end}H${50 + width / 2}L${50 + width} 57Z`, fill: '#1b1b1d'
    })
    draw(group, 'circle', {cx: 50, cy: end, r: bead, fill: 'url(#redball)', class: 'edge'})
    return group
  }
  const hands = {hour: hand('hour', 3, 5.5), minute: hand('minute', 2, 4.5)}
  draw(svg, 'circle', {cx: 50, cy: 50, r: 4.5, fill: 'url(#brass)', class: 'edge'})

  const at = TIMES.indexOf(state)
  let hour = Math.floor(at / 12)
  let minute = (at % 12) * 5
  /** The hour hand creeps along between hours, as it should. */
  const angles = () => ({hour: 30 * hour + minute / 2, minute: 6 * minute})
  const show = () => {
    const {hour, minute} = angles()
    set(hands.hour, {transform: `rotate(${hour} 50 50)`})
    set(hands.minute, {transform: `rotate(${minute} 50 50)`})
  }
  show()

  let held: 'hour' | 'minute' = 'minute'
  let grip = 0
  drag(svg, {
    down: point => {
      const out = distance(point, {x: 50, y: 50})
      const off = (name: 'hour' | 'minute') => {
        const angle = (angles()[name] * Math.PI) / 180
        const along = Math.min(out, LENGTHS[name])
        return distance(point, {x: 50 + along * Math.sin(angle), y: 50 - along * Math.cos(angle)})
      }
      const [toHour, toMinute] = [off('hour'), off('minute')]
      // Where they overlap, the inner part is the hour hand's.
      const overlap = Math.abs(toHour - toMinute) < 3
      held = (overlap ? out < 29 : toHour < toMinute) ? 'hour' : 'minute'
      grip = turnBetween(angles()[held], heading(point))
    },
    // Each hand moves only what it stands for: taking the minutes past twelve
    // o'clock doesn't undo an hour that has already been set.
    move: point => {
      const angle = heading(point) - grip
      const before = `${hour}:${minute}`
      if (held === 'hour') hour = (Math.round((angle - minute / 2) / 30) + 24) % 12
      else minute = ((Math.round(angle / 30) + 24) % 12) * 5
      if (`${hour}:${minute}` === before) return
      tick()
      show()
    },
    up: () => emit(TIMES[hour * 12 + minute / 5])
  })
}

/** Rows and columns of a telephone keypad, and the pair of tones each key makes. */
const KEYPAD = ['123', '456', '789', '*0#']
const ROW_TONES = [697, 770, 852, 941]
const COLUMN_TONES = [1209, 1336, 1477]
/** It was built for six digits, whether or not you've been given that many. */
const DISPLAY_SLOTS = 6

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
  display.setAttribute('aria-label', 'Clear')
  const slots = Array.from({length: Math.max(DISPLAY_SLOTS, digits)}, () => document.createElement('span'))
  display.style.setProperty('--slots', `${slots.length}`)
  display.append(...slots)
  // Red for locked and green for open, as on any door.
  const lamps = document.createElement('div')
  lamps.className = 'door-lamps'
  lamps.append(document.createElement('i'), document.createElement('i'))
  root.append(lamps)
  const show = () => slots.forEach((slot, i) => (slot.textContent = typed[i] ?? (i < digits ? '_' : '')))
  const keys = document.createElement('div')
  keys.className = 'keys'
  root.append(keys)
  KEYPAD.forEach((row, y) => [...row].forEach((key, x) => {
    button(keys, key, () => {
      for (const pitch of [ROW_TONES[y], COLUMN_TONES[x]]) tone(pitch, 0.14, 'sine')
      // Nobody has ever known what these are for.
      if (key === '*' || key === '#') return
      // A finished code stays up until the next key.
      if (typed.length === digits) typed = ''
      typed += key
      show()
      idle.restart()
      if (typed.length === digits) emit(typed)
    })
  }))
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

  /** The whole splat, to grow back from. */
  const splat = document.createElement('canvas')
  splat.width = slime.width
  splat.height = slime.height
  paintSlime(splat)
  const paper = slime.getContext('2d')!
  paper.drawImage(splat, 0, 0)

  /** How far the slime has grown back at each spot, from 0 to 1, and how soon it starts. */
  type Spot = Point & {grown: number; wait: number}
  const spots: Spot[] = []
  for (let x = 10; x <= 110; x += 10) for (let y = 10; y <= 62; y += 10.4) spots.push({x, y, grown: 1, wait: 0})
  const isDirty = ({grown}: Spot) => grown > 0.5
  // Nobody should lose over one missed speck.
  const ENOUGH = spots.length * 0.08
  /** Spots wiped since it was last clean, so that polishing clean glass doesn't count. */
  let wiped = 0

  /** Creeps back in patches, a little at a time, whenever it's left alone. */
  const GROW_MS = 80
  let growth = 0
  const grow = () => {
    if (slime.classList.contains('clean')) {
      paper.clearRect(0, 0, slime.width, slime.height)
      slime.classList.remove('clean')
    }
    for (const spot of spots) {
      if (spot.grown === 1) continue
      spot.wait -= GROW_MS
      if (spot.wait > 0) continue
      spot.grown = Math.min(1, spot.grown + GROW_MS / 3500)
      creep(slime, splat, {x: spot.x * SCALE, y: spot.y * SCALE}, 13 * SCALE * spot.grown)
    }
    if (spots.every(({grown}) => grown === 1)) {
      paper.clearRect(0, 0, slime.width, slime.height)
      paper.drawImage(splat, 0, 0)
      clearInterval(growth)
    }
  }
  signal.addEventListener('abort', () => clearInterval(growth))
  const regrow = idler(1500, signal, () => {
    clearInterval(growth)
    growth = window.setInterval(grow, GROW_MS)
  })

  let last: Point | null = null
  drag(svg, {
    down: at => {
      last = at
      clearInterval(growth)
      regrow.stop()
    },
    move: at => {
      const from = last ?? at
      last = at
      if (slime.classList.contains('clean')) return
      wipe(
        slime,
        {x: from.x * SCALE, y: from.y * SCALE},
        {x: at.x * SCALE, y: at.y * SCALE},
        WIPER * SCALE
      )
      const steps = Math.ceil(distance(from, at) / 4) || 1
      for (let i = 0; i <= steps; i++) {
        const hand = {x: from.x + ((at.x - from.x) * i) / steps, y: from.y + ((at.y - from.y) * i) / steps}
        for (const spot of spots) {
          if (!spot.grown || distance(spot, hand) > WIPER + 2) continue
          if (isDirty(spot)) wiped++
          spot.grown = 0
          spot.wait = 5000 * Math.random()
        }
      }
      if (wiped > ENOUGH && spots.filter(isDirty).length <= ENOUGH) {
        wiped = 0
        for (const spot of spots) if (spot.grown) Object.assign(spot, {grown: 0, wait: 5000 * Math.random()})
        slime.classList.add('clean')
        tone(1200, 0.2)
        emit('CLEAN')
      }
    },
    up: () => regrow.restart()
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

/** An aircraft's yoke. The further it's turned, the faster the heading changes; let go and it centres. */
export const mountHelm = (root: HTMLElement, onNudge: (amount: number) => void) => {
  const [LOCK, PERIOD, CX, CY] = [70, 100, 60, 48]
  const svg = canvas(root, 120, 96)
  // The horns can poke out of the top and bottom while it's turned.
  set(svg, {viewBox: '8 14 104 68', class: 'helm-drawing'})
  draw(svg, 'circle', {cx: CX, cy: CY + 2, r: 20, fill: '#000', opacity: 0.35})
  draw(svg, 'circle', {cx: CX, cy: CY, r: 18, fill: 'url(#chrome)', class: 'edge'})
  const yoke = draw(svg, 'g', {class: 'yoke'})
  const horns = 'M22 24C15 38 17 56 28 62C38 66 44 56 60 56C76 56 82 66 92 62C103 56 105 38 98 24'
  draw(yoke, 'path', {d: horns, class: 'horns rim'})
  draw(yoke, 'path', {d: horns, class: 'horns'})
  draw(yoke, 'path', {d: horns, class: 'horns shine', transform: 'translate(-1.5 -2)'})
  draw(yoke, 'rect', {x: CX - 14, y: CY - 7, width: 28, height: 22, rx: 6, fill: 'url(#bakelite)', class: 'edge'})
  draw(yoke, 'path', {d: `M${CX} ${CY - 3}V${CY + 5}M${CX - 5} ${CY + 1}L${CX} ${CY - 4}L${CX + 5} ${CY + 1}`, class: 'chevron'})

  let angle = 0
  let last: Point = {x: 0, y: 0}
  let timer = 0
  const show = () => ((yoke as SVGElement).style.transform = `rotate(${angle}deg)`)
  const steer = () => {
    // It may have been taken away while someone was holding it.
    if (!svg.isConnected) return clearInterval(timer)
    if (Math.abs(angle) > 5) onNudge((0.034 * angle) / LOCK)
  }
  const bearing = (at: Point) => (Math.atan2(at.x - CX, CY - at.y) * 180) / Math.PI
  let turned = 0
  drag(svg, {
    down: at => {
      last = at
      turned = 0
      yoke.classList.add('held')
      clearInterval(timer)
      timer = window.setInterval(steer, PERIOD)
    },
    move: at => {
      // Near the hub, sideways is all that makes sense.
      const near = Math.min(distance(at, {x: CX, y: CY}), distance(last, {x: CX, y: CY})) < 16
      turned += near ? 1.6 * (at.x - last.x) : turnBetween(bearing(last), bearing(at))
      last = at
      const before = angle
      angle = clamp(turned, -LOCK, LOCK)
      if (Math.trunc(before / 15) !== Math.trunc(angle / 15)) tick()
      show()
    },
    up: () => {
      clearInterval(timer)
      yoke.classList.remove('held')
      angle = 0
      show()
    }
  })
}

/** A lever that stays where it's put. It reports each movement, in steps the host will accept. */
export const mountThrottle = (root: HTMLElement, start: number, onNudge: (amount: number) => void) => {
  const [TOP, TRAVEL, STEP] = [17, 64, 0.02]
  const svg = canvas(root, 120, 100)
  draw(svg, 'rect', {x: 8, y: 2, width: 72, height: 96, rx: 6, fill: 'url(#steel)', class: 'edge'})
  for (let i = 0; i <= 8; i++) {
    const [y, long] = [TOP + (TRAVEL * i) / 8, i % 4 === 0]
    draw(svg, 'path', {d: `M${long ? 14 : 18} ${y}H24M64 ${y}H${long ? 74 : 70}`, class: 'line'})
  }
  draw(svg, 'rect', {x: 39, y: 7, width: 10, height: 84, rx: 5, class: 'well'})
  // No words needed.
  draw(svg, 'text', {x: 101, y: 29, class: 'emoji middle'}, '🐇')
  draw(svg, 'text', {x: 101, y: 92, class: 'emoji middle'}, '🐢')
  const lever = draw(svg, 'g', {class: 'throttle-lever'})
  draw(lever, 'rect', {x: 21, y: -5, width: 52, height: 18, rx: 8, fill: '#000', opacity: 0.35})
  draw(lever, 'rect', {x: 40, y: -5, width: 8, height: 10, fill: 'url(#chrome)', class: 'edge'})
  draw(lever, 'rect', {x: 18, y: -9, width: 52, height: 18, rx: 8, fill: 'url(#redball)', class: 'edge'})
  draw(lever, 'path', {d: 'M28 -3H60M28 1H60M28 5H60', stroke: '#000', 'stroke-width': 1.2, opacity: 0.45})

  let at = start
  /** Where the host thinks it is. */
  let told = start
  let grip = 0
  const yOf = () => TOP + TRAVEL * (1 - at)
  const show = () => set(lever, {transform: `translate(0 ${yOf()})`})
  show()
  drag(svg, {
    down: point => (grip = point.y - yOf()),
    move: point => {
      at = clamp(1 - (point.y - grip - TOP) / TRAVEL, 0, 1)
      show()
      if (Math.abs(at - told) >= STEP) tick()
      while (Math.abs(at - told) >= STEP) {
        const amount = clamp(at - told, -0.06, 0.06)
        told += amount
        onNudge(amount)
      }
    }
  })
}

/** A ribbed wheel set edge-on into the panel, for nudging someone else's gauge. */
export const mountThumbwheel = (root: HTMLElement, onNudge: (amount: number) => void) => {
  const [WIDTH, NOTCH, RIBS] = [200, 8, 30]
  const svg = canvas(root, WIDTH, 46)
  draw(svg, 'rect', {x: 1, y: 1, width: WIDTH - 2, height: 44, rx: 7, class: 'well'})
  draw(svg, 'rect', {x: 8, y: 4, width: WIDTH - 16, height: 38, rx: 4, fill: 'url(#thumbwheel)'})
  const dark = draw(svg, 'path', {class: 'rib shade'})
  const light = draw(svg, 'path', {class: 'rib'})
  const [middle, radius] = [WIDTH / 2, WIDTH / 2 - 9]
  let angle = 0
  const show = () => {
    // Ribs crowd together towards the ends as the wheel curves away.
    const ribs = Array.from({length: RIBS * 2}, (_, i) => ((i * Math.PI) / RIBS + angle) % (2 * Math.PI))
      .map(at => (at < 0 ? at + 2 * Math.PI : at))
      .filter(at => at < Math.PI)
      .map(at => middle - radius * Math.cos(at))
    set(dark, {d: ribs.map(x => `M${x.toFixed(1)} 5V41`).join('')})
    set(light, {d: ribs.map(x => `M${(x - 1.6).toFixed(1)} 5V41`).join('')})
  }
  show()
  let last = 0
  let moved = 0
  drag(svg, {
    down: at => (last = at.x),
    move: at => {
      angle = (angle + (at.x - last) / radius) % (2 * Math.PI)
      moved += at.x - last
      last = at.x
      show()
      const notches = Math.trunc(moved / NOTCH)
      if (!notches) return
      moved -= notches * NOTCH
      tick()
      onNudge(notches * 0.02)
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

const calendar: Mount = (root, {state}, emit) => {
  root.classList.add('calendar')
  let chosen = state
  let month = MONTHS.findIndex(name => state.endsWith(` ${name}`))

  const header = document.createElement('header')
  const page = document.createElement('div')
  page.className = 'dates'
  root.append(header, page)

  const show = () => {
    title.textContent = MONTHS[month]
    page.replaceChildren()
    for (let day = 1; day <= daysIn(month); day++) {
      const date = `${day} ${MONTHS[month]}`
      const element = button(page, `${day}`, () => {
        chosen = date
        page.querySelector('.chosen')?.classList.remove('chosen')
        element.classList.add('chosen')
        tick()
        emit(date)
      })
      element.classList.toggle('chosen', date === chosen)
    }
    // Weeks start on Monday, as they should.
    const first = (new Date(Date.UTC(YEAR, month, 1)).getUTCDay() + 6) % 7
    ;(page.firstElementChild as HTMLElement).style.gridColumnStart = `${first + 1}`
  }
  const turn = (by: number) => () => {
    month = (month + by + 12) % 12
    tick()
    show()
  }
  const earlier = button(header, '', turn(-1))
  earlier.className = 'earlier'
  earlier.setAttribute('aria-label', 'Earlier')
  const title = document.createElement('p')
  header.append(title)
  const later = button(header, '', turn(1))
  later.className = 'later'
  later.setAttribute('aria-label', 'Later')
  show()
}

export const WIDGETS: Record<Kind, Mount> = {
  actions, toggle, guarded, lever, slider, pump, trackball, gearstick, trace, keypad, safe, notes, dial,
  crank, patch, scrub, swat, charge, phone, automatic, clock, compass, calendar
}
