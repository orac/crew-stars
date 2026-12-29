// A patch bay, with sockets down both sides of the screen. Cables go across from
// one side to the other, over the top of whatever else is on the panel.
import {between, distance, minBy, type Point} from '../geometry.ts'
import {pick} from '../random.ts'
import {createRope} from '../rope.ts'
import {clunk, tone} from '../sound.ts'
import {canvas, drag, draw, el, set} from './parts.ts'
import {control} from './widget.ts'

// A cable is written as its two icons, left then right, and the bay's state as
// all of its cables. What's done to one has a verb in front.
const cablesIn = (state: string) => (state ? state.split(',') : [])
const endsOf = (cable: string) => cable.split(' ') as [left: string, right: string]
const split = (value: string) => {
  const [verb, ...ends] = value.split(' ')
  return {verb, cable: ends.join(' ')}
}
const most = (options: string[]) => Math.min(...sidesOf(options).map(({length}) => length))
/** The icons on each side. */
const sidesOf = (options: string[]) => {
  const ends = options.map(option => endsOf(split(option).cable))
  return [0, 1].map(side => [...new Set(ends.map(pair => pair[side]))])
}

/** What doing this makes the state, or null if it can't be done. */
const change = (state: string, value: string) => {
  const cables = cablesIn(state)
  const {verb, cable} = split(value)
  if (verb === 'UNPLUG') return cables.includes(cable) ? cables.filter(other => other !== cable).join() : null
  // Each socket takes only one plug.
  const used = new Set(cables.flatMap(endsOf))
  return endsOf(cable).some(end => used.has(end)) ? null : [...cables, cable].join()
}

/** How long a loose cable dangles before its other plug drops out as well. */
const DANGLE_MS = 750
const JOINTS = 16

/** Points along a cable that hangs in a slight U. */
const droop = (from: Point, to: Point): Point[] => {
  const sag = 12 + 0.1 * distance(from, to)
  return Array.from({length: JOINTS + 1}, (_, i) => {
    const share = i / JOINTS
    const {x, y} = between(from, to, share)
    return {x, y: y + 4 * sag * share * (1 - share)}
  })
}

/** A smooth line, bending at each point rather than turning sharply. */
const smooth = (points: readonly Point[]) => {
  const bends = points.slice(1, -1).map((point, i) => {
    const {x, y} = i === points.length - 3 ? points[i + 2] : between(point, points[i + 2], 0.5)
    return `Q${point.x} ${point.y} ${x} ${y}`
  })
  return `M${points[0].x} ${points[0].y}${bends.join('')}`
}

let hue = 360 * Math.random()
/** Random, but never much like the one before. */
const nextColour = () => {
  hue = (hue + 70 + 220 * Math.random()) % 360
  return `hsl(${Math.round(hue)} 78% 52%)`
}

/** A cable and its two plugs, each of which is drawn head on if it's in a socket. */
const drawCable = (parent: SVGElement) => {
  const group = draw(parent, 'g', {})
  const colour = nextColour()
  const shadow = draw(group, 'path', {class: 'cable shade', transform: 'translate(2 5)'})
  const line = draw(group, 'path', {class: 'cable', stroke: colour})
  const shine = draw(group, 'path', {class: 'cable shine', transform: 'translate(-0.5 -1.5)'})
  const plugs = [0, 1].map(() => {
    const plug = draw(group, 'g', {})
    const seated = draw(plug, 'g', {})
    draw(seated, 'circle', {r: 11.5, fill: colour, class: 'edge'})
    draw(seated, 'circle', {r: 7, fill: '#000', 'fill-opacity': 0.3})
    const loose = draw(plug, 'g', {})
    draw(loose, 'rect', {x: 9, y: -3, width: 17, height: 6, rx: 2.5, fill: 'url(#brass)', class: 'edge'})
    draw(loose, 'rect', {x: -12, y: -7.5, width: 22, height: 15, rx: 4, fill: colour, class: 'edge'})
    return {plug, seated, loose}
  })
  return {
    group,
    /** `out` is whether each end is out of its socket. */
    show(points: readonly Point[], out: [boolean, boolean]) {
      const d = smooth(points)
      for (const path of [shadow, line, shine]) set(path, {d})
      plugs.forEach(({plug, seated, loose}, i) => {
        const [end, next] = i ? [points.at(-1)!, points.at(-2)!] : points
        const angle = (Math.atan2(end.y - next.y, end.x - next.x) * 180) / Math.PI
        set(plug, {transform: `translate(${end.x} ${end.y})${out[i] ? ` rotate(${angle})` : ''}`})
        set(seated, {visibility: out[i] ? 'hidden' : 'inherit'})
        set(loose, {visibility: out[i] ? 'inherit' : 'hidden'})
      })
    }
  }
}
type Cable = ReturnType<typeof drawCable>

