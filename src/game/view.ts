import {KINDS} from './kinds.ts'
import type {Down, News, Report, Up} from './protocol.ts'
import {clunk, failure, klaxon, success} from './sound.ts'
import {mountKey, mountValve, WIDGETS} from './widgets.ts'

const NEWS: Record<News, string> = {
  gauges:
    'New: gauges. One of you sees the needle, another has the buttons that move it. Centred, it speeds up your escape. Out of the green, you go backwards.',
  valves: 'New: valves. Some gauges are now worked by turning a wheel.',
  keys: 'New: launch keys. When two of you are given keys, turn them at exactly the same moment.'
}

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
  const keySlot = el('div', 'key')
  const order = el(
    'div', 'order',
    el('div', 'screen', orderText), keySlot, el('div', 'timer', orderTimer)
  )
  order.setAttribute('aria-live', 'assertive')
  const instruments = el('div', 'instruments')
  const panel = el('div', 'panel')
  const lost = el('p', 'lost', 'Lost contact with the captain’s phone…')
  lost.hidden = true
  const overlay = el('div', 'overlay')
  const beacon = el('div', 'beacon')
  root.replaceChildren(
    el(
      'header', '',
      el('div', 'bar hull', el('span', '', 'Hull'), el('div', 'track', hullBar)),
      el('div', 'bar progress', el('span', '', 'Escape'), el('div', 'track', progressBar)),
      quit
    ),
    order, instruments, panel, lost, beacon, overlay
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
    keySlot.replaceChildren()
    order.classList.remove('keyed')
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
    const {level, panel: layout, fresh, news, introMs} = message
    mounted.abort()
    mounted = new AbortController()
    const {signal} = mounted
    setOrder('Stand by…')
    order.classList.remove('good', 'bad')

    cells = new Map()
    panel.style.gridTemplateRows = `repeat(${layout.rows}, minmax(0, 1fr))`
    panel.replaceChildren(
      ...layout.controls.map(control => {
        const {wide, tall, hint} = KINDS[control.kind]
        const body = el('div', 'body')
        const cell = el(
          'section',
          `cell ${control.kind}-cell${wide ? ' wide' : ''}${tall && layout.rows > 2 ? ' tall' : ''}`,
          el('h3', '', control.name),
          body,
          el('small', '', hint)
        )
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
    beacon.classList.remove('on')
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
      const middle = (gauge.low + gauge.high) / 2
      let lastAlarm = 0
      showGauge = value => {
        needle.style.left = percent(value)
        const low = value < gauge.low
        const danger = low || value > gauge.high
        const centred = Math.abs(value - middle) < (gauge.high - gauge.low) / 6
        box.classList.toggle('danger', danger)
        beacon.classList.toggle('on', danger)
        advice.textContent = danger
          ? `Too ${low ? 'low' : 'high'}! Shout ${low ? 'UP' : 'DOWN'}!`
          : centred ? 'Full boost' : 'Boost'
        if (!danger) return
        // The further out it goes, the more insistent the klaxon.
        const urgency = Math.min(1, (low ? gauge.low - value : value - gauge.high) * 3)
        if (performance.now() - lastAlarm > 800 - 450 * urgency) {
          lastAlarm = performance.now()
          klaxon(urgency)
          navigator.vibrate?.(120)
        }
      }
      needle.style.left = percent(middle)
      advice.textContent = 'Stand by'
    }
    if (nudger) {
      const nudge = (amount: number) => send({t: 'nudge', gauge: nudger.id, amount})
      const button = (label: string, amount: number) => {
        const element = el('button', 'cap amber', label)
        element.type = 'button'
        const press = () => {
          clunk()
          nudge(amount)
        }
        element.addEventListener('pointerdown', press)
        element.addEventListener('click', event => event.detail === 0 && press())
        return element
      }
      if (nudger.valve) {
        const wheel = el('div', 'wheel')
        mountValve(wheel, nudge)
        instruments.append(
          el(
            'section', 'nudger valve',
            el('span', 'sign', el('b', '', '−'), '↺ Down'),
            wheel,
            el('span', 'sign', el('b', '', '+'), '↻ Up'),
            el('h3', '', nudger.name)
          )
        )
      } else {
        instruments.append(
          el('section', 'nudger', button('▼ Down', -0.07), el('h3', '', nudger.name), button('▲ Up', 0.07))
        )
      }
    }

    const tips = el('ul')
    if (level === 1) {
      tips.append(
        el('li', '', 'Shout the order at the top of your screen. Someone here has that control.'),
        el('li', '', 'Listen out for the names on your own panel.')
      )
    } else {
      for (const kind of fresh) {
        const {label, hint} = KINDS[kind]
        tips.append(el('li', '', `New: ${label}${hint && ` (${hint})`}`))
      }
    }
    for (const item of news) tips.append(el('li', '', NEWS[item]))
    if (!tips.children.length) tips.append(el('li', '', 'Same again, but faster.'))
    overlay.replaceChildren(el('h2', '', `Sector ${level}`), tips)
    overlay.hidden = false
    readyButton = null
    clearTimeout(introTimer)
    introTimer = window.setTimeout(() => (overlay.hidden = true), introMs)
  }

  const showReport = ({cleared, level, awards}: Report) => {
    mounted.abort()
    showGauge = null
    beacon.classList.remove('on')
    clearTimeout(introTimer)

    const button = el('button', 'cap amber', cleared ? 'Ready for the next sector' : 'Back to the room')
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
        ? awards.length ? 'The following crew members are hereby cited:' : 'No citations this time. Everyone was suspiciously adequate.'
        : level === 1 ? 'You didn’t make it out of sector 1.' : `You made it to sector ${level}.`),
      ...awards.map(({title, who, why}) =>
        el('section', 'award', el('h3', '', title), el('strong', '', who), el('p', '', why))
      ),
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
      } else if (message.t === 'key') {
        order.classList.remove('good', 'bad')
        setOrder(`Turn your launch key together with ${message.partner}!`, message.ms)
        order.classList.add('keyed')
        mountKey(keySlot, () => send({t: 'key'}))
        klaxon(0)
      } else if (message.t === 'desync') {
        orderText.textContent = 'Not together! Count down, then turn again.'
        flash(order, 'bad')
        failure()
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
        progressBar.classList.toggle('low', message.boost < 0)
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
