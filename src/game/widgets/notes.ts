import {shuffle} from '../random.ts'
import {tone} from '../sound.ts'
import {button, pressing} from './parts.ts'
import {control, fixed} from './widget.ts'

const NOTES = ['C', 'D', 'E', 'F', 'G'] as const

const MELODY_LENGTH = 3

export const notes = control({
  label: 'Keyboard', level: 4, size: 'row', seconds: 18,
  options: fixed(),
  steps: melody => [...melody],
  target: random => shuffle(NOTES, random).slice(0, MELODY_LENGTH).join(''),
  order: (name, value) => `Play ${[...value].join('–')} on the ${name}`,

  mount(root, _, emit) {
    const pitches = [261.6, 293.7, 329.6, 349.2, 392]
    root.classList.add('piano')
    NOTES.forEach((note, i) =>
      button(root, note, () => {
        tone(pitches[i], 0.4)
        emit(note)
      })
    )
    return {
      *demo(goal) {
        yield* pressing(root, goal)
      }
    }
  }
})
