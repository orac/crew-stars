// A gauge's safe zone: where its needle belongs. It's plain data, as it's sent
// between phones.
export type Zone = {low: number; high: number}

/** Somewhere for a zone this wide, clear of both ends, and where its needle starts. */
export const placeZone = (width: number, random: () => number) => {
  const low = 0.15 + random() * (0.7 - width)
  return {zone: {low, high: low + width}, middle: low + width / 2}
}

export const middleOf = ({low, high}: Zone) => (low + high) / 2

/** 1 in the middle, 0 at the edges, negative outside. */
export const qualityOf = (zone: Zone, value: number) =>
  1 - Math.abs(value - middleOf(zone)) / ((zone.high - zone.low) / 2)

/** The third in the middle, which is where drills want the needle. */
export const bestOf = ({low, high}: Zone): Zone => {
  const third = (high - low) / 3
  return {low: low + third, high: high - third}
}

export const isBest = (zone: Zone, value: number) =>
  Math.abs(value - middleOf(zone)) < (zone.high - zone.low) / 6
