// What all gauge styles have in common: the instrument that one player watches,
// and the drill, in which they get both it and what moves it.
import {clamp} from '../geometry.ts'
import type {Move} from '../protocol.ts'
import {isBest, middleOf, type Zone} from '../zone.ts'
import type {GaugeStyle} from './index.ts'
import {el} from './parts.ts'
import type {Widget} from './widget.ts'

export type NudgerSetup = {
  name: string
  /** Where one that stays put has been left, from 0 to 1. */
  at: number
}

/** A gauge style. Its `mount` draws the nudger, which moves somebody else's gauge. */
export interface GaugeWidget extends Widget<NudgerSetup, Move, void> {
  /** The earliest level. */
  level: number
  /** For its gauges to choose from. */
  names: string[]
  /** What to shout when the needle is too low, and too high. */
  advice: [low: string, high: string]
  /** Stays where it's put, so the host has to remember where that is. */
  stays?: boolean
  /** Draws its gauge's safe zone and needle. Returns what moves the needle. */
  face: (gauge: HTMLElement, zone: Zone) => (value: number) => void
}

const percent = (share: number) => `${Math.round(share * 100)}%`

/** The plain kind of gauge. */
const scale: GaugeWidget['face'] = (gauge, {low, high}) => {
  const needle = el('b')
  const zone = el('i')
  zone.style.left = percent(low)
  zone.style.width = percent(high - low)
  gauge.append(el('div', 'scale', zone, needle))
  return value => (needle.style.left = percent(value))
}

/** A gauge, and functions that move its needle. */
export const createGauge = (
  style: string,
  {advice: [under, over], face}: Pick<GaugeWidget, 'advice' | 'face'>,
  {name, low, high}: Zone & {name: string}
) => {
  const zone = {low, high}
  const advice = el('span')
  const element = el('section', `gauge ${style}`, el('h3', '', name, advice))
  const move = face(element, zone)
  return {
    element,
    show(value: number) {
      move(value)
      const tooLow = value < low
      const danger = tooLow || value > high
      const centred = isBest(zone, value)
      element.classList.toggle('danger', danger)
      advice.textContent = danger ? (tooLow ? under : over) : centred ? 'Full boost' : 'Boost'
      // The further out it goes, the more urgent it gets.
      const urgency = Math.min(1, (tooLow ? low - value : value - high) * 3)
      return {danger, centred, urgency}
    },
    standBy() {
      move(middleOf(zone))
      advice.textContent = 'Stand by'
    }
  }
}

/** What moves a gauge, in its own panel. */
export const createNudger = (
  widget: GaugeWidget, setup: NudgerSetup, emit: (move: Move) => void, signal: AbortSignal
) => {
  const element = el('section', 'nudger')
  const {demo} = widget.mount(element, setup, emit, signal)
  return {element, demo}
}

export const gaugeStyle = (
  spec: Omit<GaugeWidget, 'face' | 'lesson'> & Partial<Pick<GaugeWidget, 'face'>> & {
    /** Its own name in the registry. */
    style: GaugeStyle
    /** `mover` is what the other player has. */
    drill: {label: string; order?: string; name: string; mover: string}
  }
): GaugeWidget => {
  const {style, drill, face = scale, ...rest} = spec
  const widget: GaugeWidget = {
    ...rest,
    face,
    lesson: () => ({
      label: drill.label,
      order: drill.order ?? 'Get the needle to the middle',
      hint: `You have both halves for now. In the dive, one player has the gauge and somebody else has the ${drill.mover}, so shout!`,
      mount(root, done, signal) {
        const gauge = createGauge(style, widget, {name: drill.name, low: 0.35, high: 0.75})
        let value = 0.12
        let over = false
        gauge.show(value)
        const nudger = createNudger(widget, {name: drill.name, at: value}, move => {
          if (over) return
          value = clamp('to' in move ? move.to : value + move.by, 0, 1)
          if (gauge.show(value).centred) over = done() === true
        }, signal)
        root.append(gauge.element, nudger.element)
        return {demo: () => nudger.demo()}
      }
    })
  }
  return widget
}
