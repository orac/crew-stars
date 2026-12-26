// Pure maths about points and angles. Bearings are in degrees, clockwise from
// the top, and y goes down, as on a screen.
export type Point = {x: number; y: number}

export const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value))

/** Like `%`, but never negative. */
export const wrap = (value: number, size: number) => ((value % size) + size) % size

/** The first of those with the lowest score, such as the nearest stop. */
export const minBy = <T>(items: readonly T[], score: (item: T) => number): T =>
  items.reduce((best, item) => (score(item) < score(best) ? item : best))

export const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y)

/** The point `share` of the way from one to another. */
export const between = (from: Point, to: Point, share: number): Point =>
  ({x: from.x + (to.x - from.x) * share, y: from.y + (to.y - from.y) * share})

/** How near the straight line from one point to another comes to `point`. */
export const clearance = (point: Point, from: Point, to: Point) => {
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const share = ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy || 1)
  return distance(point, between(from, to, clamp(share, 0, 1)))
}

/** Cuts the way from `from` to `to` into equal steps, giving the end of each. */
export const divide = (from: Point, to: Point, steps: number): Point[] =>
  Array.from({length: steps}, (_, i) => ({
    x: from.x + ((to.x - from.x) * (i + 1)) / steps,
    y: from.y + ((to.y - from.y) * (i + 1)) / steps
  }))

/**
 * Points along a line no more than `spacing` apart, ending at `to` and not
 * including `from`, so that a quick finger can't skip over anything.
 */
export const walk = (from: Point, to: Point, spacing: number) =>
  divide(from, to, Math.ceil(distance(from, to) / spacing) || 1)

export const bearingOf = (at: Point, centre: Point) =>
  (Math.atan2(at.x - centre.x, centre.y - at.y) * 180) / Math.PI

export const pointAt = (centre: Point, radius: number, degrees: number): Point => {
  const angle = (degrees * Math.PI) / 180
  return {x: centre.x + radius * Math.sin(angle), y: centre.y - radius * Math.cos(angle)}
}

/** The short way round from one bearing to another, from -180 up to 180. */
export const turnBetween = (from: number, to: number) => ((((to - from) % 360) + 540) % 360) - 180

/** Points round a circle from one bearing to another, close enough together to pass for a curve. */
export const arc = (centre: Point, radius: number, from: number, to: number) => {
  // At least one, for when it's already there.
  const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 8))
  return Array.from({length: steps + 1}, (_, i) => pointAt(centre, radius, from + ((to - from) * i) / steps))
}
