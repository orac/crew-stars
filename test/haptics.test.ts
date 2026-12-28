import assert from 'node:assert/strict'
import {test} from 'node:test'
import {buzz, createDetents, tap} from '../src/game/haptics.ts'
import {setMuted} from '../src/game/sound.ts'

const felt: (number | number[])[] = []
Object.defineProperty(globalThis, 'navigator', {
  configurable: true, value: {vibrate: (pattern: number | number[]) => felt.push(pattern)}
})
const feels = (act: () => void) => {
  felt.length = 0
  act()
  return felt.length
}

test('a detent is felt when it is reached or passed, but not for trembling in one', () => {
  const slideTo = createDetents(2)
  const through = (...positions: number[]) => positions.map(to => feels(() => slideTo(to)))
  // Out of the one it began in, to the next, and beyond.
  assert.deepEqual(through(2, 2.1, 1.9, 2.6, 3, 3.1, 2.95, 3.2), [0, 0, 0, 0, 1, 0, 0, 0])
  // Several at once feel like one.
  assert.deepEqual(through(5.5), [1])
  // Back the way it came, having got clear of it.
  assert.deepEqual(through(5, 4.4, 4, 0), [1, 0, 1, 1])
  // Turned round between two, without getting to either.
  assert.deepEqual(through(0.6, 0.4, 0.7), [0, 0, 0])
  assert.deepEqual(through(0), [1])
})

test('a tap does not cut a buzz short, and demonstrations are not felt', async () => {
  assert.equal(feels(tap), 1)
  assert.equal(feels(() => { buzz([20, 10, 20]); tap() }), 1)
  await new Promise(resolve => setTimeout(resolve, 70))
  assert.equal(feels(tap), 1)
  setMuted(true)
  assert.equal(feels(tap), 0)
  setMuted(false)
})
