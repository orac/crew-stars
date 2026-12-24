import type {Kind} from './kinds.ts'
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

/** Things worth a mention in the briefing besides new kinds of control. */
export type News = 'gauges' | 'valves' | 'keys'

/** Host → player. */
export type Down =
  /** A game is on; you'll join at the next level. */
  | {t: 'busy'}
  /** The game has ended, for anyone who didn't get the final report. */
  | {t: 'idle'}
  | {t: 'level'; level: number; panel: Panel; fresh: Kind[]; news: News[]; introMs: number}
  | {t: 'order'; text: string; ms: number}
  /** Turn your launch key at the same moment as `partner`. */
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
  | {t: 'ready'}
