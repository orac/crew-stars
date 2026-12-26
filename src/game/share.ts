// A summary of a game to post, in the manner of Wordle. It names nobody, and
// leaves out the room code, as it's going somewhere public.
import {depthOf} from './depths.ts'
import type {Voyage} from './protocol.ts'

/** Bluesky counts what a reader would call characters, so an emoji is one. */
const MAX_LENGTH = 300
const MAX_SQUARES = 20

const segmenter = 'Segmenter' in Intl ? new Intl.Segmenter() : null
/** Without a segmenter this overestimates, which is safe. */
const lengthOf = (text: string) => segmenter ? [...segmenter.segment(text)].length : text.length

const square = (hull: number) => (hull >= 80 ? '🟩' : hull >= 50 ? '🟨' : hull >= 25 ? '🟧' : '🟥')

export const summarise = ({crew, level, hulls, shouted, handled, award}: Voyage, url: string) => {
  const {name, metres} = depthOf(level)
  const squares = hulls.slice(-MAX_SQUARES).map(square).join('')
  const lines = (why: boolean) => [
    '⭐ We Dive Together',
    `🌊 Level ${level}: ${name} (${metres})`,
    `👥 Crew of ${crew}`,
    // A square for each level, by how much hull was left, until the last.
    `${hulls.length > MAX_SQUARES ? '…' : ''}${squares}💥`,
    `📣 ${shouted} shouted · 🔧 ${handled} handled`,
    ...(award ? ['', `🏅 ${award.title}`, ...(why ? [award.why] : [])] : []),
    '',
    url
  ].join('\n')
  const full = lines(true)
  return lengthOf(full) <= MAX_LENGTH ? full : lines(false)
}

export const blueskyLink = (text: string) =>
  `https://bsky.app/intent/compose?text=${encodeURIComponent(text)}`
