// ---- Difficulty. These are the numbers to fiddle with after a play test. ----
export const TUNING = {
  introSeconds: 5,
  /** Pause between an order ending and the next one arriving. */
  breather: 1.2,
  /** How long a stalled level waits, with two or more here, before it's dealt afresh to them. */
  abandonedAfter: 5,
  /** The same, when it was done in time and deserves a quick “Nice!” */
  niceBreather: 0.95,
  /** Extra time after the visible countdown ends, to be kind to slow networks. */
  grace: 0.4,
  /** Multiplies each kind's `seconds`. A pair has less shouting to hear over, so starts at three quarters of what four or more get, but nobody's fingers can go faster than the least. */
  pace: (level: number, crew: number) => Math.max(0.5, 1.4 * Math.min(1, 0.5 + crew / 8) * 0.93 ** (level - 1)),
  /** Completed orders needed to clear a level. */
  goal: (level: number, crew: number) => Math.round(crew * (4 + 0.5 * Math.min(level, 8))),
  /** Rows of controls per player. */
  rows: (level: number) => (level < 3 ? 2 : 3),
  /** Chance of a panel with no big controls, given enough small ones. */
  allSmall: 0.35,
  /** Chance of also having something down the sides, such as a patch bay, for someone who's learnt it. */
  beside: 0.6,
  /** Chance of a switch or lever being labelled with icons, not words. `practice` is how many levels the player has had one on before, so there are none the first time. */
  iconLabels: (practice: number) => Math.min(0.8, 0.25 * practice),
  /** Chance of an order being for a control on your own panel. */
  ownPanel: 0.12,
  missDamage: (crew: number) => 100 / (3 + 1.2 * crew),
  doneRepair: 3,
  /** The first level with a gauge, and with two. After that there's another every three levels. */
  gaugesFrom: 5,
  twoGaugesFrom: 10,
  // Each takes two people, as nobody should have both halves of the job, and two
  // instruments don't fit on a small screen. They're a big step up, so there's only
  // one until somebody's had one on an earlier level.
  gauges: (level: number, crew: number, first: boolean) =>
    level < TUNING.gaugesFrom ? 0
      : first || level < TUNING.twoGaugesFrom ? Math.min(1, Math.floor(crew / 2))
      : Math.min(Math.floor(crew / 2), 2 + Math.floor((level - TUNING.twoGaugesFrom) / 3)),
  /** How far a gauge can drift from where its throttle is set. Any more could be out of reach. */
  throttleSlip: 0.28,
  gaugeWidth: (level: number) => Math.max(0.24, 0.5 - 0.02 * level),
  /** How violently the gauge's drift changes. */
  gaugeWander: (level: number) => 0.03 + 0.003 * level,
  /** The most one bit of a turn can move a gauge, and as firm a push as there is. */
  maxNudge: 0.07,
  /**
   * Progress per second from all gauges together, if each is dead centre. It
   * falls to zero at the edge of the safe zone and carries on down outside.
   */
  gaugeBoost: (crew: number) => 0.035 * crew,
  /** Seconds that a needle can be outside before it undoes anything. Far less than for any order. */
  gaugeGrace: 2,
  /** The worst a gauge can do, as a multiple of the best. */
  worstBoost: -1.5,
  /** Chance of a level having a pair of dive keys, when nobody needs to learn about them. */
  keys: 0.6,
  /** Seconds into a level before the dive keys can be asked for, and between one order for them and the next. */
  firstKeys: 6,
  keysEvery: 18,
  /** How far apart, in seconds, two turns can be and still count as together. */
  keyWindow: 0.8
}
