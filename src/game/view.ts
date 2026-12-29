import {createFlood} from '../gfx/flood.ts'
import {createBeacon} from '../gfx/beacon.ts'
import {brush} from '../gfx/brushed.ts'
import {puff} from '../gfx/smoke.ts'
import {createStage} from '../gfx/stage.ts'
import {listNames} from '../readiness.ts'
import {mountWreck} from './wreck.ts'
import {blueskyLink, summarise} from './share.ts'
import {depthOf} from './depths.ts'
import {createDrill} from './drill.ts'
import type {Control, Down, Report, Up, Voyage} from './protocol.ts'
import {buzz} from './haptics.ts'
import {explosion, failure, groan, klaxon, success, tone} from './sound.ts'
import {createGauge, createNudger} from './widgets/gauge.ts'
import {CONTROLS, GAUGES} from './widgets/index.ts'
import {showDesync} from './widgets/key.ts'
import {el, flash} from './widgets/parts.ts'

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
  const order = el('div', 'order', el('div', 'screen', orderText), el('div', 'timer', orderTimer))
  order.setAttribute('aria-live', 'assertive')
  const instruments = el('div', 'instruments')
  const panel = el('div', 'panel')
  const deck = el('div', 'deck', panel)
  const lost = el('p', 'lost', '📡 Lost contact…')
  lost.hidden = true
  const away = el('p', 'lost away')
  away.hidden = true
  away.setAttribute('role', 'status')
  const notice = el('p', 'lost notice')
  notice.hidden = true
  const overlay = el('div', 'overlay')
  const beacon = createBeacon()
  const flood = createFlood()
  const stage = createStage(root)
  root.replaceChildren(
    el(
      'header', '',
      el('div', 'bar hull', el('span', '', 'Hull'), el('div', 'track', hullBar)),
      el('div', 'bar progress', el('span', '', 'Dive'), el('div', 'track', progressBar)),
      quit
    ),
    order, instruments, deck, lost, away, notice, beacon.element, overlay, stage.canvas, flood.element
  )

  let cells = new Map<string, HTMLElement>()
  /** The ID of our dive key, if we have one. */
  let keyId: string | undefined
  let mounted = new AbortController()
  let showGauge: ((value: number) => void) | null = null
  let overlayTimer = 0
  let noticeTimer = 0
  let collapse: AbortController | null = null
  let drill = new AbortController()
  /** The drill for our dive key, while it's on the screen. The host says how it's going, as it takes two. */
  let keyDrill: ReturnType<typeof createDrill> | null = null
  let level = 1
  /** Where to say how many others we're waiting for, once we are. */
  let waiting: HTMLElement | null = null

  /** Says whom the level is at a standstill for, if anyone. */
  const showAway = (names: string[]) => {
    away.hidden = !names.length
    // The way out has to be in reach, whatever else is on top.
    root.classList.toggle('stalled', names.length > 0)
    const text = names.length ? `⚓ Waiting for ${listNames(names)} to come back` : ''
    // This comes several times a second, so leave the page alone if nothing's new.
    if (away.textContent !== text) away.textContent = text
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

  /** Something's gone wrong here: smoke comes out of it, water in from `leak` or the top of the screen, and the phone shakes for `ms`. */
  const mishap = (at: HTMLElement, ms: number, leak?: HTMLElement) => {
    buzz(ms)
    // What's down both sides has nothing in the middle to smoke.
    const sources = at.classList.contains('sides') ? at.querySelectorAll<HTMLElement>('.rail') : [at]
    for (const source of sources) puff(root, source)
    flood.splash(leak)
  }

  const showLevel = (message: Extract<Down, {t: 'level'}>) => {
    const {panel: layout} = message
    level = message.level
    collapse?.abort()
    flood.drain()
    mounted.abort()
    mounted = new AbortController()
    const {signal} = mounted
    setOrder('Stand by…')
    order.classList.remove('good', 'bad')

    keyId = layout.controls.find(({kind}) => kind === 'key')?.id
    cells = new Map()
    // With only two rows, a tall control gets a bit more. The grid is dense,
    // so a wide one is in the first row only if it comes first.
    const inside = layout.controls.filter(({kind}) => CONTROLS[kind].size !== 'sides')
    const beside = layout.controls.filter(({kind}) => CONTROLS[kind].size === 'sides')
    const big = layout.rows === 2 ? inside.findIndex(({kind}) => CONTROLS[kind].size === 'block') : -1
    panel.style.gridTemplateRows = Array.from({length: layout.rows}, (_, row) =>
      `minmax(0, ${big >= 0 && row === Math.min(1, big) ? 1.25 : 1}fr)`).join(' ')
    const mount = (control: Control, body: HTMLElement) =>
      CONTROLS[control.kind].mount(
        body,
        control,
        value => send({t: 'act', control: control.id, value}),
        signal,
        stage
      )
    panel.replaceChildren(
      ...inside.map(control => {
        const {size} = CONTROLS[control.kind]
        const body = el('div', 'body')
        const cell = el(
          'section',
          `cell ${control.kind}-cell${size !== 'half' ? ' wide' : ''}${size === 'block' && layout.rows > 2 ? ' tall' : ''}`,
          el('h3', '', control.name),
          body
        )
        mount(control, body)
        cells.set(control.id, cell)
        return cell
      })
    )
    // These lie over the panel, which has to make room at the edges.
    deck.classList.toggle('flanked', beside.length > 0)
    deck.replaceChildren(panel, ...beside.map(control => {
      const body = el('div', 'sides')
      mount(control, body)
      cells.set(control.id, body)
      return body
    }))

    instruments.replaceChildren()
    beacon.show(null)
    showGauge = null
    const {gauge, nudger} = layout
    if (gauge) {
      const {element, show, standBy} = createGauge(gauge.style, GAUGES[gauge.style], gauge)
      instruments.append(element)
      standBy()
      let lastAlarm = 0
      showGauge = value => {
        const {danger, urgency} = show(value)
        beacon.show(danger ? urgency : null)
        if (danger && performance.now() - lastAlarm > 800 - 450 * urgency) {
          lastAlarm = performance.now()
          klaxon(urgency)
          buzz(120)
        }
      }
    }
    if (nudger) {
      instruments.append(createNudger(
        GAUGES[nudger.style], nudger, move => send({t: 'nudge', gauge: nudger.id, ...move}), signal, stage
      ).element)
    }

    if (message.report) success()
    runDrills(message)
  }

  const openOverlay = (className: string, ...children: Node[]) => {
    clearTimeout(overlayTimer)
    drill.abort()
    keyDrill = null
    waiting = null
    overlay.className = `overlay ${className}`
    overlay.replaceChildren(...children)
    overlay.scrollTop = 0
    overlay.hidden = false
  }

  const plaques = ({awards}: Report, glint = true) =>
    awards.map(({title, who, why}) => {
      const plaque = el('section', 'award', el('h3', '', title), el('strong', '', who), el('p', '', why))
      brush(plaque, {glint})
      return plaque
    })

  /**
   * Says how the last level went, if there was one, and has the player try each
   * new thing for real on the same screen. Doing so is how they say they're ready.
   */
  const runDrills = (message: Extract<Down, {t: 'level'}>, done = 0) => {
    const {drills: topics, report} = message
    const heading = el(
      'h2', report ? 'debrief' : '', report ? `✓ ${depthOf(report.level).name}` : `▼ ${depthOf(level).name}`
    )
    // Only shown off the first time, rather than after every drill.
    const citations = el('div', 'citations', ...(report ? plaques(report, done === 0) : []))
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
    const {partner} = message
    const control = keyId
    const isShared = topic === 'key' && partner !== null && control !== undefined
    const current = createDrill(
      topic, isShared ? {partner, attempt: () => send({t: 'act', control, value: 'TURNED'})} : undefined)
    open(
      ...(topics.length > 1
        ? [el('p', 'pips', ...topics.map((_, i) => el('i', i < done ? 'done' : i === done ? 'now' : '')))]
        : []),
      ...current.elements
    )
    drill = new AbortController()
    if (isShared) keyDrill = current
    current.start(stage, drill.signal, () => {
      overlayTimer = window.setTimeout(() => runDrills(message, done + 1), 900)
    })
    trim()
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
    showAway([])
    overlay.hidden = true
    beacon.show(1)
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
    buzz([300, 150, 200, 250, 500, 300, 900])

    flood.sink(900, COLLAPSE_MS - 900)
    const wreckage = [...panel.children, ...deck.querySelectorAll('.sides'), ...instruments.children, order] as HTMLElement[]
    const animations: Animation[] = []
    signal.addEventListener('abort', () => {
      flood.dry()
      root.classList.remove('doomed')
      root.querySelectorAll('.blast').forEach(blast => blast.remove())
      animations.forEach(animation => animation.cancel())
      beacon.show(null)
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
      beacon.show(null)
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
      el('p', 'epitaph', `Now a reef at ${name.toLowerCase()} (${metres}).${report.level === 1 ? ' Barely wet.' : ''}`),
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
      } else if (message.t === 'desync') {
        const cell = keyDrill?.cell ?? cells.get(keyId ?? '')
        if (cell) showDesync(cell)
        // Drills are for getting it wrong in.
        if (cell && !keyDrill) mishap(cell, 80)
      } else if (message.t === 'stray') {
        const cell = cells.get(message.control)
        if (cell) mishap(cell, 80)
      } else if (message.t === 'result') {
        setOrder({done: 'Nice!', missed: 'Too slow!', void: 'Never mind…'}[message.outcome])
        if (message.outcome === 'done') {
          flash(order, 'good')
          success()
        } else if (message.outcome === 'missed') {
          flash(order, 'bad')
          failure()
          mishap(order, 200, order)
        }
      } else if (message.t === 'nice') {
        const cell = cells.get(message.control)
        if (keyDrill && message.control === keyId) keyDrill.finish()
        else if (cell) flash(cell, 'good')
      } else if (message.t === 'status') {
        showAway(message.away)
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
      // We don't know any more who the host is waiting for.
      if (isLost) showAway([])
    },
    notify(text: string) {
      notice.textContent = text
      notice.hidden = false
      clearTimeout(noticeTimer)
      noticeTimer = window.setTimeout(() => (notice.hidden = true), 3000)
    },
    destroy() {
      clearTimeout(noticeTimer)
      stage.destroy()
      collapse?.abort()
      mounted.abort()
      drill.abort()
      clearTimeout(overlayTimer)
      root.classList.remove('stalled')
      root.replaceChildren()
    }
  }
}

export type View = ReturnType<typeof createView>
