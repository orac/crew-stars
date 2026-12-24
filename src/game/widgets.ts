// How each kind of control looks and responds to fingers. A widget reports
// what was done to it with `emit`; the host decides whether anyone wanted that.
import {CHARGES, KEYPAD_LENGTH, MELODY_LENGTH, NOTES, type Kind} from './kinds.ts'
import type {Control} from './protocol.ts'
import {tick, tone} from './sound.ts'

type Mount = (
  root: HTMLElement,
  control: Control,
  emit: (value: string) => void,
  /** Aborted when the panel is taken away. */
  signal: AbortSignal
) => void
type Point = {x: number; y: number}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)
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
    restart: () => {
      clearTimeout(timer)
      timer = window.setTimeout(onIdle, ms)
    },
    stop: () => clearTimeout(timer)
  }
}

const toggle: Mount = (root, {state}, emit) => {
  const element = button(root, state, () => {
    state = state === 'ON' ? 'OFF' : 'ON'
    show()
    tick()
    emit(state)
  })
  element.className = 'toggle'
  const show = () => {
    element.textContent = state
    element.setAttribute('aria-pressed', `${state === 'ON'}`)
  }
  show()
}

const lever: Mount = (root, {state, options}, emit) => {
  const svg = canvas(root, 120, 100)
  const stops = [16, 50, 84]
  let y = stops[options.indexOf(state)]
  draw(svg, 'rect', {x: 34, y: 8, width: 12, height: 84, rx: 6, class: 'well'})
  options.forEach((option, i) => draw(svg, 'text', {x: 72, y: stops[i] + 4, class: 'mark'}, option))
  const handle = draw(svg, 'rect', {x: 16, width: 48, height: 18, rx: 9, class: 'knob'})
  const show = () => handle.setAttribute('y', `${y - 9}`)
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
      tick()
      emit(options[stop])
    }
  })
}

const slider: Mount = (root, {state, options}, emit) => {
  const svg = canvas(root, 140, 76)
  const gap = 116 / (options.length - 1)
  let x = 12 + gap * options.indexOf(state)
  draw(svg, 'rect', {x: 6, y: 25, width: 128, height: 12, rx: 6, class: 'well'})
  options.forEach((option, i) =>
    draw(svg, 'text', {x: 12 + gap * i, y: 66, class: 'mark middle'}, option)
  )
  const handle = draw(svg, 'rect', {y: 9, width: 18, height: 44, rx: 7, class: 'knob'})
  const show = () => handle.setAttribute('x', `${x - 9}`)
  show()
  drag(svg, {
    move: at => {
      x = clamp(at.x, 12, 128)
      show()
    },
    up: () => {
      const stop = Math.round((x - 12) / gap)
      x = 12 + gap * stop
      show()
      tick()
      emit(options[stop])
    }
  })
}

const pump: Mount = (root, _, emit, signal) => {
  let count = 0
  const idle = idler(1800, signal, () => {
    count = 0
    element.textContent = 'PUMP'
  })
  const element = button(root, 'PUMP', () => {
    count++
    element.textContent = `${count}`
    tone(200 + count * 60, 0.08)
    idle.restart()
    emit(`${count}`)
  })
  element.className = 'pump'
}

