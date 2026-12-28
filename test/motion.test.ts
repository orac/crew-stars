import assert from 'node:assert/strict'
import {test} from 'node:test'
import {feel, follow, upFrom} from '../src/motion.ts'

/** What an accelerometer says when it's held at this angle and also moved, in g. */
const felt = (beta: number, gamma: number, moved = {x: 0, y: 0, z: 0}) => {
  const up = upFrom(beta, gamma)
  return {x: 9.81 * (up.x + moved.x), y: 9.81 * (up.y + moved.y), z: 9.81 * (up.z + moved.z)}
}
const negated = ({x, y, z}: ReturnType<typeof felt>) => ({x: -x, y: -y, z: -z})
const near = (actual: {x: number; y: number}, x: number, y: number) =>
  assert.ok(Math.hypot(actual.x - x, actual.y - y) < 1e-6, JSON.stringify(actual))

test('things fall down the screen of a phone held upright, on an iPhone too', () => {
  const up = upFrom(90, 0)
  near(feel(up, felt(90, 0), 1).gravity, 0, -1)
  const {sign, gravity} = feel(up, negated(felt(90, 0)), 1)
  assert.equal(sign, -1)
  near(gravity, 0, -1)
})

test('water is left behind by a phone that moves, however violently', () => {
  const up = upFrom(90, 0)
  near(feel(up, felt(90, 0, {x: 0.5, y: 0, z: 0}), 1).gravity, -0.5, -1)
  // Dropped faster than it would fall: things go up, and it's still not an iPhone.
  const {sign, gravity} = feel(up, felt(90, 0, {x: 0, y: -3, z: 0}), 1)
  assert.equal(sign, 1)
  near(gravity, 0, 2)
})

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
