// Shows how to work a control: a ghostly finger works a copy of it, laid over
// the real one, until the player joins in. Better than a paragraph of hints.
import {DIAL_REACH, MONTHS, POINTS, type Topic} from './kinds.ts'
import {OUTLINES, type Point} from './shapes.ts'
import {setMuted} from './sound.ts'

/** Presses a button, or follows a path across the control's drawing. */
type Stroke = {button: Element} | {path: (Point & {hold?: number})[]}
type Script = (root: HTMLElement, goal: string) => Iterable<Stroke>

const arc = (x: number, y: number, radius: number, from: number, to: number) => {
  // At least one, for when it's already there.
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 8))
  return Array.from({length: steps + 1}, (_, i) => {
    const angle = ((from + ((to - from) * i) / steps) * Math.PI) / 180
    return {x: x + radius * Math.sin(angle), y: y - radius * Math.cos(angle)}
  })
}
const number = (element: Element, name: string) => Number(element.getAttribute(name))
/** Where a stick comes out of its track. */
const footOf = (root: HTMLElement): Point => {
  const foot = root.querySelector('svg ellipse')!
  return {x: number(foot, 'cx'), y: number(foot, 'cy')}
}
const placeOf = (element: Element): Point => {
  const [x, y] = element.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
  return {x, y}
}
/** The buttons that say each thing, in turn. */
const press = (labels: Iterable<string>): Script => function* (root) {
  for (const label of labels) {
    yield {button: [...root.querySelectorAll('button')].find(({textContent}) => textContent === label)!}
  }
}
const flick = (goal: string) => ({
  path: goal === 'ON' ? [{x: 40, y: 84}, {x: 40, y: 30}] : [{x: 40, y: 24}, {x: 40, y: 80}]
})

