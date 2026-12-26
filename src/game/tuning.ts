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
  /** Multiplies each kind's `seconds`. */
  pace: (level: number) => Math.max(0.5, 1.4 * 0.93 ** (level - 1)),
  /** Completed orders needed to clear a level. */
  goal: (level: number, crew: number) => Math.round(crew * (4 + 0.5 * Math.min(level, 8))),
  /** Rows of controls per player. */
  rows: (level: number) => (level < 3 ? 2 : 3),
  /** Chance of a panel with no big controls, given enough small ones. */
  allSmall: 0.35,
  /** Chance of also having something down the sides, such as a patch bay, for someone who's learnt it. */
  beside: 0.6,
  /** Chance of an order being for a control on your own panel. */
  ownPanel: 0.12,
  missDamage: (crew: number) => 100 / (3 + 1.2 * crew),
  doneRepair: 3,
  gaugesFrom: 5,
  // Each takes two people, as nobody should have both halves of the job, and two
  // instruments don't fit on a small screen. They're a big step up, so there's only
  // one until somebody's had one on an earlier level.
  gauges: (level: number, crew: number, first: boolean) =>
    level < TUNING.gaugesFrom ? 0 : Math.min(first ? 1 : Infinity, Math.floor(crew / 2), 1 + Math.floor((level - TUNING.gaugesFrom) / 3) + (crew >= 5 ? 1 : 0)),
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
  /** The worst a gauge can do, as a multiple of the best. */
  worstBoost: -1.5,
  /** Dive keys: first level, and seconds between goes. */
  keysFrom: 9,
  keysEvery: 18,
  keySeconds: 22,
  /** How far apart, in seconds, two turns can be and still count as together. */
  keyWindow: 0.8,
  /** Worth two ordinary orders, as it occupies two people. */
  keyProgress: 2
}
