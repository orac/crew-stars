// A direction indicator, as in a cockpit: the card turns, and you stay put.
import {pointAt} from './geometry.ts'
import {bestOf, middleOf, type Zone} from './zone.ts'

const SVG = 'http://www.w3.org/2000/svg'
/** Degrees of heading from one end of the gauge's range to the other. */
const SPREAD = 240

/** Shows the safe zone on a compass card. Returns what turns it. */
export const mountHeading = (root: HTMLElement, zone: Zone) => {
  // Where to be going is only for show, so each game makes up its own.
  const base = 30 * Math.floor(Math.random() * 12)
  const headingOf = (value: number) => base + SPREAD * (value - middleOf(zone))
  const spot = (heading: number, radius: number) => {
    const {x, y} = pointAt({x: 50, y: 50}, radius, heading)
    return `${x.toFixed(2)} ${y.toFixed(2)}`
  }
  const arc = ({low, high}: Zone) =>
    `M${spot(headingOf(low), 42)}A42 42 0 0 1 ${spot(headingOf(high), 42)}`

  const marks = Array.from({length: 36}, (_, i) =>
    `<path d="M50 11.5v${i % 3 ? 3.5 : 6}" transform="rotate(${10 * i} 50 50)" />`).join('')
  const labels = ['N', '3', '6', 'E', '12', '15', 'S', '21', '24', 'W', '30', '33'].map((label, i) =>
    `<text x="50" y="27.5" transform="rotate(${30 * i} 50 50)">${label}</text>`).join('')
  const holder = document.createElement('div')
  holder.innerHTML = `<svg xmlns="${SVG}" viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="49" fill="url(#chrome)" class="edge" />
    <circle cx="50" cy="50" r="46" fill="#0d0f0e" class="edge" />
    <g class="heading-card">
      <path d="${arc(zone)}" class="zone" />
      <path d="${arc(bestOf(zone))}" class="zone best" />
      ${marks}${labels}
    </g>
    <path d="M50 14.5l-4.5 -10h9Z" fill="#ffb53a" stroke="#000" stroke-width="0.8" />
    <path d="M50 33c4 4 5 9 5 15v9l5 6h-20l5 -6v-9c0 -6 1 -11 5 -15Z" class="own-ship" />
  </svg>`
  const svg = holder.firstElementChild as SVGSVGElement
  root.append(svg)
  const card = svg.querySelector<SVGGElement>('.heading-card')!
  return (value: number) => (card.style.transform = `rotate(${-headingOf(value)}deg)`)
}
