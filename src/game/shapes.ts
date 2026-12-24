// Outlines for tracing, and working out which of several overlaid ones a
// finger is following.
export type Point = {x: number; y: number}

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

// Outlines in a 100×100 box. Curves are sampled, so all become plain points.
const curve = (at: (t: number) => Point): Point[] =>
  Array.from({length: 49}, (_, i) => at((i / 48) * 2 * Math.PI))
const corners = (...flat: number[]): Point[] =>
  Array.from({length: flat.length / 2}, (_, i) => ({x: flat[2 * i], y: flat[2 * i + 1]}))

export const OUTLINES: Record<string, Point[]> = {
  CIRCLE: curve(t => ({x: 50 + 36 * Math.sin(t), y: 50 - 36 * Math.cos(t)})),
  TRIANGLE: corners(50, 8, 94, 86, 6, 86, 50, 8),
  SQUARE: corners(10, 10, 90, 10, 90, 90, 10, 90, 10, 10),
  STAR: Array.from({length: 11}, (_, i) => {
    const radius = i % 2 ? 19 : 47
    const angle = (i * Math.PI) / 5
    return {x: 50 + radius * Math.sin(angle), y: 53 - radius * Math.cos(angle)}
  }),
  HEART: curve(t => ({
    x: 50 + 2.7 * 16 * Math.sin(t) ** 3,
    y: 46 - 2.7 * (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t))
  })),
  LIGHTNING: corners(66, 6, 24, 54, 74, 46, 34, 94),
  WAVE: curve(t => ({x: 6 + (88 * t) / (2 * Math.PI), y: 50 - 34 * Math.sin(t)})),
  INFINITY: curve(t => ({x: 50 + 44 * Math.sin(t), y: 50 + 26 * Math.sin(2 * t)}))
}

const SPACING = 4
/** How close a finger must pass to a point to count as having traced it. */
const REACH = 11
/** How far it can wander from the line before the attempt fails. */
const STRAY = 17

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

export const createMatcher = (names: readonly string[]) => {
  const shapes = names.map(name => {
    const path = checkpoints(OUTLINES[name])
    return {name, path, left: new Set(path.keys()), deviation: 0, strayed: false}
  })
  type Shape = (typeof shapes)[number]

  /** The outline the finger has kept closest to overall. */
  const best = (): Shape => shapes.reduce((a, b) => (b.deviation < a.deviation ? b : a))

  return {
    /** Follows the finger to a point. Returns a finished shape's name, or 'STRAY'. */
    visit(at: Point): string | null {
      for (const shape of shapes) {
        let nearest = Infinity
        shape.path.forEach((point, i) => {
          const gap = distance(point, at)
          nearest = Math.min(nearest, gap)
          if (gap <= REACH) shape.left.delete(i)
        })
        // Squared, so a few clear departures outweigh a generally wobbly line.
        shape.deviation += nearest ** 2
        if (nearest > STRAY) shape.strayed = true
      }
      // Tracing a square also passes near all of a circle inside it, so being
      // complete isn't enough: it must be what the finger was really following.
      const {name, left, strayed} = best()
      if (strayed) return 'STRAY'
      return left.size ? null : name
    },
    /** What's still to do, once it's clear which shape is being traced. */
    remaining(): Point[] {
      const {path, left} = best()
      return left.size < path.length * 0.45 ? [...left].map(i => path[i]) : []
    },
    reset() {
      for (const shape of shapes) {
        shape.left = new Set(shape.path.keys())
        shape.deviation = 0
        shape.strayed = false
      }
    }
  }
}
