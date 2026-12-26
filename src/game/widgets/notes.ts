import {shuffle} from '../random.ts'
import {tone} from '../sound.ts'
import {button, idler, pressing} from './parts.ts'
import {control, fixed} from './widget.ts'

const NOTES = ['C', 'D', 'E', 'F', 'G'] as const

const MELODY_LENGTH = 3

export const notes = control({
  label: 'Keyboard', level: 4, size: 'row', seconds: 18, gradual: true,
  options: fixed(),
  target: random => shuffle(NOTES, random).slice(0, MELODY_LENGTH).join(''),
  order: (name, value) => `Play ${[...value].join('–')} on the ${name}`,

  mount(root, _, emit, signal) {
    const pitches = [261.6, 293.7, 329.6, 349.2, 392]
    let played = ''
    // So a phrase can't start with the end of something played long ago.
    const idle = idler(4000, signal, () => (played = ''))
    root.classList.add('piano')
    NOTES.forEach((note, i) =>
      button(root, note, () => {
        tone(pitches[i], 0.4)
        played = (played + note).slice(-MELODY_LENGTH)
        idle.restart()
        if (played.length === MELODY_LENGTH) emit(played)
      })
    )
    return {
      *demo(goal) {
        yield* pressing(root, goal)
      }
    }
  }
})
