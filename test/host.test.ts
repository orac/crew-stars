import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createHost, TUNING} from '../src/game/host.ts'
import {KINDS} from '../src/game/kinds.ts'
import type {Down, Panel} from '../src/game/protocol.ts'
import {consistentlyFast, consistentlyMissed} from '../src/game/stats.ts'
import {controlNames} from '../src/game/words.ts'

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}

type Level = Extract<Down, {t: 'level'}>
type Bots = {
  /** Seconds to carry out an order, or null to ignore it. */
  react: (level: number) => number | null
  nudge?: boolean
}

/** Plays with bots that hear every order. Returns what they were sent. */
const play = (crew: string[], seed: number, bots: Bots, maxLevel: number, maxSeconds = 3000) => {
  const random = seeded(seed)
  const panels = new Map<string, Panel>()
  const log: {to: string; message: Down}[] = []
  const pending: {at: number; run: () => void}[] = []
  let now = 0
  let level = 0
  let finished = false

  const host = createHost((to, message) => {
    log.push({to, message})
    if (message.t === 'level') {
      level = message.level
      if (level > maxLevel) finished = true
      panels.set(to, message.panel)
    } else if (message.t === 'order') {
      const wait = bots.react(level)
      if (wait === null) return
      for (const [player, {controls}] of panels) {
        for (const control of controls) {
          if (!message.text.includes(control.name)) continue
          const info = KINDS[control.kind]
          const digits = /[\d-]+(?= on)/.exec(message.text)?.[0].replaceAll('-', '')
          const notes = /[A-G]–[A-G]–[A-G]/.exec(message.text)?.[0].replaceAll('–', '')
          const value =
            control.kind === 'keypad' ? digits!
            : control.kind === 'notes' ? notes!
            : control.options.find(option => info.order(control.name, option) === message.text)!
          pending.push({at: now + wait, run: () => host.receive(player, {t: 'act', control: control.id, value})})
        }
      }
    } else if (message.t === 'status' && message.gauge !== null && bots.nudge) {
      const {gauge} = panels.get(to)!
      const middle = (gauge!.low + gauge!.high) / 2
      const nudger = [...panels].find(([, panel]) => panel.nudger?.id === gauge!.id)![0]
      if (Math.abs(message.gauge - middle) > 0.1) {
        const up = message.gauge < middle
        pending.push({at: now, run: () => host.receive(nudger, {t: 'nudge', gauge: gauge!.id, up})})
      }
    } else if (message.t === 'report' && message.report.cleared) {
      pending.push({at: now, run: () => host.receive(to, {t: 'ready'})})
    }
  }, random)

  host.setPresent(crew)
  host.start()
  while (!host.isOver() && !finished && now < maxSeconds) {
    now += 0.1
    host.tick(0.1)
    for (const item of pending.splice(0)) {
      if (item.at <= now) item.run()
      else pending.push(item)
    }
  }
  return {log, level, now, host}
}

for (const size of [1, 2, 3, 5, 8]) {
  test(`a competent crew of ${size} gets through ten levels`, () => {
    const crew = Array.from({length: size}, (_, i) => `p${i}`)
    const {log, level} = play(crew, size, {react: () => 4, nudge: true}, 10)
    assert.equal(level, 11)

    const kinds = new Set<string>()
    for (const {message} of log) {
      if (message.t !== 'level') continue
      message.panel.controls.forEach(({kind}) => kinds.add(kind))
      const cells = message.panel.controls.reduce(
        (sum, {kind}) =>
          sum + (kind === 'trace' && message.panel.rows > 2 ? 4 : KINDS[kind].wide ? 2 : 1), 0)
      assert.equal(cells, message.panel.rows * 2, 'panel is exactly full')
      const {controls} = message.panel
      assert.equal(new Set(controls.map(({kind}) => kind)).size, controls.length, 'no repeats')
    }
    assert.equal(kinds.size, Object.keys(KINDS).length, 'every kind turns up')
  })
}

test('a crew that ignores everything loses the first level and hears why', () => {
  const {log, level} = play(['a', 'b'], 1, {react: () => null}, 5)
  assert.equal(level, 1)
  const last = log.at(-1)!.message
  assert.ok(last.t === 'report' && !last.report.cleared)
  assert.ok(last.t === 'report' && last.report.stats.every(({missed, done}) => missed && !done))
})

