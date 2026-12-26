// What everything that players operate has in common. Each has a file of its own
// beside this one, and is listed in index.ts. The host needs their rules, and
// runs in Node in the tests, so those files must load without a DOM: touch
// `document` and `window` only inside functions.
import type {Point} from '../geometry.ts'
import {pick, type Random} from '../random.ts'
import type {Kind} from './index.ts'

/** What a demonstrating finger does. `on` is the drawing whose coordinates the path is in. */
export type Stroke = {press: Element} | {path: (Point & {hold?: number})[]; on: SVGSVGElement}

/** One that's on the screen. */
export type Mounted<Goal> = {
  /**
   * The strokes that would achieve `goal`, from however it's set now. Each is
   * played before the next is asked for, so a generator sees what it did.
   */
  demo: (goal: Goal) => Iterable<Stroke>
}

/** Anything that players operate. */
export interface Widget<Setup, Action, Goal = Action> {
  /** Draws it in `root`. `signal` is aborted when it's taken away. */
  mount: (
    root: HTMLElement, setup: Setup, emit: (action: Action) => void, signal: AbortSignal
  ) => Mounted<Goal>
  /** Draws up a drill for someone new to it. */
  lesson: (random: Random) => Lesson
}

/** All that the drill screen needs. It never asks what kind of thing it is teaching. */
export type Lesson = {
  label: string
  order: string
  hint?: string
  /** `done` is for when they've managed it. If it returns true, there's to be no more. */
  mount: (root: HTMLElement, done: () => boolean | void, signal: AbortSignal) => {demo: () => Iterable<Stroke>}
}

// ---- Controls, which are dealt to panels and given orders. ----

/** How much of a panel it takes: half a row, a whole row, or two rows where there are three. */
export type Size = 'half' | 'row' | 'block'

/** What one control was dealt, apart from its name. */
export type Deal = {
  /** The values this particular control offers. */
  options: string[]
  /** For codes, how many digits it takes; otherwise 0. */
  digits: number
  /** Current setting; empty for controls that don't hold one. */
  state: string
}

/** What orders a kind of control can give rise to, how long they get, and when it first appears. */
export type Rules = {
  /** What the one in its drill is called. */
  label: string
  /** The earliest level at which anyone can be given it. Each player then meets one new thing a level. */
  level: number
  /** One that each player should have met first. */
  after?: Kind
  size: Size
  /** Too fiddly for a panel with fewer rows than this. */
  minRows?: number
  /** Seconds allowed for an order, before scaling by level. */
  seconds: number
  /**
   * For codes: how many digits, and the extra time each one past the fewest gets.
   * `practice` is how many levels ago the player learnt it.
   */
  digits?: (practice: number) => number
  secondsPerDigit?: number
  /** Stays where it's put, so an order must ask for a change. */
  stateful?: boolean
  /** Reports steps along the way (1 pump, 2 pumps…), so extras aren't mistakes. */
  gradual?: boolean
  /** Draws up a control's options: see `Deal`. */
  options: (random: Random, practice: number) => string[]
  /** Picks a value to ask for; defaults to any option. */
  target?: (random: Random, digits: number) => string
  order: (name: string, value: string) => string
}

/** A kind of control. `preview` is for the one in a drill, which can explain itself more. */
export interface ControlWidget extends Rules, Widget<Deal & {preview?: boolean}, string> {}

/** Makes a kind of control from its rules and its `mount`. Its drill follows from those. */
export const control = (spec: Rules & Pick<ControlWidget, 'mount'>): ControlWidget => ({
  ...spec,
  lesson(random) {
    const dealt = deal(spec, 0, random)
    const goal = ask(spec, dealt, random)
    return {
      label: spec.label,
      order: spec.order(spec.label, goal),
      mount(root, done, signal) {
        const mounted = spec.mount(
          root, {...dealt, preview: true}, value => value === goal && done(), signal)
        return {demo: () => mounted.demo(goal)}
      }
    }
  }
})

/** For a control that always offers the same options. */
export const fixed = (...options: string[]) => () => options

export const deal = (rules: Rules, practice: number, random: Random): Deal => {
  const options = rules.options(random, practice)
  return {options, digits: rules.digits?.(practice) ?? 0, state: rules.stateful ? pick(options, random) : ''}
}

/** A value to ask a control for: never the one it's already at. */
export const ask = ({stateful, target}: Rules, {options, digits, state}: Deal, random: Random) =>
  target
    ? target(random, digits)
    : pick(options.filter(option => !stateful || option !== state), random)

/** How long everyone's codes are to begin with. */
export const FEWEST_DIGITS = 3

/** Seconds allowed for an order, before scaling by level. */
export const secondsFor = ({seconds, secondsPerDigit = 0}: Rules, digits: number) =>
  seconds + secondsPerDigit * Math.max(0, digits - FEWEST_DIGITS)

export const fits = ({minRows = 0}: Rules, rows: number) => rows >= minRows

/** How many of a panel's half-row cells it takes. */
export const cellsFor = ({size}: Rules, rows: number) =>
  size === 'half' ? 1 : size === 'block' && rows > 2 ? 4 : 2
