import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createSlosh, surfaceAt} from '../src/gfx/slosh.ts'

const DOWN = {x: 0, y: -1}

test('water settles square to gravity, having swung past it', () => {
  const water = createSlosh()
  const lean = {x: Math.SQRT1_2, y: -Math.SQRT1_2}
  let furthest = 0
  for (let i = 0; i < 600; i++) {
    water.advance(1 / 60, lean)
    furthest = Math.max(furthest, water.angle())
  }
  assert.ok(furthest > 0.9, `${furthest}`)
  // Not quite to 45°, for the sake of phones lying flat.
  assert.ok(water.angle() > 0.6 && water.angle() < Math.PI / 4, `${water.angle()}`)
  const settled = createSlosh()
  settled.settle(lean)
  assert.ok(Math.abs(settled.angle() - water.angle()) < 1e-3)
})

test('calm water neither swings past nor gets choppy', () => {
  const water = createSlosh(true)
  water.stir(1)
  water.shove(5)
  for (let i = 0; i < 300; i++) {
    water.advance(1 / 60, {x: 0.5, y: -0.5})
    assert.ok(water.angle() < Math.atan2(0.5, 0.7) + 1e-6)
  }
  assert.equal(water.chop(), 0)
})

test('a jolt stirs it up, and it calms down again', () => {
  const water = createSlosh()
  water.advance(1 / 60, DOWN)
  assert.equal(water.chop(), 0)
  water.advance(1 / 60, {x: 2, y: -1})
  assert.ok(water.chop() > 0.5)
  for (let i = 0; i < 600; i++) water.advance(1 / 60, DOWN)
  assert.ok(water.chop() < 0.01 && Math.abs(water.angle()) < 0.01)
})

test('a phone lying flat has its water at the bottom, and one upside down at the top', () => {
  const water = createSlosh()
  for (let i = 0; i < 1200; i++) water.advance(1 / 60, {x: 0.02, y: 0})
  assert.ok(Math.abs(water.angle()) < 0.15)
  for (let i = 0; i < 1200; i++) water.advance(1 / 60, {x: 0.02, y: 1})
  assert.ok(Math.abs(Math.abs(water.angle()) - Math.PI) < 0.1, `${water.angle()}`)
})

test('there is as much water whichever way the screen is turned', () => {
  const [width, height, n] = [1, 2.1, 400]
  for (const share of [0, 0.05, 0.3, 0.5, 0.8, 1]) {
    for (const angle of [0, 0.3, -0.7, Math.PI / 2, 2, Math.PI]) {
      const surface = surfaceAt(share, angle, width, height)
      let wet = 0
      for (let i = 0; i < n; i++) {
        for (let j = 0; j < n; j++) {
          const [x, y] = [((i + 0.5) / n - 0.5) * width, ((j + 0.5) / n - 0.5) * height]
          if (y * Math.cos(angle) - x * Math.sin(angle) < surface) wet++
        }
      }
      assert.ok(Math.abs(wet / n ** 2 - share) < 0.01, `${share} at ${angle}: ${wet / n ** 2}`)
    }
  }
})
