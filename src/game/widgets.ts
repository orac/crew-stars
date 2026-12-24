// How each kind of control looks and responds to fingers. A widget reports
// what was done to it with `emit`; the host decides whether anyone wanted that.
import {CHARGES, KEYPAD_LENGTH, MELODY_LENGTH, NOTES, type Kind} from './kinds.ts'
import type {Control} from './protocol.ts'
import {clunk, tick, tone} from './sound.ts'

type Mount = (
  root: HTMLElement,
  control: Pick<Control, 'options' | 'state'>,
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
  const plunger = button(root, '', () => {
    count++
    show()
    clunk()
    tone(120 + count * 40, 0.12, 'sine')
    idle.restart()
    emit(`${count}`)
  })
  plunger.className = 'mushroom'
  plunger.setAttribute('aria-label', 'Pump')
  root.append(counter)
  show()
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
  // A porthole onto a clean, starry sky.
  draw(svg, 'rect', {x: 1, y: 1, width: 118, height: 70, rx: 16, fill: 'url(#brass)', class: 'edge'})
  draw(svg, 'rect', {x: 7, y: 7, width: 106, height: 58, rx: 11, fill: '#0a1030', class: 'edge'})
  for (let i = 0; i < 24; i++) {
    draw(svg, 'circle', {
      cx: 12 + 96 * Math.random(), cy: 12 + 48 * Math.random(), r: 0.4 + Math.random(), fill: '#fff'
    })
  }
  let blobs: {at: Point; left: number; element: SVGElement}[] = []
  const splat = () => {
    blobs = Array.from({length: 12}, (_, i) => {
      const at = {
        x: 17 + 28 * (i % 4) + 8 * Math.random(),
        y: 13 + 20 * Math.floor(i / 4) + 6 * Math.random()
      }
      const element = draw(svg, 'circle', {cx: at.x, cy: at.y, r: 12 + 4 * Math.random(), fill: 'url(#slime)'})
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
  const REACH = 13
  const STRAY = 24
  const CELL = 104
  root.classList.add('scope')
  const svg = canvas(root, CELL * options.length, 104)
  const ink = draw(svg, 'path', {class: 'ink'})

  const shapes = options.map((name, i) => {
    // Each outline sits in its own part of the screen.
    const place = ({x, y}: Point) => ({x: x + CELL * i + 2, y: y + 2})
    const path = checkpoints(OUTLINES[name]).map(place)
    const outline = `M${OUTLINES[name].map(place).map(({x, y}) => `${x} ${y}`).join('L')}`
    const guide = draw(svg, 'path', {d: outline, class: 'guide', 'aria-label': name})
    const dots = path.map(({x, y}) => draw(svg, 'circle', {cx: x, cy: y, r: 2, class: 'dot'}))
    return {name, path, guide, dots, left: new Set(path.keys())}
  })
  svg.append(ink)
  type Shape = (typeof shapes)[number]

  let current: Shape | null = null
  let strokes = ''
  let last: Point | null = null

  const restart = () => {
    if (current) {
      current.left = new Set(current.path.keys())
      current.dots.forEach(dot => dot.classList.remove('hit'))
      current.guide.classList.remove('active')
    }
    current = null
    strokes = ''
    ink.setAttribute('d', '')
    last = null
  }

  const visit = ({path, dots, left}: Shape, at: Point): boolean => {
    if (path.every(point => distance(point, at) > STRAY)) return false
    for (const i of left) {
      if (distance(path[i], at) > REACH) continue
      left.delete(i)
      dots[i].classList.add('hit')
    }
    return true
  }

  drag(svg, {
    down: at => {
      const touched = shapes[clamp(Math.floor(at.x / CELL), 0, shapes.length - 1)]
      // Lifting a finger half-way is fine, but moving to another shape starts afresh.
      if (touched !== current) restart()
      current = touched
      current.guide.classList.add('active')
      strokes += `M${at.x} ${at.y}`
      last = at
    },
    move: at => {
      if (!last || !current) return // The stroke has finished or failed; wait for a new one.
      const steps = Math.ceil(distance(last, at) / 4) || 1
      for (let step = 1; step <= steps; step++) {
        const between = {
          x: last.x + ((at.x - last.x) * step) / steps,
          y: last.y + ((at.y - last.y) * step) / steps
        }
        if (!visit(current, between)) {
          tone(140, 0.15, 'sawtooth')
          return restart()
        }
      }
      last = at
      strokes += `L${at.x} ${at.y}`
      ink.setAttribute('d', strokes)
      if (!current.left.size) {
        tone(1000, 0.2)
        emit(current.name)
        restart()
      }
    },
    up: () => (last = null)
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

/** A launch key. It springs back when released, and fires once per turn. */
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
  actions, toggle, guarded, lever, slider, pump, trace, keypad, notes, dial, crank, patch, scrub,
  swat, charge
}
