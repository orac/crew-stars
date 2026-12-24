import type {Kind, Topic} from './kinds.ts'
import type {Award} from './awards.ts'

export type Control = {
  id: string
  kind: Kind
  name: string
  options: string[]
  /** For codes, how many digits it takes; otherwise 0. */
  digits: number
  /** Current setting; empty for controls that don't hold one. */
  state: string
}
export type GaugeInfo = {id: string; name: string; low: number; high: number}
export type NudgerInfo = {id: string; name: string; valve: boolean}

export type Panel = {
  rows: number
  controls: Control[]
  /** A gauge this player watches, and one (someone else's) they can nudge. */
  gauge: GaugeInfo | null
  nudger: NudgerInfo | null
}

export type Report = {
  cleared: boolean
  level: number
  awards: Award[]
}

/** Host → player. */
export type Down =
  /** A game is on; you'll join at the next level. */
  | {t: 'busy'}
  /** The game has ended, for anyone who didn't get the final report. */
  | {t: 'idle'}
  /** The next level's panel, and what to practise before it can begin. */
  | {t: 'level'; level: number; panel: Panel; drills: Topic[]}
  /** Everyone has practised, so the level starts after a short introduction. */
  | {t: 'dive'; introMs: number}
  | {t: 'order'; text: string; ms: number}
  /** Turn your dive key at the same moment as `partner`. */
  | {t: 'key'; partner: string; ms: number}
  /** You and your partner turned your keys too far apart. */
  | {t: 'desync'}
  | {t: 'result'; outcome: 'done' | 'missed' | 'void'}
  | {t: 'nice'; control: string}
  | {t: 'status'; hull: number; progress: number; goal: number; gauge: number | null; boost: number}
  | {t: 'report'; report: Report}
  | {t: 'waiting'; count: number}

/** Player → host. */
export type Up =
  | {t: 'here'}
  | {t: 'act'; control: string; value: string}
  | {t: 'nudge'; gauge: string; amount: number}
  | {t: 'key'}
  /** Finished with the report. */
  | {t: 'ready'}
  /** Finished this level's drills. */
  | {t: 'drilled'; level: number}
