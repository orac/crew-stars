import assert from 'node:assert/strict'
import {test} from 'node:test'

// A phone with Safari, as far as sound.ts can tell.
const listeners = new Map<string, () => void>()
const contexts: FakeContext[] = []
let wakes = false
class FakeContext {
  state = 'suspended'
  constructor() { contexts.push(this) }
  async resume() { if (wakes) this.state = 'running' }
  async close() { this.state = 'closed' }
}
const players: FakeAudio[] = []
class FakeAudio {
  paused = true
  loop = false
  src: string
  constructor(src: string) {
    this.src = src
    players.push(this)
  }
  setAttribute() {}
  async play() { this.paused = false }
  pause() { this.paused = true }
}
const page = {hidden: false, addEventListener: (type: string, listener: () => void) => listeners.set(type, listener)}
const stubs = {
  addEventListener: page.addEventListener, document: page, AudioContext: FakeContext, Audio: FakeAudio,
  navigator: {vendor: 'Apple Computer, Inc.', maxTouchPoints: 5, audioSession: {type: 'auto'}}
}
for (const [name, value] of Object.entries(stubs)) {
  Object.defineProperty(globalThis, name, {value, configurable: true, writable: true})
}
await import('../src/game/sound.ts')
const tap = () => ['touchend', 'pointerup', 'mousedown', 'click'].forEach(type => listeners.get(type)!())

test('sound waits for a touch that the browser will count, and replaces a context that never wakes', t => {
  let now = 5000
  t.mock.method(performance, 'now', () => now)
  assert.ok(!listeners.has('pointerdown') && !listeners.has('touchstart'))
  tap()
  assert.equal(contexts.length, 1)
  now += 5000
  wakes = true
  tap()
  assert.deepEqual(contexts.map(({state}) => state), ['closed', 'running'])
  now += 5000
  tap()
  assert.equal(contexts.length, 2)
})

test('an iPhone is kept from dropping sounds, but only while the page is in view', () => {
  assert.equal(stubs.navigator.audioSession.type, 'playback')
  const [player] = players
  assert.ok(players.length === 1 && player.loop && !player.paused)
  const file = Buffer.from(player.src.split(',')[1], 'base64')
  assert.equal(file.length, 8 + file.readUInt32LE(4))
  assert.ok(file.subarray(44).every(sample => sample === 128))
  page.hidden = true
  listeners.get('visibilitychange')!()
  assert.ok(player.paused)
  tap()
  assert.ok(!player.paused)
})
