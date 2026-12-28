import type {Award} from './awards.ts'
import type {GaugeStyle, Kind, Topic} from './widgets/index.ts'
import type {Deal} from './widgets/widget.ts'
import type {Zone} from './zone.ts'

export type Control = Deal & {id: string; kind: Kind; name: string}
export type GaugeInfo = Zone & {id: string; name: string; style: GaugeStyle}
export type NudgerInfo = {
  id: string
  name: string
  style: GaugeStyle
  /** Where a throttle has been left, from 0 to 1. The others don't stay put. */
  at: number
}

export type Panel = {
  rows: number
  controls: Control[]
  /** A gauge this player watches, and one (someone else's) they can nudge. */
  gauge: GaugeInfo | null
  nudger: NudgerInfo | null
}

/** On a level just cleared, or on the whole game. */
export type Report = {level: number; awards: Award[]}

/** One player's account of the whole game, to boast about. */
export type Voyage = {
  crew: number
  level: number
  /** How much hull was left after each level they cleared. */
  hulls: number[]
  shouted: number
  handled: number
  award: Pick<Award, 'title' | 'why'> | null
}

/** Host → player. */
export type Down =
  /** A game is on; you'll join at the next level. */
  | {t: 'busy'}
  /** This phone has taken over running the game. */
  | {t: 'host'}
  /** The game has ended, for anyone who didn't get the final report. */
  | {t: 'idle'}
  /**
   * The next level's panel, what to practise before it can begin, and how the
   * last one went. `ready` is for someone who has already done all that.
   * `partner` is the name of whoever has the other dive key, if you have one.
   */
  | {
      t: 'level'; level: number; panel: Panel; partner: string | null
      drills: Topic[]; report: Report | null; ready: boolean
    }
  /** Everyone has practised, so the level starts after a short introduction. */
  | {t: 'dive'; introMs: number}
  | {t: 'order'; text: string; ms: number}
  /** This control of yours did something that nobody was asking for. */
  | {t: 'stray'; control: string}
  /** You and your partner turned your dive keys too far apart. */
  | {t: 'desync'}
  | {t: 'result'; outcome: 'done' | 'missed' | 'void'}
  /** This control of yours did what was wanted. In a drill, it's that your dive key and your partner's were turned together. */
  | {t: 'nice'; control: string}
  /**
   * `waiting` counts those still at their drills, and is 0 once the level starts.
   * `away` names the crew a level is at a standstill for, and is otherwise empty.
   */
  | {
      t: 'status'; hull: number; progress: number; goal: number; gauge: number | null; boost: number
      waiting: number; away: string[]
    }
  /** The submarine is lost, and the game with it. */
  | {t: 'over'; report: Report; voyage: Voyage}

/**
 * Everyone → everyone, about once a second. `term` counts changes of host; the
 * highest in the room is the current one.
 */
export type Pulse = {
  term: number
  /** Whether they're in a game, and hearing from its host. */
  live: boolean
  hears: boolean
  /** Who they were before reloading the page, if they had a place in a game. */
  was: string | null
}

/**
 * How a nudger moves its gauge: a lever that stays where it's put says where
 * that now is, from 0 to 1, so that the host can't lose track of it; anything
 * else says how far to move.
 */
export type Move = {by: number} | {to: number}

/** Player → host. */
export type Up =
  /** Also sent from a drill for the dive key, as that has to be done with somebody else. */
  | {t: 'act'; control: string; value: string}
  | ({t: 'nudge'; gauge: string} & Move)
  /** Finished this level's drills, and with the report on the last. */
  | {t: 'drilled'; level: number}
