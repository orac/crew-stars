// What's written beside a switch or a lever, for each way it can go. Each line of a
// word list is one control's labels, top to bottom, with slashes between them.
import type {Point} from './geometry.ts'
import {list} from './list.ts'
import {pick} from './random.ts'
import {TUNING} from './tuning.ts'
import {draw} from './widgets/parts.ts'
import type {Rules} from './widgets/widget.ts'

/** Some characters, such as ☀, are only drawn as pictures if they're asked to be. */
const asPicture = (icon: string) =>
  /^\p{Extended_Pictographic}$/u.test(icon) && !/\p{Emoji_Presentation}/u.test(icon) ? `${icon}\uFE0F` : icon

const labelSets = (text: string) => list(text).map(line => line.split('/').map(label => asPicture(label.trim())))

/** Options that are one line of a list: of words at first, but more and more often of icons. */
export const labelled = (words: string, pictures: string): Rules['options'] => {
  const [wordSets, iconSets] = [words, pictures].map(labelSets)
  return (random, practice, icons) =>
    random() < TUNING.iconLabels(practice) ? icons.takeSet(iconSets) : pick(wordSets, random)
}

/** The biggest that words and icons get, and about how wide a letter is for its height. */
const [WORD, ICON, LETTER] = [14, 20, 0.52]

/** Draws each label with its middle at that height, all small enough for the longest to fit in `room`. Returns about how wide that one is. */
export const drawLabels = (svg: SVGSVGElement, labels: string[], places: Point[], room: number, className = '') => {
  const pictured = /\p{Extended_Pictographic}/u.test(labels[0])
  const longest = Math.max(...labels.map(({length}) => length))
  const size = pictured ? ICON : Math.min(WORD, room / (longest * LETTER))
  labels.forEach((label, i) => {
    const {x, y} = places[i]
    draw(svg, 'text', {x, y: y + size * 0.35, class: `engraved ${className}`, style: `font-size: ${size}px`}, label)
  })
  return pictured ? 1.3 * ICON : longest * LETTER * size
}
