import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createCombination} from '../src/game/combination.ts'
import {clearance} from '../src/game/geometry.ts'

/** Turns it by each amount in turn, a few degrees at a time as a finger would. */
const turn = (dial: ReturnType<typeof createCombination>, ...amounts: number[]) => {
  for (const amount of amounts) for (let i = 0; i < 20; i++) dial.turn(amount / 20)
}

test('turning back puts in each number, and letting go the last', () => {
  const dial = createCombination(6, 3)
  turn(dial, 120)
  assert.deepEqual([dial.code(), dial.next()], ['', '2'])
  turn(dial, -180)
  assert.deepEqual([dial.code(), dial.next()], ['2', '5'])
  turn(dial, 120)
  assert.deepEqual([dial.code(), dial.next()], ['25', '1'])
  assert.ok(dial.release())
  assert.ok(dial.isDone() && dial.code() === '251')
})

test('a wobble puts nothing in for good', () => {
  const dial = createCombination(6, 3)
  turn(dial, 80, -30, 50, 80)
  assert.deepEqual([dial.code(), dial.next()], ['', '3'])
  turn(dial, -120)
  assert.equal(dial.code(), '3')
  turn(dial, 90 + 60)
  assert.deepEqual([dial.code(), dial.next()], ['31', '3'])
})

test('going past a number still counts as that one, until the next is reached', () => {
  const dial = createCombination(6, 3)
  turn(dial, 120 + 50)
  assert.equal(dial.next(), '2')
  // From 50 past the 2, on to 50 past the 5.
  turn(dial, -50 - 180 - 50)
  assert.deepEqual([dial.code(), dial.next()], ['2', '5'])
  turn(dial, 50 + 120 + 50)
  assert.deepEqual([dial.code(), dial.next()], ['25', '1'])
  assert.ok(dial.release())
  assert.equal(dial.code(), '251')
  assert.equal(dial.angle(), 60)
})

test('nearly at a number is near enough, but halfway isn’t', () => {
  const dial = createCombination(6, 3)
  turn(dial, 40)
  assert.equal(dial.next(), '')
  turn(dial, 15)
  assert.equal(dial.next(), '1')
})

test('hesitating after turning back doesn’t lose the number', () => {
  const dial = createCombination(6, 3)
  turn(dial, 165, -40, 30)
  assert.deepEqual([dial.code(), dial.next()], ['2', ''])
  turn(dial, 30)
  assert.deepEqual([dial.code(), dial.next()], ['', '3'])
})

test('it can be opened either way round', () => {
  const dial = createCombination(6, 3)
  turn(dial, -240, 180, -240)
  dial.release()
  assert.equal(dial.code(), '251')
})

test('letting go partway, or having the touch cancelled, enters nothing', () => {
  const dial = createCombination(6, 3)
  turn(dial, 65)
  assert.ok(!dial.release())
  assert.ok(Math.abs(dial.angle() - 65) < 1e-6)
  turn(dial, 55, -180, 120)
  assert.ok(!dial.release(true))
  assert.deepEqual([dial.code(), dial.next()], ['25', '1'])
})

test('however it has been turned, it never sticks', () => {
  let seed = 7
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let game = 0; game < 300; game++) {
    const dial = createCombination(6, 6)
    for (let i = 0; i < 300 && !dial.isDone(); i++) {
      const before = dial.angle()
      const by = (random() - 0.5) * 60
      dial.turn(by)
      if (!dial.isDone()) assert.ok(Math.abs(dial.angle() - before - by) < 1e-6)
      if (random() < 0.05) dial.release()
    }
  }
})

test('how near a finger’s path comes to the middle', () => {
  const middle = {x: 50, y: 50}
  assert.equal(clearance(middle, {x: 0, y: 50}, {x: 100, y: 50}), 0)
  assert.equal(clearance(middle, {x: 20, y: 20}, {x: 80, y: 20}), 30)
  assert.equal(clearance(middle, {x: 50, y: 40}, {x: 50, y: 10}), 10)
  assert.equal(clearance(middle, {x: 50, y: 20}, {x: 50, y: 20}), 30)
})