const SCRIPTS: Record<Topic, Script> = {
  actions: (root, goal) => press([goal])(root, goal),
  keypad: (root, goal) => press(goal)(root, goal),
  notes: (root, goal) => press(goal)(root, goal),
  *toggle(_, goal) {
    yield flick(goal)
  },
  *guarded(root, goal) {
    if (!root.querySelector('.cover.open')) yield {path: [{x: 40, y: 80}, {x: 40, y: 30}]}
    yield flick(goal)
  },
  *slider(root, goal) {
    const {x} = placeOf(root.querySelector('svg g')!)
    yield {path: [{x, y: 36}, {x: 16 + 21.6 * Number(goal), y: 36}]}
  },
  *lever(root, goal) {
    const ball = root.querySelector('svg circle')!
    yield {path: [{x: 38, y: number(ball, 'cy')}, {x: 38, y: {UP: 20, MIDDLE: 54, DOWN: 88}[goal]!}]}
  },
  *dial(root, goal) {
    const from = Number(root.querySelector('.knob')!.getAttribute('transform')!.match(/-?[\d.]+/)![0])
    const to = ((Number(goal) - 1) / 7) * 2 * DIAL_REACH - DIAL_REACH
    yield {path: arc(50, 50, 30, from, to)}
  },
  *pump(root, goal) {
    for (let i = 0; i < Number(goal); i++) yield {button: root.querySelector('button')!}
  },
  *crank(_, goal) {
    yield {path: arc(50, 50, 33, 0, 360 * Number(goal) + 8)}
  },
  *charge(_, goal) {
    const share = {LOW: 0.37, HIGH: 0.62, MAX: 0.87}[goal]!
    yield {path: [{x: 60, y: 38, hold: 2600 * share}]}
  },
  *patch(root, goal) {
    const at = ['SUN', 'MOON', 'STAR', 'HEART'].indexOf(goal)
    const plugs = root.querySelectorAll('svg > g')
    yield {path: [placeOf(plugs[plugs.length - 1]), {x: 72 + 44 * (at % 2), y: 22 + 50 * (at >> 1)}]}
  },
  *scrub() {
    const rows = [12, 24, 36, 48, 60]
    yield {path: rows.flatMap((y, i) => (i % 2 ? [{x: 110, y}, {x: 10, y}] : [{x: 10, y}, {x: 110, y}]))}
  },
  *trackball(root, goal) {
    for (let i = 0; i < 6; i++) {
      const mark = root.querySelector<SVGGraphicsElement>(`[data-mark=${goal}]`)!
      if (!mark.getAttribute('d')) {
        yield {path: [{x: 35, y: 50}, {x: 72, y: 50}]}
        continue
      }
      const box = mark.getBBox()
      const at = {x: box.x + box.width / 2, y: box.y + box.height / 2}
      if (Math.hypot(at.x - 50, at.y - 50) < 6) return
      yield {path: [at, {x: 50, y: 50, hold: 150}]}
    }
  },
  *gearstick(root, goal) {
    const from = footOf(root)
    const at = ['1ST', '2ND', '3RD', '4TH', '5TH', 'REVERSE'].indexOf(goal)
    const path = [from, {x: from.x, y: 73}]
    if (at >= 0) path.push({x: [24, 60, 96][at >> 1], y: 73}, {x: [24, 60, 96][at >> 1], y: at % 2 ? 101 : 45})
    yield {path}
  },
  *automatic(root, goal) {
    const from = footOf(root)
    const path = [from]
    if (goal === 'REVERSE') path.push({x: 54, y: 42}, {x: 98, y: 42}, {x: 98, y: 82})
    else {
      if (from.x > 90) path.push({x: 98, y: 42}, {x: 54, y: 42})
      path.push({x: 54, y: {PARK: 42, DRIVE: 77, TURBO: 112}[goal]!})
    }
    yield {path}
  },
  *safe(_, goal) {
    let [angle, from, way] = [0, 0, 1]
    const path: (Point & {hold?: number})[] = arc(70, 66, 30, 0, 1)
    for (const digit of goal) {
      const steps = (((Number(digit) - from) * way) % 6 + 6) % 6
      path.push(...arc(70, 66, 30, angle, angle + 60 * steps * way))
      path[path.length - 1].hold = 950
      angle += 60 * steps * way
      from = Number(digit)
      way = -way
    }
    yield {path}
  },
  *phone(_, goal) {
    for (const digit of goal) {
      const place = (Number(digit) + 9) % 10
      yield {path: arc(73, 71, 41, 60 - 30 * place, 120)}
    }
  },
  *compass(root, goal) {
    const [card] = root.querySelector('.card')!.getAttribute('transform')!.match(/-?[\d.]+/g)!.map(Number)
    const to = 45 * POINTS.indexOf(goal as (typeof POINTS)[number])
    // Six turns of the knob to one of the card, which goes the same way.
    const turn = ((((-to - card) % 360) + 540) % 360) - 180
    yield {path: arc(50, 56, 15, 0, 6 * turn)}
  },
  *clock(root, goal) {
    const [hour, minute] = goal.split(':').map(Number)
    for (const [name, reach, to] of [['hour', 21, 30 * hour], ['minute', 39, 6 * minute]] as const) {
      const from = Number(root.querySelector(`.${name}-hand`)!.getAttribute('transform')!.match(/[\d.]+/)![0])
      // The hour hand is already partway to the next hour.
      const end = name === 'hour' ? to + (from % 30) : to
      yield {path: arc(50, 50, reach, from, from + (((end - from + 540) % 360) - 180))}
    }
  },
  *calendar(root, goal) {
    const [day, name] = goal.split(' ')
    const month = () => MONTHS.findIndex(name => name === root.querySelector('header p')!.textContent)
    const to = MONTHS.findIndex(month => month === name)
    // Whichever way round the year is shorter.
    const way = (to - month() + 12) % 12 > 6 ? '.earlier' : '.later'
    while (month() !== to) yield {button: root.querySelector(way)!}
    yield* press([day])(root, goal)
  },
  *swat(root) {
    for (let i = 0; i < 3; i++) yield {button: root.querySelector('.bug')!}
  },
  *trace(_, goal) {
    yield {path: OUTLINES[goal as keyof typeof OUTLINES]}
  },
  *gauges() {
    yield {path: [{x: 50, y: 23}, {x: 145, y: 23}]}
    yield {path: [{x: 50, y: 23}, {x: 145, y: 23}]}
  },
  *helm() {
    yield {path: [...arc(60, 48, 42, -62, 0), {x: 60 + 42 * Math.sin(0.1), y: 48 - 42 * Math.cos(0.1), hold: 1500}]}
  },
  *throttle(root) {
    const {y} = placeOf(root.querySelector('.throttle-lever')!)
    yield {path: [{x: 44, y}, {x: 44, y: y - 30}]}
  },
  *valves() {
    yield {path: arc(50, 50, 38, -40, 470)}
  },
  *keys() {
    yield {path: arc(50, 50, 28, 0, 100)}
  }
}

const HAND = `<svg viewBox="0 0 40 56"><path d="M14 54Q4 44 3 33Q3 28 8 30L13 35V7Q13 2 17.500 2T22 7V22Q26 20 28 24Q32 22 34 27Q38 27 38 32V42Q37 50 33 54Z" fill="#fff" stroke="#111" stroke-width="2.500" stroke-linejoin="round"/></svg>`
/** As fast as someone would who wanted you to follow, in pixels per millisecond. */
const SPEED = 0.26
/** Except that nobody wants to watch a winch for long. */
const LONGEST_MS = 4000
const POINTER = 4242

/**
 * Plays the demonstration over `real` whenever the player isn't touching it.
 * `mount` makes a fresh copy of the control each time round.
 */