const dial: Mount = (root, {state, options}, emit) => {
  const svg = canvas(root, 100, 100)
  const step = 360 / options.length
  let angle = step * options.indexOf(state)
  let grip = 0
  options.forEach((option, i) => {
    const radians = (step * i * Math.PI) / 180
    draw(svg, 'text', {
      x: 50 + 42 * Math.sin(radians), y: 50 - 42 * Math.cos(radians) + 4, class: 'mark middle'
    }, option)
  })
  const knob = draw(svg, 'g', {})
  draw(knob, 'circle', {cx: 50, cy: 50, r: 30, class: 'knob'})
  draw(knob, 'path', {d: 'M50 40V22', class: 'needle'})
  const show = () => knob.setAttribute('transform', `rotate(${angle} 50 50)`)
  const heading = (at: Point) => (Math.atan2(at.x - 50, 50 - at.y) * 180) / Math.PI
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
  draw(svg, 'circle', {cx: 50, cy: 50, r: 36, class: 'track'})
  const arm = draw(svg, 'g', {})
  draw(arm, 'path', {d: 'M50 50V14', class: 'arm'})
  draw(arm, 'circle', {cx: 50, cy: 14, r: 13, class: 'knob'})
  draw(svg, 'circle', {cx: 50, cy: 50, r: 15, class: 'well'})
  const label = draw(svg, 'text', {x: 50, y: 56, class: 'big middle'}, '0')

  let last = 0
  let turned = 0
  let turns = 0
  const idle = idler(2000, signal, () => {
    turned = turns = 0
    label.textContent = '0'
  })
  const heading = (at: Point) => (Math.atan2(at.x - 50, 50 - at.y) * 180) / Math.PI
  drag(svg, {
    down: at => {
      last = heading(at)
      idle.stop()
    },
    move: at => {
      const now = heading(at)
      // The short way round, so that crossing the top doesn't undo a turn.
      turned += ((now - last + 540) % 360) - 180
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
    up: idle.restart
  })
}

const charge: Mount = (root, _, emit, signal) => {
  const svg = canvas(root, 120, 62)
  const fullMs = 2600
  const zone = (level: number) => Math.floor(level * 4) - 1 // Below a quarter: none.
  draw(svg, 'rect', {x: 6, y: 20, width: 108, height: 36, rx: 6, class: 'well'})
  const bar = draw(svg, 'rect', {x: 6, y: 20, width: 0, height: 36, rx: 6, class: 'fill'})
  CHARGES.forEach((name, i) => {
    draw(svg, 'path', {d: `M${33 + 27 * i} 17V59`, class: 'tick'})
    draw(svg, 'text', {x: 46.5 + 27 * i, y: 12, class: 'small middle'}, name)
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
    draw(svg, 'circle', {cx: x, cy: y, r: 15, class: 'well'})
    // The variation selector asks for a plain glyph rather than an emoji.
    draw(svg, 'text', {x, y: y + 6, class: 'big middle'}, `${glyphs[name]}\uFE0E`)
    draw(svg, 'text', {x, y: y + 25, class: 'small middle'}, name)
  }
  const cable = draw(svg, 'path', {class: 'cable'})
  const plug = draw(svg, 'circle', {r: 10, class: 'knob see-through'})
  const show = ({x, y}: Point) => {
    set(cable, {d: `M4 50C30 95 ${x - 30} ${y + 30} ${x} ${y}`})
    set(plug, {cx: x, cy: y})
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
        tick()
        emit(target.name)
      }
    }
  })
}

