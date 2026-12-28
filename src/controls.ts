// A page of everything that players operate, for trying out on a phone. Nothing
// links to it: it's at controls.html.
import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/vt323/latin-400.css'
import home from '../index.html?raw'
import {createDrill} from './game/drill.ts'
import {createGauge, createNudger} from './game/widgets/gauge.ts'
import {CONTROLS, GAUGE_STYLES, GAUGES, KIND_LIST, type GaugeStyle, type Kind, type Topic} from './game/widgets/index.ts'
import {key} from './game/widgets/key.ts'
import {el} from './game/widgets/parts.ts'
import {deal} from './game/widgets/widget.ts'
import {createStage} from './gfx/stage.ts'
import {setUpMotion} from './motion.ts'

/** How tall a row of a phone's panel is when there are three, and the gap between them. */
const [ROW, GAP] = [185, 7]
/** How long a finished drill stays up before there's another, as in the game. */
const PRAISE_MS = 900

const root = document.getElementById('game')!
// The drawn controls' materials are in the game's own page.
document.body.prepend(new DOMParser().parseFromString(home, 'text/html').querySelector('.materials')!)
setUpMotion(document.getElementById('motion') as HTMLButtonElement, document.getElementById('motion-refused')!)

const stage = createStage(root)
root.append(stage.canvas)
// It moves with the page, and then catches up. If it stayed still, the 3D parts would trail behind their controls.
const follow = () => (stage.canvas.style.top = `${scrollY}px`)
addEventListener('scroll', follow, {passive: true})
follow()

const forever = new AbortController().signal

/** A control on a panel that has nothing else on it. */
const placeControl = (kind: Kind, report: (value: string) => void) => {
  const widget = CONTROLS[kind]
  const {size, label} = widget
  const beside = size === 'sides'
  const rows = beside ? 3 : size === 'block' ? 2 : 1
  const panel = el('div', 'panel')
  panel.style.gridTemplateRows = `repeat(${rows}, minmax(0, 1fr))`
  const deck = el('div', `deck${beside ? ' flanked' : ''}`, panel)
  deck.style.height = `${rows * (ROW + GAP) - GAP}px`
  const body = el('div', beside ? 'sides' : 'body')
  if (beside) deck.append(body)
  else {
    const shape = size === 'half' ? '' : size === 'row' ? ' wide' : ' wide tall'
    panel.append(el('section', `cell ${kind}-cell${shape}`, el('h3', '', label), body))
  }
  widget.mount(body, deal(widget, 0, Math.random), report, forever, stage)
  return deck
}

/** Both halves, though in the game they're on different phones. */
const placeGauge = (style: GaugeStyle, report: (value: string) => void) => {
  const widget = GAUGES[style]
  const gauge = createGauge(style, widget, {name: widget.names[0], low: 0.35, high: 0.75})
  gauge.standBy()
  const nudger = createNudger(
    widget, {name: widget.names[0], at: 0.5},
    move => report('to' in move ? `to ${move.to.toFixed(2)}` : `by ${move.by.toFixed(2)}`),
    forever, stage
  )
  return el('div', 'instruments', gauge.element, nudger.element)
}

const placeKey = (report: (value: string) => void) => {
  const slot = el('div', 'key')
  key.mount(slot, null, () => report('turned'), forever, stage)
  return el('div', 'order keyed', el('div', 'screen', el('p', '', 'Turn your key')), slot, el('div', 'timer', el('i')))
}

/** One drill after another, for as long as anyone likes. */
const placeDrill = (topic: Topic) => {
  const holder = el('div', 'drill')
  let current = new AbortController()
  let timer = 0
  const next = (demonstrating: boolean) => {
    clearTimeout(timer)
    current.abort()
    current = new AbortController()
    const {screen, elements, start} = createDrill(topic)
    holder.replaceChildren(...elements)
    // Demonstrations silence everything, so only when asked.
    start(stage, current.signal, () => (timer = window.setTimeout(next, PRAISE_MS, false)), demonstrating ? 0 : Infinity)
    screen.addEventListener('click', () => next(!demonstrating))
  }
  return {holder, start: () => next(false)}
}

const show = (topic: Topic, place: (report: (value: string) => void) => HTMLElement) => {
  // What it last told the host.
  const said = el('output')
  const drill = placeDrill(topic)
  root.append(el('h2', '', topic, said), place(value => (said.textContent = value)), drill.holder)
  drill.start()
}

for (const kind of KIND_LIST) show(kind, report => placeControl(kind, report))
for (const style of GAUGE_STYLES) show(style, report => placeGauge(style, report))
show('keys', placeKey)
