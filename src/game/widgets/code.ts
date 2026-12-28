// What the keypad, telephone and safe share: codes, and the row of digits that
// shows how much of one has gone in.
import type {Random} from '../random.ts'
import {button, cap, el} from './parts.ts'
import {FEWEST_DIGITS, type Deal} from './widget.ts'

/** One more digit every other level of practice, up to `most`. */
export const codeLength = (most: number) => (practice: number) =>
  Math.min(most, FEWEST_DIGITS + Math.floor(practice / 2))

export const anyDigits = (random: Random, {digits}: Pick<Deal, 'digits'>) =>
  Array.from({length: digits}, () => Math.floor(random() * 10)).join('')

/** They're all built for six digits, whether or not you've been given that many. */
const DISPLAY_SLOTS = 6

/** The row of digits. Pressing it starts again. Returns what fills it. */
export const codeDisplay = (root: HTMLElement, digits: number, onRestart: () => void) => {
  const display = button(root, '', onRestart)
  display.className = 'display'
  display.setAttribute('aria-label', 'Clear')
  const slots = Array.from({length: Math.max(DISPLAY_SLOTS, digits)}, () => el('span'))
  display.style.setProperty('--slots', `${slots.length}`)
  display.append(...slots)
  return (code: string) =>
    slots.forEach((slot, i) => (slot.textContent = code[i] ?? (i < digits ? '_' : '')))
}

/** The same, for the safe and telephone, beside a button that also starts again and says so. */
export const codeDisplayWithCap = (root: HTMLElement, digits: number, label: string, onRestart: () => void) => {
  const counter = el('div', 'counter')
  root.append(counter)
  const show = codeDisplay(counter, digits, onRestart)
  cap(counter, label, 'red', onRestart)
  return show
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
