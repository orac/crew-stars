// What the keypad, telephone and safe share: codes, and the row of digits that
// shows how much of one has gone in.
import type {Random} from '../random.ts'
import {button} from './parts.ts'
import {FEWEST_DIGITS, type Deal} from './widget.ts'

/** One more digit every other level of practice, up to `most`. */
export const codeLength = (most: number) => (practice: number) =>
  Math.min(most, FEWEST_DIGITS + Math.floor(practice / 2))

export const anyDigits = (random: Random, {digits}: Pick<Deal, 'digits'>) =>
  Array.from({length: digits}, () => Math.floor(random() * 10)).join('')

/** The safe's and telephone's display, which starts again when pressed. Returns what fills it. */
export const codeDisplay = (root: HTMLElement, digits: number, onPress: () => void) => {
  const display = button(root, '', onPress)
  display.className = 'display'
  display.style.setProperty('--digits', `${digits}`)
  display.setAttribute('aria-label', 'Start again')
  return (code: string) => (display.textContent = code.padEnd(digits, '_'))
}

/** A code going in a digit at a time, for the keypad and telephone. */
export const codeEntry = (digits: number, show: (code: string) => void, emit: (code: string) => void) => {
  let code = ''
  return {
    add(digit: string) {
      // A finished code stays up until the next digit.
      if (code.length === digits) code = ''
      code += digit
      show(code)
      if (code.length === digits) emit(code)
    },
    clear() {
      code = ''
      show(code)
    }
  }
}
