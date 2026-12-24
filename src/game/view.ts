import {KINDS} from './kinds.ts'
import type {Down, Report, Up} from './protocol.ts'
import {alarm, failure, success, tick} from './sound.ts'
import {consistentlyFast, consistentlyMissed, worstFirst, type ActionStat} from './stats.ts'
import {WIDGETS} from './widgets.ts'

const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
) => {
  const element = document.createElement(tag)
  element.className = className
  element.append(...children)
  return element
}

const percent = (share: number) => `${Math.round(share * 100)}%`

/** Everything a player sees during a game. */
export const createView = (
  root: HTMLElement,
  code: string,
  send: (message: Up) => void,
  /** Back to the room, after the game is over. */
  onClose: () => void,
  /** Leaving part-way through. */
  onQuit: () => void
) => {
  const hullBar = el('i')
  const progressBar = el('i')
  const quit = el('button', 'quit', '✕')
  quit.type = 'button'
  quit.setAttribute('aria-label', 'Leave the game')
  quit.addEventListener('click', onQuit)
  const orderText = el('p')
  const orderTimer = el('i')
  const order = el('div', 'order', orderText, el('div', 'timer', orderTimer))
  order.setAttribute('aria-live', 'assertive')
  const instruments = el('div', 'instruments')
  const panel = el('div', 'panel')
  const lost = el('p', 'lost', 'Lost contact with the captain’s phone…')
  lost.hidden = true
  const overlay = el('div', 'overlay')
  root.replaceChildren(
    el(
      'header', '',
      el('div', 'bar hull', el('span', '', 'Hull'), el('div', 'track', hullBar)),
      el('div', 'bar progress', el('span', '', 'Escape'), el('div', 'track', progressBar)),
      quit
    ),
    order, instruments, panel, lost, overlay
  )

  let cells = new Map<string, HTMLElement>()
  let mounted = new AbortController()
  let showGauge: ((value: number) => void) | null = null
  let introTimer = 0
  let readyButton: HTMLButtonElement | null = null

  const flash = (element: HTMLElement, name: string) => {
    element.classList.remove('good', 'bad')
    void element.offsetWidth // Restarts the animation if it's already running.
    element.classList.add(name)
  }

  const setOrder = (text: string, ms = 0) => {
    orderText.textContent = text
    orderTimer.getAnimations().forEach(animation => animation.cancel())
    orderTimer.hidden = !ms
    if (ms) {
      orderTimer.animate([{transform: 'scaleX(1)'}, {transform: 'scaleX(0)'}], {
        duration: ms,
        fill: 'forwards'
      })
    }
  }

  const showLevel = (message: Extract<Down, {t: 'level'}>) => {
    const {level, panel: layout, fresh, firstGauge, introMs} = message
    mounted.abort()
    mounted = new AbortController()
    const {signal} = mounted
    setOrder('Stand by…')
    order.classList.remove('good', 'bad')

    cells = new Map()
    panel.style.gridTemplateRows = `repeat(${layout.rows}, minmax(0, 1fr))`
    panel.replaceChildren(
      ...layout.controls.map(control => {
        const {wide, hint} = KINDS[control.kind]
        const body = el('div', 'body')
        const cell = el(
          'section',
          `cell ${control.kind}-cell${wide ? ' wide' : ''}`,
          el('h3', '', control.name),
          body,
          el('small', '', hint)
        )
        if (control.kind === 'trace' && layout.rows > 2) cell.classList.add('tall')
        WIDGETS[control.kind](
          body,
          control,
          value => send({t: 'act', control: control.id, value}),
          signal
        )
        cells.set(control.id, cell)
        return cell
      })
    )

    instruments.replaceChildren()
    showGauge = null
    const {gauge, nudger} = layout
    if (gauge) {
      const needle = el('b')
      const zone = el('i')
      zone.style.left = percent(gauge.low)
      zone.style.width = percent(gauge.high - gauge.low)
      const advice = el('span')
      const box = el(
        'section', 'gauge',
        el('h3', '', gauge.name, advice),
        el('div', 'scale', zone, needle)
      )
      instruments.append(box)
      let lastAlarm = 0
      showGauge = value => {
        needle.style.left = percent(value)
        const low = value < gauge.low
        const danger = low || value > gauge.high
        box.classList.toggle('danger', danger)
        advice.textContent = danger ? (low ? 'Too low! Shout UP!' : 'Too high! Shout DOWN!') : 'OK'
        if (danger && performance.now() - lastAlarm > 1000) {
          lastAlarm = performance.now()
          alarm()
        }
      }
      showGauge((gauge.low + gauge.high) / 2)
    }
    if (nudger) {
      const nudge = (label: string, up: boolean) => {
        const button = el('button', '', label)
        button.type = 'button'
        const press = () => {
          tick()
          send({t: 'nudge', gauge: nudger.id, up})
        }
        button.addEventListener('pointerdown', press)
        button.addEventListener('click', event => event.detail === 0 && press())
        return button
      }
      instruments.append(
        el('section', 'nudger', nudge('▼ Down', false), el('h3', '', nudger.name), nudge('▲ Up', true))
      )
    }

    const tips = el('ul')
    if (level === 1) {
      tips.append(
        el('li', '', 'Shout the order at the top of your screen. Someone here has that control.'),
        el('li', '', 'Listen out for the names on your own panel.')
      )
    } else {
      for (const kind of fresh) {
        tips.append(el('li', '', `New: ${KINDS[kind].label.toLowerCase()} (${KINDS[kind].hint})`))
      }
    }
    if (firstGauge) {
      tips.append(
        el('li', '', 'New: gauges. One of you can see it, someone else has its Up and Down buttons.')
      )
    }
    if (!tips.children.length) tips.append(el('li', '', 'Same again, but faster.'))
    overlay.replaceChildren(el('h2', '', `Sector ${level}`), tips)
    overlay.hidden = false
    readyButton = null
    clearTimeout(introTimer)
    introTimer = window.setTimeout(() => (overlay.hidden = true), introMs)
  }

  const verdict = (title: string, stats: ActionStat[], describe: (stat: ActionStat) => string) =>
    stats.length
      ? [
          el('h3', '', title),
          el('ul', '', ...stats.slice(0, 3).map(stat => el('li', '', describe(stat))))
        ]
      : []

  const showReport = ({cleared, level, stats, gaugeSafe}: Report) => {
    mounted.abort()
    showGauge = null
    clearTimeout(introTimer)
    const fast = verdict('Consistently quick', consistentlyFast(stats), stat =>
      `${KINDS[stat.kind].label}: ${stat.done} out of ${stat.done}, ${stat.seconds.toFixed(1)} s on average`)
    const missed = verdict('Consistently missed', consistentlyMissed(stats), stat =>
      `${KINDS[stat.kind].label}: missed ${stat.missed} out of ${stat.done + stat.missed}`)
    const table = el(
      'table', '',
      el('thead', '', el('tr', '', ...['Action', 'Done', 'Missed', 'Avg. time'].map(t => el('th', '', t)))),
      el(
        'tbody', '',
        ...worstFirst(stats).map(({kind, done, missed, seconds}) =>
          el(
            'tr', '',
            ...[KINDS[kind].label, `${done}`, `${missed}`, done ? `${seconds.toFixed(1)} s` : '–'].map(
              text => el('td', '', text)
            )
          )
        )
      )
    )

    const button = el('button', '', cleared ? 'Ready for the next sector' : 'Back to the room')
    button.type = 'button'
    button.addEventListener('click', () => {
      if (!cleared) return onClose()
      button.disabled = true
      button.textContent = 'Waiting for the others…'
      send({t: 'ready'})
    })
    readyButton = cleared ? button : null

    overlay.replaceChildren(
      el('h2', '', cleared ? `Sector ${level} cleared!` : 'Your ship is now confetti'),
      el('p', '', cleared
        ? 'Here’s how the crew is doing so far.'
        : level === 1 ? 'You didn’t make it out of sector 1.' : `You cleared ${level - 1} sector${level === 2 ? '' : 's'}.`),
      ...fast,
      ...missed,
      ...(fast.length || missed.length ? [] : [el('p', '', 'No consistent habits yet, good or bad.')]),
      table,
      ...(gaugeSafe === null ? [] : [el('p', '', `Gauges in the safe zone: ${percent(gaugeSafe)} of the time`)]),
      button,
      el('p', 'muted', `Room code: ${code}`)
    )
    overlay.scrollTop = 0
    overlay.hidden = false
    cleared ? success() : failure()
  }

  return {
    show(message: Down) {
      if (message.t === 'level') showLevel(message)
      else if (message.t === 'order') {
        order.classList.remove('good', 'bad')
        setOrder(message.text, message.ms)
      } else if (message.t === 'result') {
        setOrder({done: 'Nice!', missed: 'Too slow!', void: 'Never mind…'}[message.outcome])
        if (message.outcome === 'done') {
          flash(order, 'good')
          success()
        } else if (message.outcome === 'missed') {
          flash(order, 'bad')
          failure()
          navigator.vibrate?.(200)
        }
      } else if (message.t === 'nice') {
        const cell = cells.get(message.control)
        if (cell) flash(cell, 'good')
      } else if (message.t === 'status') {
        hullBar.style.width = percent(message.hull / 100)
        hullBar.classList.toggle('low', message.hull < 35)
        progressBar.style.width = percent(message.progress / message.goal)
        if (message.gauge !== null) showGauge?.(message.gauge)
      } else if (message.t === 'report') showReport(message.report)
      else if (message.t === 'waiting' && readyButton?.disabled && message.count) {
        readyButton.textContent = `Waiting for ${message.count} more…`
      }
    },
    setLost(isLost: boolean) {
      lost.hidden = !isLost
    },
    destroy() {
      mounted.abort()
      clearTimeout(introTimer)
      root.replaceChildren()
    }
  }
}

export type View = ReturnType<typeof createView>
