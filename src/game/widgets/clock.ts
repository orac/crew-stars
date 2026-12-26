import {arc, bearingOf, distance, pointAt, turnBetween, wrap} from '../geometry.ts'
import {tick} from '../sound.ts'
import {canvas, drag, draw, set} from './parts.ts'
import {control, fixed} from './widget.ts'

/** Minutes between one time and the next that can be set. */
const INTERVAL = 5
const PER_HOUR = 60 / INTERVAL

/** Every five minutes round the clock, from 12:00 to 11:55. */
const TIMES = Array.from({length: 12 * PER_HOUR}, (_, i) =>
  `${Math.floor(i / PER_HOUR) || 12}:${`${(i % PER_HOUR) * INTERVAL}`.padStart(2, '0')}`)

type Hand = 'hour' | 'minute'

export const clock = control({
  label: 'Clock', level: 2, size: 'block', seconds: 19, stateful: true, gradual: true,
  hint: 'Drag each hand by its red bead.',
  options: fixed(...TIMES),
  order: (name, value) => `Set the ${name} to ${value}`,

  mount(root, {state}, emit) {
    const CENTRE = {x: 50, y: 50}
    const {x: CX, y: CY} = CENTRE
    /** Degrees that the hour hand turns in an hour, and the minute hand in a minute. */
    const [HOUR, MINUTE] = [360 / 12, 360 / 60]
    const svg = canvas(root, 100, 100)
    draw(svg, 'circle', {cx: 51, cy: 52, r: 48, fill: '#000', opacity: 0.4})
    draw(svg, 'circle', {cx: CX, cy: CY, r: 48.5, fill: 'url(#brass)', class: 'edge'})
    draw(svg, 'circle', {cx: CX, cy: CY, r: 43.5, fill: '#efe7cf', class: 'edge'})
    for (let i = 0; i < 60; i++) {
      const onHour = i % 5 === 0
      draw(svg, 'path', {
        d: `M${CX} 7.5V${onHour ? 11.5 : 9.5}`, class: onHour ? 'hour-mark' : 'minute-mark',
        transform: `rotate(${MINUTE * i} ${CX} ${CY})`
      })
    }
    for (let hour = 1; hour <= 12; hour++) {
      const angle = (hour * Math.PI) / 6
      draw(svg, 'text', {
        x: CX + 32.5 * Math.sin(angle), y: CY - 32.5 * Math.cos(angle) + 3.6, class: 'engraved middle clock-number'
      }, `${hour}`)
    }

    // A red bead on the end of each hand says that it's for dragging.
    const LENGTHS = {hour: 21, minute: 39}
    const hand = (name: Hand, width: number, bead: number) => {
      const group = draw(svg, 'g', {class: `${name}-hand`})
      const end = CY - LENGTHS[name]
      draw(group, 'path', {
        d: `M${CX - width} 57L${CX - width / 2} ${end}H${CX + width / 2}L${CX + width} 57Z`, fill: '#1b1b1d'
      })
      draw(group, 'circle', {cx: CX, cy: end, r: bead, fill: 'url(#redball)', class: 'edge'})
      return group
    }
    const hands = {hour: hand('hour', 3, 5.5), minute: hand('minute', 2, 4.5)}
    draw(svg, 'circle', {cx: CX, cy: CY, r: 4.5, fill: 'url(#brass)', class: 'edge'})

    const at = TIMES.indexOf(state)
    let hour = Math.floor(at / PER_HOUR)
    let minute = (at % PER_HOUR) * INTERVAL
    /** The hour hand creeps along between hours, as it should. */
    const angles = () => ({hour: HOUR * hour + (minute * HOUR) / 60, minute: MINUTE * minute})
    const show = () => {
      const {hour, minute} = angles()
      set(hands.hour, {transform: `rotate(${hour} ${CX} ${CY})`})
      set(hands.minute, {transform: `rotate(${minute} ${CX} ${CY})`})
    }
    show()

    let held: Hand = 'minute'
    let grip = 0
    drag(svg, {
      down: point => {
        const out = distance(point, CENTRE)
        const off = (name: Hand) =>
          distance(point, pointAt(CENTRE, Math.min(out, LENGTHS[name]), angles()[name]))
        const [toHour, toMinute] = [off('hour'), off('minute')]
        // Where they overlap, the inner part is the hour hand's.
        const overlap = Math.abs(toHour - toMinute) < 3
        held = (overlap ? out < 29 : toHour < toMinute) ? 'hour' : 'minute'
        grip = turnBetween(angles()[held], bearingOf(point, CENTRE))
      },
      // Each hand moves only what it stands for: taking the minutes past twelve
      // o'clock doesn't undo an hour that has already been set.
      move: point => {
        const angle = bearingOf(point, CENTRE) - grip
        const before = `${hour}:${minute}`
        if (held === 'hour') hour = wrap(Math.round((angle - (minute * HOUR) / 60) / HOUR), 12)
        else minute = wrap(Math.round(angle / (MINUTE * INTERVAL)), PER_HOUR) * INTERVAL
        if (`${hour}:${minute}` === before) return
        tick()
        show()
      },
      up: () => emit(TIMES[hour * PER_HOUR + minute / INTERVAL])
    })
    return {
      *demo(goal) {
        const [toHour, toMinute] = goal.split(':').map(Number)
        for (const [name, to] of [['hour', HOUR * toHour], ['minute', MINUTE * toMinute]] as const) {
          const from = angles()[name]
          // The hour hand is already partway to the next hour.
          const end = name === 'hour' ? to + (from % HOUR) : to
          yield {on: svg, path: arc(CENTRE, LENGTHS[name], from, from + turnBetween(from, end))}
        }
      }
    }
  }
})
