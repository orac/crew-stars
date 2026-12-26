import {demonstrate} from './demos.ts'
import {mountWreck} from './wreck.ts'
import {blueskyLink, summarise} from './share.ts'
import {depthOf} from './depths.ts'
import {GAUGE_TOPICS, KINDS, pick, type Feature, type GaugeStyle} from './kinds.ts'
import type {Down, GaugeInfo, NudgerInfo, Report, Up, Voyage} from './protocol.ts'
import {explosion, failure, groan, klaxon, success, tone} from './sound.ts'
import {mountHeading} from './heading.ts'
import {mountHelm, mountKey, mountThrottle, mountThumbwheel, mountValve, WIDGETS} from './widgets.ts'

type Lesson = {label: string; order: string; hint?: string}
const PAIRED = '👀 One sees it. 🖐 One moves it.'
const FEATURES: Record<Feature, Lesson> = {
  gauges: {
    label: 'Gauge',
    order: 'Get the needle to the middle',
    hint: PAIRED
  },
  helm: {
    label: 'Helm',
    order: 'Steer into the green',
    hint: PAIRED
  },
  throttle: {
    label: 'Throttle',
    order: 'Get the needle to the middle',
    hint: PAIRED
  },
  valves: {
    label: 'Valve',
    order: 'Get the needle to the middle',
    hint: PAIRED
  },
  keys: {
    label: 'Dive Key',
    order: 'Turn your key',
    hint: '🔑 3… 2… 1… 🔑 Both at once!'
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

/** What to shout when a gauge is too low, and too high. */
const ADVICE: Record<GaugeStyle, [string, string]> = {
  wheel: ['Too low! Shout UP!', 'Too high! Shout DOWN!'],
  valve: ['Too low! Shout UP!', 'Too high! Shout DOWN!'],
  throttle: ['Shout FASTER!', 'Shout SLOWER!'],
  helm: ['Shout RIGHT! ▶', '◀ Shout LEFT!']
}

/** A gauge, and a function that moves its needle. */
const createGauge = ({name, style, low, high}: Omit<GaugeInfo, 'id'>) => {
  const advice = el('span')
  const element = el('section', `gauge ${style}`, el('h3', '', name, advice))
  let move: (value: number) => void
  if (style === 'helm') {
    const dial = el('div', 'heading')
    move = mountHeading(dial, low, high)
    element.prepend(dial)
  } else {
    const needle = el('b')
    const zone = el('i')
    zone.style.left = percent(low)
    zone.style.width = percent(high - low)
    element.append(el('div', 'scale', zone, needle))
    move = value => (needle.style.left = percent(value))
  }
  const middle = (low + high) / 2
  return {
    element,
    show(value: number) {
      move(value)
      const tooLow = value < low
      const danger = tooLow || value > high
      const centred = Math.abs(value - middle) < (high - low) / 6
      element.classList.toggle('danger', danger)
      advice.textContent = danger ? ADVICE[style][tooLow ? 0 : 1] : centred ? 'Full boost' : 'Boost'
      // The further out it goes, the more urgent it gets.
      const urgency = Math.min(1, (tooLow ? low - value : value - high) * 3)
      return {danger, centred, urgency}
    },
    standBy() {
      move(middle)
      advice.textContent = 'Stand by'
    }
  }
}

/** What moves somebody else's gauge. */
const createNudger = ({name, style, at}: Omit<NudgerInfo, 'id'>, nudge: (amount: number) => void) => {
  const wheel = el('div', style === 'wheel' ? 'thumbwheel' : 'wheel')
  const sign = (symbol: string, ...words: string[]) => el('span', 'sign', el('b', '', symbol), ...words)
  if (style === 'valve') {
    mountValve(wheel, nudge)
    return el('section', 'nudger big valve', sign('−', '↺ Down'), wheel, sign('+', '↻ Up'), el('h3', '', name))
  }
  if (style === 'helm') {
    mountHelm(wheel, nudge)
    return el('section', 'nudger big helm', sign('◀'), wheel, sign('▶'), el('h3', '', 'Helm'))
  }
  if (style === 'throttle') {
    mountThrottle(wheel, at, nudge)
    return el('section', 'nudger big throttle', wheel, el('h3', '', name))
  }
  mountThumbwheel(wheel, nudge)
  return el('section', 'nudger', el('h3', '', name), sign('−'), wheel, sign('+'))
}

const isGauge = (topic: string): topic is (typeof GAUGE_TOPICS)[GaugeStyle] =>
  Object.values<string>(GAUGE_TOPICS).includes(topic)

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
  const lost = el('p', 'lost', '📡 Lost contact…')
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
  let collapse: AbortController | null = null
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
    const {panel: layout} = message
    level = message.level
    collapse?.abort()
    mounted.abort()
    mounted = new AbortController()
    const {signal} = mounted
    setOrder('Stand by…')
    order.classList.remove('good', 'bad')

    cells = new Map()
    // With only two rows, a tall control gets a bit more. The grid is dense,
    // so a wide one is in the first row only if it comes first.
    const big = layout.rows === 2 ? layout.controls.findIndex(({kind}) => KINDS[kind].tall) : -1
    panel.style.gridTemplateRows = Array.from({length: layout.rows}, (_, row) =>
      `minmax(0, ${big >= 0 && row === Math.min(1, big) ? 1.25 : 1}fr)`).join(' ')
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

    if (message.report) success()
    runDrills(message)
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

  const plaques = ({awards}: Report) =>
    awards.map(({title, who, why}) =>
      el('section', 'award', el('h3', '', title), el('strong', '', who), el('p', '', why))
    )

  /**
   * Says how the last level went, if there was one, and has the player try each
   * new thing for real on the same screen. Doing so is how they say they're ready.
   */
  const runDrills = (message: Extract<Down, {t: 'level'}>, done = 0) => {
    const {drills: topics, report} = message
    const heading = el(
      'h2', report ? 'debrief' : '', report ? `✓ ${depthOf(report.level).name}` : `▼ ${depthOf(level).name}`
    )
    const citations = el('div', 'citations', ...(report ? plaques(report) : []))
    const open = (...children: Node[]) => {
      openOverlay('drill', heading, citations, ...children)
      trim()
    }
    /** Small screens have less room for flattery. */
    const trim = () => {
      const cramped = () =>
        [overlay, ...overlay.querySelectorAll('.cell')].some(({scrollHeight, clientHeight}) => scrollHeight > clientHeight + 1)
      while (cramped() && citations.childElementCount > 1) citations.lastElementChild!.remove()
    }
    const wait = () => {
      const text = el('p', 'waiting', '⏳')
      text.setAttribute('aria-label', 'Waiting for the others')
      open(text)
      waiting = text
    }
    if (message.ready) return wait()
    if (done === topics.length) {
      const finish = () => {
        wait()
        send({t: 'drilled', level})
      }
      if (topics.length) return finish()
      const button = el('button', 'cap amber', '▼ Dive')
      button.type = 'button'
      button.addEventListener('click', finish)
      return open(button)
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
      praise.textContent = '✓'
      overlayTimer = window.setTimeout(() => runDrills(message, done + 1), 900)
    }
    /** Lets them do it, once a ghostly finger has shown them how. */
    const present = (
      {label, order, hint: words}: Lesson,
      goal: string,
      mount: (root: HTMLElement, emit: (value: string) => void, signal: AbortSignal) => void
    ) => {
      cell.append(el('h3', '', label), body)
      praise.textContent = order
      open(
        ...(topics.length > 1
          ? [el('p', 'pips', ...topics.map((_, i) => el('i', i < done ? 'done' : i === done ? 'now' : '')))]
          : []),
        el('div', 'screen', praise),
        cell,
        ...(words ? [el('p', 'hint', words)] : [])
      )
      drill = new AbortController()
      const {signal} = drill
      const over = new AbortController()
      signal.addEventListener('abort', () => over.abort())
      mount(body, value => {
        if (value !== goal) return
        over.abort()
        finish()
      }, signal)
      trim()
      demonstrate(topic, goal, body, (root, signal) =>
        mount(root, value => value === goal && flash(root, 'good'), signal), over.signal)
    }
    const praise = el('p')

    if (topic === 'keys') {
      present(FEATURES[topic], 'done', (root, emit) => mountKey(root, () => emit('done')))
    } else if (isGauge(topic)) {
      present(FEATURES[topic], 'done', (root, emit) => {
        const style = (Object.keys(GAUGE_TOPICS) as GaugeStyle[]).find(style => GAUGE_TOPICS[style] === topic)!
        const name = {wheel: 'Squid Proximity', helm: 'Heading', throttle: 'Forward Velocity', valve: 'Hull Pressure'}[style]
        const gauge = createGauge({name, style, low: 0.35, high: 0.75})
        let value = 0.12
        gauge.show(value)
        const nudger = createNudger({name, style, at: value}, amount => {
          if (finished) return
          value = Math.min(1, Math.max(0, value + amount))
          if (gauge.show(value).centred) emit('done')
        })
        root.append(gauge.element, nudger)
      })
    } else {
      const {label, order, options: makeOptions, target, stateful, digits: count} = KINDS[topic]
      const random = Math.random
      const options = makeOptions(random, 0)
      const digits = count?.(0) ?? 0
      const state = stateful ? pick(options, random) : ''
      const goal = target
        ? target(random, digits)
        : pick(options.filter(option => option !== state), random)
      present({label, order: order(label, goal)}, goal, (root, emit, signal) =>
        WIDGETS[topic](root, {options, digits, state, preview: true}, emit, signal))
    }
  }

  const showIntro = (introMs: number) => {
    const {name, metres, note} = depthOf(level)
    const tips = el('ul')
    if (level === 1) {
      tips.append(
        el('li', '', el('b', '', '📣'), 'Shout your screen'),
        el('li', '', el('b', '', '👂'), 'Listen for your controls')
      )
    }
    openOverlay('intro', el('h2', '', name), el('p', 'count', metres), el('p', 'note', note), tips)
    overlayTimer = window.setTimeout(() => (overlay.hidden = true), introMs)
  }

  /** How long the submarine takes to come apart. */
  const COLLAPSE_MS = 4200

  /** Blows the panel to bits, floods what's left, then shows the wreck. */
  const showOver = (report: Report, voyage: Voyage) => {
    mounted.abort()
    drill.abort()
    clearTimeout(overlayTimer)
    showGauge = null
    overlay.hidden = true
    beacon.classList.add('on')
    collapse = new AbortController()
    const {signal} = collapse
    const later = (ms: number, act: () => void) => {
      const timer = setTimeout(act, ms)
      signal.addEventListener('abort', () => clearTimeout(timer))
    }
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const between = (low: number, high: number) => low + (high - low) * Math.random()

    setOrder('HULL BREACH')
    flash(order, 'bad')
    failure()
    groan(0.2)
    groan(1.9)
    navigator.vibrate?.([300, 150, 200, 250, 500, 300, 900])

    const flood = el('div', 'flood')
    root.append(flood)
    flood.animate([{transform: 'translateY(100%)'}, {transform: 'translateY(0)'}], {
      duration: COLLAPSE_MS - 900, delay: 900, fill: 'both', easing: 'ease-in'
    })
    const wreckage = [...panel.children, ...instruments.children, order] as HTMLElement[]
    const animations: Animation[] = []
    signal.addEventListener('abort', () => {
      flood.remove()
      root.classList.remove('doomed')
      root.querySelectorAll('.blast').forEach(blast => blast.remove())
      animations.forEach(animation => animation.cancel())
      beacon.classList.remove('on')
    })
    root.classList.add('doomed')

    const blast = (at: HTMLElement, size: number) => {
      explosion(size)
      const [frame, box] = [root.getBoundingClientRect(), at.getBoundingClientRect()]
      const fire = el('div', 'blast')
      fire.style.left = `${box.left - frame.left + box.width * between(0.2, 0.8)}px`
      fire.style.top = `${box.top - frame.top + box.height * between(0.2, 0.8)}px`
      fire.style.setProperty('--size', `${9 + 16 * size}rem`)
      root.append(fire)
      fire.animate(
        [
          {transform: 'translate(-50%, -50%) scale(0.1)', opacity: 1},
          {transform: 'translate(-50%, -50%) scale(1)', opacity: 0.95, offset: 0.35},
          {transform: 'translate(-50%, -50%) scale(1.25)', opacity: 0}
        ],
        {duration: 900, easing: 'ease-out', fill: 'forwards'}
      )
      if (calm) return
      const jolt = 5 + 12 * size
      animations.push(root.animate(
        Array.from({length: 9}, (_, i) => ({
          transform: `translate(${between(-1, 1) * jolt * (1 - i / 8)}px, ${between(-1, 1) * jolt * (1 - i / 8)}px)`
        })),
        {duration: 550}
      ))
    }
    // The controls go one by one, and the screen with the orders last of all.
    const loose = wreckage.slice(0, -1).sort(() => Math.random() - 0.5)
    loose.push(order)
    loose.forEach((part, i) => {
      const at = 350 + ((COLLAPSE_MS - 1700) * i) / loose.length
      later(at, () => {
        // Under three a second, so that it doesn't strobe.
        if (i % 2 === 0) blast(part, i === loose.length - 1 ? 1 : between(0.15, 0.6))
        const spin = between(20, 75) * (Math.random() < 0.5 ? -1 : 1)
        part.style.zIndex = '1'
        animations.push(part.animate(
          calm
            ? [{opacity: 1}, {opacity: 0}]
            : [
                {transform: 'none'},
                {transform: `translate(${between(-8, 8)}px, 6px) rotate(${spin / 6}deg)`, offset: 0.25},
                {transform: `translate(${between(-60, 60)}px, 110vh) rotate(${spin}deg)`}
              ],
          {duration: 1300, easing: 'ease-in', fill: 'forwards'}
        ))
      })
    })
    later(COLLAPSE_MS - 1100, () => blast(panel, 1))
    later(COLLAPSE_MS, () => {
      beacon.classList.remove('on')
      showWreck(report, voyage)
    })
    // The wreck fades in over the flood, so clear up afterwards.
    later(COLLAPSE_MS + 2000, () => collapse?.abort())
  }

  const showWreck = (report: Report, voyage: Voyage) => {
    const {name, metres} = depthOf(report.level)
    const button = el('button', 'cap bone', 'Back to the room')
    button.type = 'button'
    button.addEventListener('click', onClose)
    // Bluesky shows it for editing first, and posts nothing by itself.
    const share = el('a', 'cap sky', '🦋 Share')
    share.setAttribute('aria-label', 'Share on Bluesky')
    share.href = blueskyLink(summarise(voyage, location.origin + location.pathname))
    share.target = '_blank'
    share.rel = 'noopener'
    const scene = el('div', 'scene')
    mountWreck(scene)
    openOverlay(
      'wreck',
      scene,
      el('h2', '', 'Lost with all hands'),
      el('p', 'epitaph', `Now a reef at ${name} (${metres}).${report.level === 1 ? ' Barely wet.' : ''}`),
      ...(report.awards.length ? [el('h3', 'honours', 'Posthumous honours'), ...plaques(report)] : []),
      el('div', 'exits', share, button),
      el('p', 'muted', `Room code: ${code}`)
    )
    // A lonely sonar ping, and no reply.
    tone(1250, 1.6, 'sine', 0.5)
    tone(1250, 1.6, 'sine', 3)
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
        setOrder(`Turn keys with ${message.partner}!`, message.ms)
        order.classList.add('keyed')
        mountKey(keySlot, () => send({t: 'key'}))
        klaxon(0)
      } else if (message.t === 'desync') {
        orderText.textContent = 'Not together! 3… 2… 1…'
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
        if (waiting) {
          const text = message.waiting ? `⏳ ${'👤'.repeat(message.waiting)}` : '⏳'
          // This comes several times a second, so leave the page alone if nothing's new.
          if (waiting.textContent !== text) waiting.textContent = text
        }
      } else if (message.t === 'over') showOver(message.report, message.voyage)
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
      collapse?.abort()
      mounted.abort()
      drill.abort()
      clearTimeout(overlayTimer)
      root.replaceChildren()
    }
  }
}

export type View = ReturnType<typeof createView>