const keypad: Mount = (root, _, emit, signal) => {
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
  const show = () => (display.textContent = typed.padEnd(KEYPAD_LENGTH, '_'))
  const keys = document.createElement('div')
  keys.className = 'keys'
  root.append(keys)
  for (const digit of '1234567890') {
    button(keys, digit, () => {
      // A finished code stays up until the next key.
      if (typed.length === KEYPAD_LENGTH) typed = ''
      typed += digit
      show()
      tone(600 + 40 * Number(digit), 0.07, 'square')
      idle.restart()
      if (typed.length === KEYPAD_LENGTH) emit(typed)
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
  const svg = canvas(root, 120, 72)
  draw(svg, 'rect', {x: 2, y: 2, width: 116, height: 68, rx: 10, class: 'window'})
  draw(svg, 'text', {x: 60, y: 43, class: 'big middle'}, '✨')
  let blobs: {at: Point; left: number; element: SVGElement}[] = []
  const splat = () => {
    blobs = Array.from({length: 12}, (_, i) => {
      const at = {
        x: 17 + 28 * (i % 4) + 8 * Math.random(),
        y: 13 + 20 * Math.floor(i / 4) + 6 * Math.random()
      }
      const element = draw(svg, 'circle', {cx: at.x, cy: at.y, r: 13 + 4 * Math.random(), class: 'gunk'})
      return {at, left: 1, element}
    })
  }
  const regrow = idler(1500, signal, splat)
  splat()
  let last: Point | null = null
  drag(svg, {
    down: at => (last = at),
    move: at => {
      const moved = last ? distance(last, at) : 0
      // Judge from the middle of the stroke, so quick swipes don't skip over gunk.
      const middle = last ? {x: (last.x + at.x) / 2, y: (last.y + at.y) / 2} : at
      last = at
      if (!blobs.length || !moved) return
      for (const blob of blobs) {
        if (distance(blob.at, middle) > 16 + moved / 2) continue
        blob.left -= Math.min(moved, 30) / 55
        blob.element.setAttribute('opacity', `${Math.max(0, blob.left)}`)
        if (blob.left <= 0) blob.element.remove()
      }
      blobs = blobs.filter(({left}) => left > 0)
      if (!blobs.length) {
        tone(1200, 0.2)
        emit('CLEAN')
        regrow.restart()
      }
    }
  })
}

const swat: Mount = (root, _, emit, signal) => {
  const svg = canvas(root, 120, 72)
  draw(svg, 'rect', {x: 2, y: 2, width: 116, height: 68, rx: 10, class: 'window'})
  const label = draw(svg, 'text', {x: 8, y: 16, class: 'small'}, '')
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

// Outlines in a 100×100 box. Curves are sampled, so all become plain points.
const curve = (at: (t: number) => Point): Point[] =>
  Array.from({length: 49}, (_, i) => at((i / 48) * 2 * Math.PI))
const corners = (...flat: number[]): Point[] =>
  Array.from({length: flat.length / 2}, (_, i) => ({x: flat[2 * i], y: flat[2 * i + 1]}))
const OUTLINES: Record<string, Point[]> = {
  CIRCLE: curve(t => ({x: 50 + 38 * Math.sin(t), y: 50 - 38 * Math.cos(t)})),
  TRIANGLE: corners(50, 12, 90, 84, 10, 84, 50, 12),
  SQUARE: corners(14, 14, 86, 14, 86, 86, 14, 86, 14, 14),
  STAR: Array.from({length: 11}, (_, i) => {
    const radius = i % 2 ? 19 : 45
    const angle = (i * Math.PI) / 5
    return {x: 50 + radius * Math.sin(angle), y: 53 - radius * Math.cos(angle)}
  }),
  HEART: curve(t => ({
    x: 50 + 2.5 * 16 * Math.sin(t) ** 3,
    y: 46 - 2.5 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
  })),
  LIGHTNING: corners(66, 8, 26, 52, 72, 48, 34, 92),
  WAVE: curve(t => ({x: 8 + (84 * t) / (2 * Math.PI), y: 50 - 32 * Math.sin(t)})),
  INFINITY: curve(t => ({x: 50 + 42 * Math.sin(t), y: 50 + 26 * Math.sin(2 * t)}))
}
const SPACING = 7
const outline = (shape: string) => `M${OUTLINES[shape].map(({x, y}) => `${x} ${y}`).join('L')}`

const checkpoints = (points: Point[]): Point[] => {
  const result = [points[0]]
  for (let i = 1; i < points.length; i++) {
    const [from, to] = [points[i - 1], points[i]]
    const steps = Math.max(1, Math.round(distance(from, to) / SPACING))
    for (let step = 1; step <= steps; step++) {
      result.push({
        x: from.x + ((to.x - from.x) * step) / steps,
        y: from.y + ((to.y - from.y) * step) / steps
      })
    }
  }
  return result
}

const trace: Mount = (root, {options}, emit) => {
  const REACH = 12
  const STRAY = 21
  root.classList.add('trace')
  const svg = canvas(root, 100, 100)
  svg.classList.add('pad')
  const guide = draw(svg, 'path', {class: 'guide'})
  const dots = draw(svg, 'g', {})
  const ink = draw(svg, 'path', {class: 'ink'})
  const picker = document.createElement('div')
  picker.className = 'picker'
  root.append(picker)

  let shape = ''
  let left: {at: Point; dot: SVGElement}[] = []
  let path: Point[] = []
  let strokes = ''
  let last: Point | null = null

  const restart = () => {
    dots.replaceChildren()
    left = path.map(at => ({at, dot: draw(dots, 'circle', {cx: at.x, cy: at.y, r: 2.2, class: 'dot'})}))
    strokes = ''
    ink.setAttribute('d', '')
    last = null
  }

  const visit = (at: Point): boolean => {
    if (path.every(point => distance(point, at) > STRAY)) return false
    left = left.filter(({at: target, dot}) => {
      if (distance(target, at) > REACH) return true
      dot.classList.add('hit')
      return false
    })
    return true
  }

  drag(svg, {
    down: at => {
      strokes += `M${at.x} ${at.y}`
      last = at
    },
    move: at => {
      if (!last) return // The stroke has finished or failed; wait for a new one.
      const steps = Math.ceil(distance(last, at) / 4) || 1
      for (let step = 1; step <= steps; step++) {
        const between = {
          x: last.x + ((at.x - last.x) * step) / steps,
          y: last.y + ((at.y - last.y) * step) / steps
        }
        if (!visit(between)) {
          tone(140, 0.15, 'sawtooth')
          return restart()
        }
      }
      last = at
      strokes += `L${at.x} ${at.y}`
      ink.setAttribute('d', strokes)
      if (!left.length) {
        tone(1000, 0.2)
        emit(shape)
        restart()
      }
    },
    up: () => (last = null)
  })

  const choices = options.map(option => {
    const choice = button(picker, '', () => choose(option))
    choice.setAttribute('aria-label', option)
    draw(canvas(choice, 100, 100), 'path', {d: outline(option), class: 'ink'})
    return choice
  })
  const choose = (option: string) => {
    shape = option
    path = checkpoints(OUTLINES[shape])
    guide.setAttribute('d', outline(shape))
    choices.forEach((choice, i) => choice.setAttribute('aria-pressed', `${options[i] === shape}`))
    restart()
  }
  choose(options[0])
}

export const WIDGETS: Record<Kind, Mount> = {
  toggle, lever, slider, pump, trace, keypad, notes, dial, crank, patch, scrub, swat, charge
}
