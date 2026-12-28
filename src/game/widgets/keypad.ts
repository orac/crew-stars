import {tap} from '../haptics.ts'
import {tone} from '../sound.ts'
import {anyDigits, codeDisplay, codeEntry, codeLength} from './code.ts'
import {button, idler, pressing} from './parts.ts'
import {control, fixed} from './widget.ts'

/** Rows and columns of a telephone keypad, and the pair of tones each key makes. */
const KEYPAD = ['123', '456', '789', '*0#']
const ROW_TONES = [697, 770, 852, 941]
const COLUMN_TONES = [1209, 1336, 1477]

export const keypad = control({
  label: 'Keypad', level: 2, size: 'block', seconds: 18,
  options: fixed(),
  digits: codeLength(7),
  secondsPerDigit: 2.5,
  target: anyDigits,
  order: (name, value) => `Enter ${[...value].join('-')} on the ${name}`,

  mount(root, {digits}, emit, signal) {
    root.classList.add('keypad')
    const idle = idler(5000, signal, () => entry.clear())
    const show = codeDisplay(root, digits, () => entry.clear())
    // Red for locked and green for open, as on any door.
    const lamps = document.createElement('div')
    lamps.className = 'door-lamps'
    lamps.append(document.createElement('i'), document.createElement('i'))
    root.append(lamps)
    const entry = codeEntry(digits, show, emit)
    const keys = document.createElement('div')
    keys.className = 'keys'
    root.append(keys)
    KEYPAD.forEach((row, y) => [...row].forEach((key, x) => {
      button(keys, key, () => {
        for (const pitch of [ROW_TONES[y], COLUMN_TONES[x]]) tone(pitch, 0.14, 'sine')
        tap()
        // Nobody has ever known what these are for.
        if (key === '*' || key === '#') return
        // First, as entering the last digit may take the keypad away, and its timer with it.
        idle.restart()
        entry.add(key)
      })
    }))
    show('')
    return {
      *demo(goal) {
        yield* pressing(keys, goal)
      }
    }
  }
})
