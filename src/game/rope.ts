// A rope that hangs by one end, or by neither. It's a chain of points that each
// carry on as they were going (Verlet integration), pulled back to their proper
// distances after every step.
import {distance, type Point} from './geometry.ts'

const STEP = 1 / 120
/** In pixels, or whatever the points are in, per second per second. */
const GRAVITY = 2600
const DRAG = 0.992
/** The more often the distances are put right in a step, the less it stretches. */
const PASSES = 24

export const createRope = (start: readonly Point[]) => {
  const points = start.map(({x, y}) => ({x, y}))
  const before = start.map(({x, y}) => ({x, y}))
  const lengths = points.slice(1).map((point, i) => distance(points[i], point))
  let held = true
  let owed = 0

  const step = () => {
    points.forEach((point, i) => {
      if (held && i === 0) return
      const {x, y} = point
      point.x += (x - before[i].x) * DRAG
      point.y += (y - before[i].y) * DRAG + GRAVITY * STEP ** 2
      before[i] = {x, y}
    })
    for (let pass = 0; pass < PASSES; pass++) {
      lengths.forEach((length, i) => {
        const [a, b] = [points[i], points[i + 1]]
        const apart = distance(a, b) || 1e-6
        const slack = (apart - length) / apart
        // The end that's held won't budge, so its neighbour goes all the way.
        const share = held && i === 0 ? 0 : 0.5
        const [dx, dy] = [(b.x - a.x) * slack, (b.y - a.y) * slack]
        a.x += dx * share
        a.y += dy * share
        b.x -= dx * (1 - share)
        b.y -= dy * (1 - share)
      })
    }
  }

  return {
    points: points as readonly Point[],
    /** Lets go of the first point, which is held until then. */
    drop: () => void (held = false),
    advance(seconds: number) {
      // After a long gap, such as the page being hidden, don't try to catch up.
      for (owed += Math.min(seconds, 0.1); owed >= STEP; owed -= STEP) step()
    }
  }
}
