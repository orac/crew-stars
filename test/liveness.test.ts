import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHeard, createNapCheck} from '../src/liveness.ts'

test('someone is heard from lately until they’ve been quiet too long', () => {
  let time = 100
  const heard = createHeard<string>(() => time)
  assert.equal(heard.lately('a', 1000), false)
  assert.equal(heard.when('a'), -Infinity)
  heard.hear('a')
  time += 999
  assert.ok(heard.lately('a', 1000))
  time += 1
  assert.equal(heard.lately('a', 1000), false)
  assert.equal(heard.quietFor('a'), 1000)
  heard.hear('a', 400)
  assert.equal(heard.quietFor('a'), 400)
  heard.forget('a')
  assert.equal(heard.quietFor('a'), Infinity)
})

test('a long gap between stirrings was a nap, noticed once', () => {
  let time = 0
  const nap = createNapCheck(() => time, 2500)
  time = 2500
  assert.equal(nap.slept(), false)
  nap.stir()
  time = 5001
  assert.equal(nap.slept(), true)
  assert.equal(nap.slept(), false)
  // Merely asking doesn’t count as stirring.
  time += 1500
  assert.equal(nap.slept(), false)
  time += 1500
  assert.equal(nap.slept(), true)
})
