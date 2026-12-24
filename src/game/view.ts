import {depthOf} from './depths.ts'
import {KINDS, pick, type Feature, type Topic} from './kinds.ts'
import type {Down, GaugeInfo, NudgerInfo, Report, Up} from './protocol.ts'
import {clunk, failure, klaxon, success} from './sound.ts'
import {mountKey, mountValve, WIDGETS} from './widgets.ts'

type Lesson = {label: string; order: string; hint: string}
const FEATURES: Record<Feature, Lesson> = {
  gauges: {
    label: 'Gauge',
    order: 'Get the needle to the middle',
    hint: 'In a dive, one of you sees the needle and someone else has its buttons. In the middle, you sink faster. Out of the green, you float back up.'
  },
  valves: {
    label: 'Valve',
    order: 'Get the needle to the middle',
    hint: 'Some gauges have a wheel instead of buttons. Clockwise is up.'
  },
  keys: {
    label: 'Dive Key',
    order: 'Turn your key',
    hint: 'When two of you are given keys, turn them at exactly the same moment. Counting down helps.'
  }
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

/** A gauge, and a function that moves its needle. */
const createGauge = ({name, low, high}: GaugeInfo) => {
  const needle = el('b')
  const zone = el('i')
  zone.style.left = percent(low)
  zone.style.width = percent(high - low)
  const advice = el('span')
  const element = el('section', 'gauge', el('h3', '', name, advice), el('div', 'scale', zone, needle))
  const middle = (low + high) / 2
  return {
    element,
    middle,
    show(value: number) {
      needle.style.left = percent(value)
      const tooLow = value < low
      const danger = tooLow || value > high
      const centred = Math.abs(value - middle) < (high - low) / 6
      element.classList.toggle('danger', danger)
      advice.textContent = danger
        ? `Too ${tooLow ? 'low' : 'high'}! Shout ${tooLow ? 'UP' : 'DOWN'}!`
        : centred ? 'Full boost' : 'Boost'
      // The further out it goes, the more urgent it gets.
      const urgency = Math.min(1, (tooLow ? low - value : value - high) * 3)
      return {danger, centred, urgency}
    },
    standBy() {
      needle.style.left = percent(middle)
      advice.textContent = 'Stand by'
    }
  }
}

/** What moves somebody else's gauge: two buttons, or a wheel. */
const createNudger = ({name, valve}: Omit<NudgerInfo, 'id'>, nudge: (amount: number) => void) => {
  if (valve) {
    const wheel = el('div', 'wheel')
    mountValve(wheel, nudge)
    return el(
      'section', 'nudger valve',
      el('span', 'sign', el('b', '', '−'), '↺ Down'),
      wheel,
      el('span', 'sign', el('b', '', '+'), '↻ Up'),
      el('h3', '', name)
    )
  }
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
  return el('section', 'nudger', button('▼ Down', -0.07), el('h3', '', name), button('▲ Up', 0.07))
}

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
  const lost = el('p', 'lost', 'Lost contact with the helm. Hold on…')
  lost.hidden = true
  const notice = el('p', 'lost notice')
  notice.hidden = true
  const overlay = el('div', 'overlay')
  const beacon = el('div', 'beacon')
  root.replaceChildren(
    el(
      'header', '',
      el('div', 'bar hull', el('span', '', 'Hull'), el('div', 'track', hullBar)),
      el('div', 'bar progress', el('span', '', 'Dive'), el('div', 'track', progressBar)),
      quit
    ),
    order, instruments, panel, lost, notice, beacon, overlay
  )

  let cells = new Map<string, HTMLElement>()
  let mounted = new AbortController()
  let showGauge: ((value: number) => void) | null = null
  let overlayTimer = 0
  let noticeTimer = 0
  let drill = new AbortController()
  let level = 1
  /** Where to say how many others we're waiting for, once we are. */
  let waiting: HTMLElement | null = null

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
    const {panel: layout, drills} = message
    level = message.level
    mounted.abort()
    mounted = new AbortController()
    const {signal} = mounted
    setOrder('Stand by…')
    order.classList.remove('good', 'bad')

    cells = new Map()
    panel.style.gridTemplateRows = `repeat(${layout.rows}, minmax(0, 1fr))`
    panel.replaceChildren(
      ...layout.controls.map(control => {
        const {wide, tall} = KINDS[control.kind]
        const body = el('div', 'body')
        const cell = el(
          'section',
          `cell ${control.kind}-cell${wide ? ' wide' : ''}${tall && layout.rows > 2 ? ' tall' : ''}`,
          el('h3', '', control.name),
          body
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
      const {element, show, standBy} = createGauge(gauge)
      instruments.append(element)
      standBy()
      let lastAlarm = 0
      showGauge = value => {
        const {danger, urgency} = show(value)
        beacon.classList.toggle('on', danger)
        if (danger && performance.now() - lastAlarm > 800 - 450 * urgency) {
          lastAlarm = performance.now()
          klaxon(urgency)
          navigator.vibrate?.(120)
        }
      }
    }
    if (nudger) {
      instruments.append(
        createNudger(nudger, amount => send({t: 'nudge', gauge: nudger.id, amount}))
      )
    }

    runDrills(drills)
  }

  const openOverlay = (className: string, ...children: Node[]) => {
    clearTimeout(overlayTimer)
    drill.abort()
    waiting = null
    overlay.className = `overlay ${className}`
    overlay.replaceChildren(...children)
    overlay.scrollTop = 0
    overlay.hidden = false
  }

  /** Has the player try each new thing for real before the level begins. */
  const runDrills = (topics: Topic[], done = 0) => {
    const heading = el('h2', '', `Next: ${depthOf(level).name}`)
    if (done === topics.length) {
      const text = el('p', 'waiting', 'Waiting for the others…')
      openOverlay('', heading, text)
      waiting = text
      if (topics.length) send({t: 'drilled', level})
      return
    }

    const topic = topics[done]
    const body = el('div', 'body')
    const cell = el('section', `cell ${topic}-cell`)
    let finished = false
    const finish = () => {
      if (finished) return
      finished = true
      flash(cell, 'good')
      success()
      praise.textContent = 'Got it!'
      overlayTimer = window.setTimeout(() => runDrills(topics, done + 1), 900)
    }
    const present = ({label, order, hint}: Lesson) => {
      cell.append(el('h3', '', label), body)
      praise.textContent = order
      openOverlay(
        'drill',
        heading,
        el('p', 'count', topics.length > 1 ? `Something new: ${done + 1} of ${topics.length}` : 'Something new'),
        el('div', 'screen', praise),
        cell,
        el('p', 'hint', hint)
      )
      drill = new AbortController()
    }
    const praise = el('p')

    if (topic === 'keys') {
      present(FEATURES[topic])
      mountKey(body, finish)
    } else if (topic === 'gauges' || topic === 'valves') {
      present(FEATURES[topic])
      const gauge = createGauge({id: '', name: 'Squid Proximity', low: 0.35, high: 0.75})
      let value = 0.12
      gauge.show(value)
      const nudger = createNudger({name: 'Squid Proximity', valve: topic === 'valves'}, amount => {
        if (finished) return
        value = Math.min(1, Math.max(0, value + amount))
        if (gauge.show(value).centred) finish()
      })
      body.append(gauge.element, nudger)
    } else {
      const {label, hint, order, options: makeOptions, target, stateful, digits: count} = KINDS[topic]
      const random = Math.random
      const options = makeOptions(random)
      const digits = count?.(level) ?? 0
      const state = stateful ? pick(options, random) : ''
      const goal = target
        ? target(random, digits)
        : pick(options.filter(option => option !== state), random)
      present({label, hint, order: order(label, goal)})
      WIDGETS[topic](
        body,
        {options, digits, state},
        value => value === goal && finish(),
        drill.signal
      )
    }
  }

  const showIntro = (introMs: number) => {
    const {name, metres, note} = depthOf(level)
    const tips = el('ul')
    if (level === 1) {
      tips.append(
        el('li', '', 'Shout the order at the top of your screen. Someone here has that control.'),
        el('li', '', 'Listen out for the names on your own panel.')
      )
    }
    openOverlay('intro', el('h2', '', name), el('p', 'count', metres), el('p', 'note', note), tips)
    overlayTimer = window.setTimeout(() => (overlay.hidden = true), introMs)
  }

  const showReport = ({cleared, level: reached, awards}: Report) => {
    mounted.abort()
    showGauge = null
    beacon.classList.remove('on')
    const button = el('button', 'cap amber', cleared ? 'Dive deeper' : 'Back to the room')
    button.type = 'button'
    button.addEventListener('click', () => {
      if (!cleared) return onClose()
      button.disabled = true
      button.textContent = 'Waiting for the others…'
      waiting = button
      send({t: 'ready'})
    })

    const {name} = depthOf(reached)
    openOverlay(
      '',
      el('h2', '', cleared ? `Safely past ${name}!` : 'Your submarine is now a reef'),
      el('p', '', cleared
        ? awards.length ? 'The following crew members are hereby cited:' : 'No citations this time. Everyone was suspiciously adequate.'
        : `You made it to ${name}${reached === 1 ? ', which is barely wet' : ''}.`),
      ...awards.map(({title, who, why}) =>
        el('section', 'award', el('h3', '', title), el('strong', '', who), el('p', '', why))
      ),
      button,
      el('p', 'muted', `Room code: ${code}`)
    )
    cleared ? success() : failure()
  }

  return {
    show(message: Down) {
      if (message.t === 'level') showLevel(message)
      else if (message.t === 'dive') showIntro(message.introMs)
      else if (message.t === 'order') {
        order.classList.remove('good', 'bad')
        setOrder(message.text, message.ms)
      } else if (message.t === 'key') {
        order.classList.remove('good', 'bad')
        setOrder(`Turn your dive key together with ${message.partner}!`, message.ms)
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
      else if (message.t === 'waiting' && waiting && message.count) {
        waiting.textContent = `Waiting for ${message.count} more…`
      }
    },
    setLost(isLost: boolean) {
      lost.hidden = !isLost
    },
    notify(text: string) {
      notice.textContent = text
      notice.hidden = false
      clearTimeout(noticeTimer)
      noticeTimer = window.setTimeout(() => (notice.hidden = true), 3000)
    },
    destroy() {
      clearTimeout(noticeTimer)
      mounted.abort()
      drill.abort()
      clearTimeout(overlayTimer)
      root.replaceChildren()
    }
  }
}

export type View = ReturnType<typeof createView>
