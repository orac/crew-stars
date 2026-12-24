import type {Kind} from './kinds.ts'
import type {ActionStat} from './stats.ts'

export type Control = {
  id: string
  kind: Kind
  name: string
  options: string[]
  /** Current setting; empty for controls that don't hold one. */
  state: string
}
export type GaugeInfo = {id: string; name: string; low: number; high: number}
export type NudgerInfo = {id: string; name: string}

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
  stats: ActionStat[]
  /** Share of time gauges spent in the safe zone, or null if there were none. */
  gaugeSafe: number | null
}

/** Host → player. */
export type Down =
  /** A game is on; you'll join at the next level. */
  | {t: 'busy'}
  /** The game has ended, for anyone who didn't get the final report. */
  | {t: 'idle'}
  | {t: 'level'; level: number; panel: Panel; fresh: Kind[]; firstGauge: boolean; introMs: number}
  | {t: 'order'; text: string; ms: number}
  | {t: 'result'; outcome: 'done' | 'missed' | 'void'}
  | {t: 'nice'; control: string}
  | {t: 'status'; hull: number; progress: number; goal: number; gauge: number | null}
  | {t: 'report'; report: Report}
  | {t: 'waiting'; count: number}

/** Player → host. */
export type Up =
  | {t: 'here'}
  | {t: 'act'; control: string; value: string}
  | {t: 'nudge'; gauge: string; up: boolean}
  | {t: 'ready'}