test('each gauge is watched and nudged by different people', () => {
  const {log} = play(['a', 'b', 'c'], 4, {react: () => 3, nudge: true}, 8)
  const levels = log.filter((entry): entry is {to: string; message: Level} => entry.message.t === 'level')
  const watchers = levels.filter(({message}) => message.panel.gauge)
  assert.ok(watchers.length)
  for (const {to, message} of watchers) {
    assert.ok(message.level >= 2)
    const nudgers = levels.filter(
      other => other.message.level === message.level && other.message.panel.nudger?.id === message.panel.gauge!.id)
    assert.equal(nudgers.length, 1)
    assert.notEqual(nudgers[0].to, to)
  }
})

test('orders never ask for a setting the control already has', () => {
  const settings = new Map<string, string>()
  const sent: Down[] = []
  const host = createHost((_, message) => {
    sent.push(message)
    if (message.t === 'level')
      message.panel.controls.forEach(({name, state}) => settings.set(name, state))
    if (message.t === 'order')
      for (const [name, state] of settings)
        if (state && message.text.includes(name))
          assert.ok(!message.text.endsWith(` ${state}`) && !message.text.startsWith(`Switch ${state} `), message.text)
  }, seeded(9))
  host.setPresent(['a', 'b'])
  host.start()
  for (let i = 0; i < 1500; i++) host.tick(0.1)
  assert.ok(sent.some(({t}) => t === 'order'))
})

test('losing a player voids orders for their controls, and play goes on', () => {
  const sent: {to: string; message: Down}[] = []
  const host = createHost((to, message) => sent.push({to, message}), seeded(2))
  host.setPresent(['a', 'b'])
  host.start()
  for (let i = 0; i < TUNING.introSeconds * 10 + 20; i++) host.tick(0.1)
  sent.length = 0
  host.setPresent(['a'])
  for (let i = 0; i < 40; i++) host.tick(0.1)
  assert.ok(sent.every(({to}) => to === 'a'))
  assert.ok(!sent.some(({message}) => message.t === 'result' && message.outcome === 'missed'))
  assert.ok(sent.some(({message}) => message.t === 'order'))
})

test('verdicts need consistency, not a single fluke', () => {
  const stat = {kind: 'trace', seconds: 3, share: 0.2} as const
  assert.equal(consistentlyFast([{...stat, done: 1, missed: 0}]).length, 0)
  assert.equal(consistentlyFast([{...stat, done: 3, missed: 0}]).length, 1)
  assert.equal(consistentlyFast([{...stat, done: 3, missed: 1}]).length, 0)
  assert.equal(consistentlyMissed([{...stat, done: 0, missed: 1}]).length, 0)
  assert.equal(consistentlyMissed([{...stat, done: 2, missed: 2}]).length, 1)
})

test('control names are unique, even for a huge crew', () => {
  const names = controlNames(100, seeded(3))
  assert.equal(new Set(names).size, 100)
})

test('a phone that dozes through the end of a level still gets the report', () => {
  const sent: {to: string; message: Down}[] = []
  const panels = new Map<string, Panel>()
  const host = createHost((to, message) => {
    sent.push({to, message})
    if (message.t === 'level') panels.set(to, message.panel)
  }, seeded(5))
  host.setPresent(['a'])
  host.start()
  host.setPresent(['a', 'late'])
  assert.ok(sent.some(({to, message}) => to === 'late' && message.t === 'busy'))
  const cleared = () => sent.some(({message}) => message.t === 'report' && message.report.cleared)
  for (let i = 0; i < 6000 && !cleared() && !host.isOver(); i++) {
    host.tick(0.1)
    const order = sent.findLast(({message}) => message.t === 'order')?.message
    for (const control of panels.get('a')!.controls) {
      if (order?.t !== 'order' || !order.text.includes(control.name)) continue
      const digits = order.text.match(/\d(?:-\d)+/)?.[0].replaceAll('-', '')
      const notes = order.text.match(/[A-G]–[A-G]–[A-G]/)?.[0].replaceAll('–', '')
      const value = digits ?? notes ?? control.options.find(
        option => KINDS[control.kind].order(control.name, option) === order.text)!
      host.receive('a', {t: 'act', control: control.id, value})
    }
  }
  assert.ok(cleared())
  host.setPresent([])
  sent.length = 0
  host.setPresent(['a'])
  assert.deepEqual(sent.map(({message}) => message.t), ['report'])
})
