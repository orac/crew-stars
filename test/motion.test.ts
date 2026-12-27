import assert from 'node:assert/strict'
import {test} from 'node:test'
import {follow, upFrom} from '../src/motion.ts'

test('however it is first held counts as level', () => {
  assert.deepEqual(follow(null, upFrom(60, 10), 0).tilt, {x: 0, y: 0})
})

test('tipping it shows, and in time becomes the usual way of holding it', () => {
  const {usual} = follow(null, upFrom(45, 0), 0)
  const tipped = upFrom(60, 0)
  const first = follow(usual, tipped, 0.02)
  assert.ok(first.tilt.y > 0.2)
  assert.ok(Math.abs(first.tilt.x) < 0.01)
  const later = follow(follow(usual, tipped, 60).usual, tipped, 0.02)
  assert.ok(Math.abs(later.tilt.y) < 0.01)
})

test('rolling it right tilts left of up, and no further than full', () => {
  const {usual} = follow(null, upFrom(0, 0), 0)
  assert.ok(follow(usual, upFrom(0, 15), 0.02).tilt.x < -0.3)
  assert.equal(follow(usual, upFrom(0, 80), 0.02).tilt.x, -1)
})
