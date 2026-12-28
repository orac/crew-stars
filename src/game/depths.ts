// How deep each level is, and what's down there. The real ocean runs out at
// level 13, in the Challenger Deep. A depth is called by its fathoms unless it
// has a name of its own.
const DEPTHS: [fathoms: number, note: string, name?: string][] = [
  [7, 'Take a last look at the sky. It isn’t coming with you.', 'Periscope depth'],
  [10, 'Sunlight, seagulls, and somebody’s jet ski overhead.'],
  [50, 'Already twice as deep as holiday divers go.'],
  [110, 'The twilight zone. Even the seaweed has given up.'],
  [250, 'Giant squid country. Act natural.'],
  [550, 'The midnight zone. That was the last of the sunlight.'],
  [1000, 'Anglerfish live here. If you see a little light, don’t follow it.'],
  [1630, 'About as deep as any whale has been known to dive.'],
  [2080, 'Level with the Titanic. Mind your heads.'],
  [2700, 'The abyss. It’s gazing back.'],
  [3300, 'The hadal zone, named after Hades. Charming.'],
  [4550, 'Around here lives the deepest fish ever filmed. It looked unimpressed.'],
  [5970, 'The Challenger Deep. This is the bottom of the sea.']
]
const BEYOND = [
  'You have run out of ocean. Keep going.',
  'The charts just say “no”.',
  'It’s getting warm. That will be the mantle.',
  'Something down here knows your room code.'
]
const METRES_PER_FATHOM = 1.8288

const format = (n: number) => n.toLocaleString('en-GB')

export const depthOf = (level: number) => {
  const extra = level - DEPTHS.length
  const [fathoms, note, name = `${format(fathoms)} fathoms`] =
    extra <= 0
      ? DEPTHS[level - 1]
      : [DEPTHS.at(-1)![0] + 500 * extra - 470, BEYOND[(extra - 1) % BEYOND.length]]
  return {
    fathoms,
    name,
    metres: `${format(Math.round(fathoms * METRES_PER_FATHOM))} m`,
    note
  }
}