export const demonstrate = (
  topic: Topic,
  goal: string,
  real: HTMLElement,
  mount: (root: HTMLElement, signal: AbortSignal) => void,
  signal: AbortSignal
) => {
  const cell = real.parentElement!
  let playing: AbortController | null = null
  let resume = 0

  const play = async () => {
    stop()
    const run = (playing = new AbortController())
    const copy = real.cloneNode() as HTMLElement
    copy.className = 'body demo'
    copy.inert = true
    Object.assign(copy.style, {
      top: `${real.offsetTop}px`, left: `${real.offsetLeft}px`,
      width: `${real.offsetWidth}px`, height: `${real.offsetHeight}px`
    })
    const hand = document.createElement('div')
    hand.className = 'hand'
    hand.innerHTML = HAND
    cell.append(copy, hand)
    cell.classList.add('showing')
    setMuted(true)
    run.signal.addEventListener('abort', () => {
      copy.remove()
      hand.remove()
      cell.classList.remove('showing')
      setMuted(false)
    })

    const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve))
    const wait = async (ms: number) => {
      const end = performance.now() + ms
      while (performance.now() < end && !run.signal.aborted) await frame()
    }
    let at: Point | null = null
    const put = (point: Point) => {
      at = point
      const box = cell.getBoundingClientRect()
      hand.style.transform = `translate(${point.x - box.left}px, ${point.y - box.top}px)`
    }
    /** Glides there, telling whatever is held about each step of the way. */
    const glide = async (to: Point, speed: number, moved?: (point: Point) => void) => {
      const from = at ?? to
      const ms = Math.hypot(to.x - from.x, to.y - from.y) / speed
      const start = performance.now()
      while (!run.signal.aborted) {
        const share = ms ? Math.min(1, (performance.now() - start) / ms) : 1
        put({x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share})
        moved?.(at!)
        if (share === 1) return
        await frame()
      }
    }
    const fire = (type: string, target: Element, {x, y}: Point) =>
      target.dispatchEvent(new PointerEvent(type, {clientX: x, clientY: y, pointerId: POINTER, bubbles: true}))
    const centre = (element: Element): Point => {
      const box = element.getBoundingClientRect()
      return {x: box.left + box.width / 2, y: box.top + box.height / 2}
    }

    let copied = new AbortController()
    run.signal.addEventListener('abort', () => copied.abort())
    while (!run.signal.aborted) {
      copied.abort()
      copied = new AbortController()
      copy.className = 'body demo'
      copy.replaceChildren()
      mount(copy, copied.signal)
      await wait(500)
      for (const stroke of SCRIPTS[topic](copy, goal)) {
        const button = 'button' in stroke ? stroke.button : null
        // The drawing in question is the last, as a gauge comes before its wheel.
        const target = button ?? [...copy.querySelectorAll('svg')].at(-1)!
        const matrix = 'path' in stroke ? (target as SVGSVGElement).getScreenCTM()! : null
        const path = 'path' in stroke
          ? stroke.path.map(({x, y, hold}) => {
              const point = new DOMPoint(x, y).matrixTransform(matrix!)
              return {x: point.x, y: point.y, hold}
            })
          : [{...centre(target), hold: 90}]
        const length = path.reduce(
          (sum, {x, y}, i) => sum + (i ? Math.hypot(x - path[i - 1].x, y - path[i - 1].y) : 0), 0
        )
        const speed = Math.max(SPEED, length / LONGEST_MS)
        await glide(path[0], SPEED * 2)
        // It may have scuttled off.
        if (button) put(centre(button))
        if (run.signal.aborted) return
        hand.classList.add('down')
        target.classList.add('pressed')
        fire('pointerdown', target, at!)
        for (const {hold, ...point} of path) {
          await glide(button ? at! : point, speed, now => fire('pointermove', target, now))
          if (hold) await wait(hold)
        }
        if (run.signal.aborted) return
        fire('pointerup', target, at!)
        hand.classList.remove('down')
        target.classList.remove('pressed')
        await wait(button ? 130 : 260)
        if (run.signal.aborted) return
      }
      await wait(1300)
    }
  }
  const stop = () => {
    clearTimeout(resume)
    playing?.abort()
    playing = null
  }

  // Touches go straight through the copy to the real thing.
  let touching = false
  cell.addEventListener('pointerdown', event => {
    if (!event.isTrusted) return
    touching = true
    stop()
  }, {signal, capture: true})
  const letGo = () => {
    if (!touching) return
    touching = false
    resume = window.setTimeout(play, 5000)
  }
  addEventListener('pointerup', letGo, {signal})
  addEventListener('pointercancel', letGo, {signal})
  signal.addEventListener('abort', stop)
  resume = window.setTimeout(play, 350)
}