export const patch = control({
  label: 'Patch Bay', name: 'Patch Bay', level: 4, size: 'sides', seconds: 18,
  hint: 'Drag a cable from one to the other. When you’re asked to unplug it, tap either end.',
  options(random, _, icons) {
    const [left, right] = [0, 1].map(() => icons.take(pick([3, 4, 5], random)))
    return ['PATCH', 'UNPLUG'].flatMap(verb =>
      left.flatMap(from => right.map(to => `${verb} ${from} ${to}`)))
  },
  change,
  target(random, {options, state}) {
    // The more that's plugged in, the likelier that some of it has to come out.
    const verb = random() < cablesIn(state).length / most(options) ? 'UNPLUG' : 'PATCH'
    return pick(options.filter(value => split(value).verb === verb && change(state, value) !== null), random)
  },
  // It starts with nothing plugged in, so first comes a cable to patch.
  drill: value => [value, `UNPLUG ${split(value).cable}`],
  order(_, value) {
    const {verb, cable} = split(value)
    // Sorted, so that which comes first says nothing about which side it's on.
    const [one, other] = endsOf(cable).sort()
    return verb === 'PATCH' ? `Patch ${one} into ${other}` : `Unplug ${one} from ${other}`
  },

  mount(root, {options, state}, emit, signal) {
    root.classList.add('patch')
    const rails = [el('i', 'rail'), el('i', 'rail')]
    root.append(...rails)
    // It covers everything between the rails, but only the sockets feel touches.
    const svg = canvas(root, 1, 1)
    const board = draw(svg, 'g', {})
    const wires = draw(svg, 'g', {class: 'wires'})

    const sockets = sidesOf(options).flatMap((icons, side) => icons.map((icon, i) => {
      const slot = draw(board, 'rect', {class: 'slot'})
      const label = draw(board, 'text', {class: 'middle'}, icon)
      const hole = draw(board, 'g', {})
      draw(hole, 'circle', {r: 15, fill: 'url(#chrome)', class: 'edge'})
      draw(hole, 'circle', {r: 8.5, fill: '#0b0b0b'})
      return {icon, side, slot, label, hole, place: (i + 0.5) / icons.length, share: 1 / icons.length, x: 0, y: 0}
    }))
    type Socket = (typeof sockets)[number]
    const socketOf = (icon: string) => sockets.find(socket => socket.icon === icon)!

    /** Those connected, by their left and right ends. */
    let patched = cablesIn(state).map(cable => ({ends: endsOf(cable).map(socketOf), cable: drawCable(wires)}))
    let held: {from: Socket; at: Point; cable: Cable} | null = null
    const patchedAt = (socket: Socket) => patched.find(({ends}) => ends.includes(socket))

    /** How wide each side is, and so how far from it a finger counts as being on it. */
    let reach = 0
    const layout = () => {
      const [width, height] = [root.clientWidth, root.clientHeight]
      set(svg, {viewBox: `0 0 ${width || 1} ${height || 1}`})
      reach = rails[0].offsetWidth
      for (const socket of sockets) {
        const {side, slot, label, hole, place, share} = socket
        const room = height * share
        // The icon goes above, where a drooping cable won't cover it.
        const size = Math.min(reach * 0.62, room * 0.4)
        const radius = Math.min(reach * 0.36, room * 0.24)
        const top = height * place - (size + 2 * radius + 3) / 2
        socket.x = side ? width - reach / 2 : reach / 2
        socket.y = top + size + 3 + radius
        set(slot, {x: side ? width - reach : 0, y: height * (place - share / 2), width: reach, height: room})
        set(label, {x: socket.x, y: top + size * 0.87})
        label.style.fontSize = `${size}px`
        set(hole, {transform: `translate(${socket.x} ${socket.y}) scale(${radius / 15})`})
      }
      for (const {ends: [left, right], cable} of patched) cable.show(droop(left, right), [false, false])
    }
    const observer = new ResizeObserver(layout)
    observer.observe(root)

    // Cables on their way out: hanging by one plug, then by neither.
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    type Loose = {rope: ReturnType<typeof createRope>; cable: Cable; from: Socket; until: number; falling: boolean}
    let loose: Loose[] = []
    let last = 0
    let frame = 0
    const animate = (now: number) => {
      const seconds = (now - last) / 1000
      last = now
      for (const item of loose) {
        const {rope, cable} = item
        if (!item.falling && now > item.until) {
          item.falling = true
          rope.drop()
          tone(150, 0.06, 'sine')
        }
        rope.advance(seconds)
        cable.show(rope.points, [item.falling, true])
        if (rope.points.every(({y}) => y > root.clientHeight + 60)) cable.group.remove()
      }
      loose = loose.filter(({cable}) => cable.group.isConnected)
      frame = loose.length ? requestAnimationFrame(animate) : 0
    }
    /** `points` go from the socket that it's still in to the end that isn't. */
    const flop = (cable: Cable, from: Socket, points: Point[]) => {
      if (calm) {
        cable.group.animate([{opacity: 1}, {opacity: 0}], 300).finished.then(() => cable.group.remove(), () => {})
        return
      }
      const now = performance.now()
      loose.push({rope: createRope(points), cable, from, until: now + DANGLE_MS, falling: false})
      if (frame) return
      last = now
      frame = requestAnimationFrame(animate)
    }
    signal.addEventListener('abort', () => {
      observer.disconnect()
      cancelAnimationFrame(frame)
    })

    /** The socket on that side that a finger is on, if any. */
    const socketAt = (at: Point, side: number, margin = 0) => {
      const inwards = side ? root.clientWidth - at.x : at.x
      if (inwards > reach + margin || at.y < -margin || at.y > root.clientHeight + margin) return
      return minBy(sockets.filter(socket => socket.side === side), ({y}) => Math.abs(y - at.y))
    }
    const say = (verb: string, ends: Socket[]) => emit([verb, ...ends.map(({icon}) => icon)].join(' '))

    drag(svg, {
      down: at => {
        const socket = socketAt(at, 0) ?? socketAt(at, 1)
        if (!socket) return
        const taken = patchedAt(socket)
        if (taken) {
          const other = taken.ends.find(end => end !== socket)!
          patched = patched.filter(item => item !== taken)
          clunk()
          flop(taken.cable, other, droop(other, socket))
          return say('UNPLUG', taken.ends)
        }
        // Whatever was still dangling from here makes way.
        for (const item of loose) if (item.from === socket) item.until = 0
        held = {from: socket, at, cable: drawCable(wires)}
        clunk()
      },
      move: at => {
        if (!held) return
        held.at = at
        held.cable.show(droop(held.from, at), [false, true])
      },
      up: cancelled => {
        if (!held) return
        const {from, at, cable} = held
        held = null
        const to = cancelled ? undefined : socketAt(at, 1 - from.side, 16)
        if (!to || patchedAt(to)) return flop(cable, from, droop(from, at))
        for (const item of loose) if (item.from === to) item.until = 0
        const ends = from.side ? [to, from] : [from, to]
        patched.push({ends, cable})
        cable.show(droop(ends[0], ends[1]), [false, false])
        clunk()
        say('PATCH', ends)
      }
    })

    return {
      *demo(goal) {
        const [left, right] = endsOf(split(goal).cable).map(socketOf)
        yield split(goal).verb === 'PATCH'
          ? {on: svg, path: [left, right]}
          : {on: svg, path: [{x: left.x, y: left.y, hold: 200}]}
      }
    }
  }
})
