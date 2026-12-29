// What everything that players operate has in common. Each has a file of its own
// beside this one, and is listed in index.ts. The host needs their rules, and
// runs in Node in the tests, so those files must load without a DOM: touch
// `document` and `window` only inside functions.
import type {Stage} from '../../gfx/stage.ts'
import type {Point} from '../geometry.ts'
import {createIcons, type Icons} from '../icons.ts'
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
  /**
   * Draws it in `root`. `signal` is aborted when it stops working. Anything in
   * 3D goes on the `stage`, over one of its drawings.
   */
  mount: (
    root: HTMLElement, setup: Setup, emit: (action: Action) => void, signal: AbortSignal, stage: Stage
  ) => Mounted<Goal>
  /** Draws up a drill for someone new to it. `partner` is who they do it with, for one that takes two. */
  lesson: (random: Random, partner?: string) => Lesson
}

/** All that the drill screen needs. It never asks what kind of thing it is teaching. */
export type Lesson = {
  label: string
  /** What to do, one after another. */
  orders: string[]
  hint?: string
  /** `done` is for each time they've managed an order. If it returns true, there's to be no more. */
  mount: (
    root: HTMLElement, done: () => boolean | void, signal: AbortSignal, stage: Stage
  ) => {demo: () => Iterable<Stroke>}
}

// ---- Controls, which are dealt to panels and given orders. ----

/**
 * How much of a panel it takes: half a row, a whole row, or two rows where there
 * are three. Or none of it, as it goes down both sides instead.
 */
export type Size = 'half' | 'row' | 'block' | 'sides'

/** What one control was dealt, apart from its name. */
export type Deal = {
  /** The values this particular control offers. */
  options: string[]
  /** For codes, how many digits it takes; otherwise 0. */
  digits: number
  /** Current setting; empty for controls that don't hold one. */
  state: string
  /** From 0 to 1, for a kind that comes in several colours. It means nothing, but stays the same if it's drawn again. */
  look: number
}

/** What orders a kind of control can give rise to, how long they get, and when it first appears. */
export type Rules = {
  /** What the one in its drill is called. */
  label: string
  /** For its drill, if there's more to it than meets the eye. */
  hint?: string
  /** What they're all called, if orders don't use a name. Otherwise each gets a silly one. */
  name?: string
  /** The earliest level at which anyone can be given it. Each player then meets one new thing a level. */
  level: number
  /** One that each player should have met first. */
  after?: Kind
  /** One so like it that the drill for either does for both. Each names the other. */
  twin?: Kind
  size: Size
  /** Too fiddly for a panel with fewer rows than this. */
  minRows?: number
  /** Seconds allowed for an order, before scaling by level. */
  seconds: number
  /**
   * For codes: how many digits, and the extra time each one past the fewest gets.
   * `practice` is how many levels the player has had one on before.
   */
  digits?: (practice: number) => number
  secondsPerDigit?: number
  /** Stays where it's put, so an order must ask for a change. */
  stateful?: boolean
  /** For a stateful one, the option it's always dealt at. Otherwise that's random. */
  start?: string
  /**
   * For one that remembers more than the last thing done to it: what doing
   * `value` makes its state, or null if it can't be done. It starts out empty.
   */
  change?: (state: string, value: string) => string | null
  /** Seconds after it's been worked before it's fit to be asked for again. */
  recovery?: number
  /** Can only get to the right setting by way of wrong ones (one hand of a clock, then the other), so they aren't mistakes. */
  gradual?: boolean
  /** For one that's done a step at a time, and reports each as it's done: the steps of an order for `value`, all different. Any other step is a mistake. */
  steps?: (value: string) => string[]
  /** Draws up a control's options: see `Deal`. */
  options: (random: Random, practice: number, icons: Icons) => string[]
  /** Picks a value to ask for; defaults to any option. */
  target?: (random: Random, deal: Deal) => string
  /** For one with more than a single thing to learn: all that its drill asks for, in turn, given the first. */
  drill?: (value: string) => string[]
  order: (name: string, value: string) => string
}

/** A kind of control. `preview` is for the one in a drill, which can explain itself more: it's the value asked for. */
export interface ControlWidget extends Rules, Widget<Deal & {name: string; preview?: string}, string> {}

/** Makes a kind of control from its rules and its `mount`. Its drill follows from those. */
export const control = (spec: Rules & Pick<ControlWidget, 'mount'>): ControlWidget => ({
  ...spec,
  lesson(random) {
    const dealt = deal(spec, 0, random)
    const goal = ask(spec, dealt, random)
    const goals = spec.drill?.(goal) ?? [goal]
    return {
      label: spec.label,
      orders: goals.map(value => spec.order(spec.label, value)),
      hint: spec.hint,
      mount(root, done, signal, stage) {
        let current = 0
        let progress = unstarted
        const mounted = spec.mount(root, {...dealt, name: spec.label, preview: goal}, value => {
          const steps = stepsFor(spec, goals[current])
          progress = follow(steps, progress, value)
          if (progress.reached < steps.length) return
          progress = unstarted
          // Back to the start for a shared drill, which may have to be done again.
          current = (current + 1) % goals.length
          done()
        }, signal, stage)
        return {
          *demo() {
            for (const value of goals) yield* mounted.demo(value)
          }
        }
      }
    }
  }
})

/** For a control that always offers the same options. */
export const fixed = (...options: string[]) => () => options

/** `icons` is shared by everything in a level, so that no two are given the same picture. */
export const deal = (rules: Rules, practice: number, random: Random, icons = createIcons(random)): Deal => {
  const options = rules.options(random, practice, icons)
  const state = rules.stateful ? rules.start ?? pick(options, random) : ''
  return {options, digits: rules.digits?.(practice) ?? 0, state, look: random()}
}

/** A value to ask a control for: never the one it's already at. */
export const ask = ({stateful, target}: Rules, dealt: Deal, random: Random) =>
  target
    ? target(random, dealt)
    : pick(dealt.options.filter(option => !stateful || option !== dealt.state), random)

/** What has to be done, in order, to carry out an order. For most controls it's just the one thing. */
export const stepsFor = ({steps}: Rules, value: string) => steps?.(value) ?? [value]

/** How many of an order's steps have been done, and whether the last thing done was a mistake instead. */
export type Progress = {reached: number; slipped: boolean}
export const unstarted: Progress = {reached: 0, slipped: false}

/** How it's going once `step` has been done. A slip means starting again. If it was the first step, done at the wrong time, it can be that start or they can do it afresh, as nobody can tell which they have in mind until the next one. */
export const follow = (steps: string[], {reached, slipped}: Progress, step: string): Progress =>
  step === steps[reached] ? {reached: reached + 1, slipped: false}
  : step === steps[0] ? {reached: 1, slipped: !slipped}
  : {reached: 0, slipped: true}

/** How long everyone's codes are to begin with. */
export const FEWEST_DIGITS = 3

/** Seconds allowed for an order, before scaling by level. */
export const secondsFor = ({seconds, secondsPerDigit = 0}: Rules, digits: number) =>
  seconds + secondsPerDigit * Math.max(0, digits - FEWEST_DIGITS)

export const fits = ({minRows = 0}: Rules, rows: number) => rows >= minRows

/** How many of a panel's half-row cells it takes. */
export const cellsFor = ({size}: Rules, rows: number) =>
  size === 'sides' ? 0 : size === 'half' ? 1 : size === 'block' && rows > 2 ? 4 : 2
