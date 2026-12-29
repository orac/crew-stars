import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createMatcher, OUTLINES} from '../src/game/shapes.ts'
import {dealLevel, plan} from '../src/game/deal.ts'
import type {Career} from '../src/game/state.ts'
import {createHost, TUNING} from '../src/game/host.ts'
import {POINTS} from '../src/game/widgets/compass.ts'
import {CONTROLS, GAUGE_STYLES, GAUGES, type GaugeStyle} from '../src/game/widgets/index.ts'
import {DATES} from '../src/game/widgets/calendar.ts'
import {SHAPES} from '../src/game/widgets/trace.ts'
import {ask, cellsFor, control, deal, secondsFor, stepsFor} from '../src/game/widgets/widget.ts'
import type {Control, Down, Move, NudgerInfo, Panel, Up} from '../src/game/protocol.ts'
import {createIcons, ICONS} from '../src/game/icons.ts'
import {blankFilm, creep, wipe} from '../src/game/slime.ts'
import {createRope} from '../src/game/rope.ts'
import {createRecord, giveAwards, giveHonours, type Citation, type CrewRecord} from '../src/game/awards.ts'
import {blueskyLink, summarise} from '../src/game/share.ts'
import {depthOf} from '../src/game/depths.ts'
import {list} from '../src/game/list.ts'
import {controlNames} from '../src/game/words.ts'
import {labelled} from '../src/game/labels.ts'
import iconPairs from '../src/game/words/icon-pairs.txt?raw'
import iconTriplets from '../src/game/words/icon-triplets.txt?raw'
import labelPairs from '../src/game/words/label-pairs.txt?raw'
import labelTriplets from '../src/game/words/label-triplets.txt?raw'
import objects from '../src/game/words/objects.txt?raw'

const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32
}

const nameOf = (id: string) => `Name of ${id}`

/** What a nudger sends to move its gauge `by` this much: one that stays put says where it gets to. */
const moveBy = ({style, at}: NudgerInfo, by: number): Move => (GAUGES[style].stays ? {to: at + by} : {by})

/** What to do to this control to carry out an order, or undefined if it's for another. */
const valueFor = ({kind, name, options}: Control, text: string) => {
  const {digits, order} = CONTROLS[kind]
  const value =
    digits ? /\d(?:-\d)+/.exec(text)?.[0].replaceAll('-', '')
    : kind === 'notes' ? /[A-G]–[A-G]–[A-G]/.exec(text)?.[0].replaceAll('–', '')
    : options.find(option => order(name, option) === text)
  return value !== undefined && order(name, value) === text ? value : undefined
}

/** What a phone sends as its player does that, which for a tune is a note at a time. */
const actsFor = ({id, kind}: Control, value: string): Up[] =>
  stepsFor(CONTROLS[kind], value).map(step => ({t: 'act', control: id, value: step}))

/** The one order that takes two: it's for both dive keys, and says who has the other. */
const wantsKeys = (message: Down) => message.t === 'order' && message.text.startsWith('Turn keys with ')
const keyIn = ({controls}: Panel) => controls.find(({kind}) => kind === 'key')?.id

type Level = Extract<Down, {t: 'level'}>
type Bots = {
  /** Seconds to carry out an order, or null to ignore it. */
  react: (level: number) => number | null
  nudge?: boolean
  /** Seconds between the pair's turns. */
  keyGap?: number
  /** Seconds between changes of host. */
  migrate?: number
}

/** Plays with bots that hear every order. Returns what they were sent. */
const play = (crew: string[], seed: number, bots: Bots, maxLevel: number, first = 1, maxSeconds = 3000) => {
  const random = seeded(seed)
  const panels = new Map<string, Panel>()
  const log: {to: string; message: Down}[] = []
  const pending: {at: number; run: () => void}[] = []
  /** Each nudger's own idea of where it is. */
  const levers = new Map<string, NudgerInfo>()
  let now = 0
  let level = 0
  let finished = false

  const receive = (to: string, message: Down) => {
    log.push({to, message})
    if (message.t === 'level') {
      level = message.level
      if (level > maxLevel) finished = true
      panels.set(to, message.panel)
      if (message.panel.nudger) levers.set(to, {...message.panel.nudger})
      if (!message.ready) pending.push({at: now, run: () => host.receive(to, {t: 'drilled', level})})
    } else if (message.t === 'order') {
      const wait = bots.react(level)
      if (wait === null) return
      let turns = 0
      for (const [player, {controls}] of panels) {
        for (const control of controls) {
          if (wantsKeys(message) && control.kind === 'key') {
            const at = now + wait + turns++ * (bots.keyGap ?? 0)
            pending.push({at, run: () => host.receive(player, {t: 'act', control: control.id, value: 'TURNED'})})
          }
          const value = valueFor(control, message.text)
          if (value === undefined) continue
          for (const act of actsFor(control, value)) pending.push({at: now + wait, run: () => host.receive(player, act)})
        }
      }
    } else if (message.t === 'status' && message.gauge !== null && bots.nudge) {
      const {gauge} = panels.get(to)!
      const middle = (gauge!.low + gauge!.high) / 2
      const nudger = [...panels].find(([, panel]) => panel.nudger?.id === gauge!.id)![0]
      if (Math.abs(message.gauge - middle) > 0.1) {
        const amount = message.gauge < middle ? 0.07 : -0.07
        const lever = levers.get(nudger)!
        const move = moveBy(lever, amount)
        if ('to' in move) lever.at = Math.min(1, Math.max(0, move.to))
        pending.push({at: now, run: () => host.receive(nudger, {t: 'nudge', gauge: gauge!.id, ...move})})
      }
    }
  }
  let host = createHost(receive, nameOf, random)
  let migrations = 0

  host.setPresent(crew)
  host.start(first)
  while (!host.isOver() && !finished && now < maxSeconds) {
    now += 0.1
    host.tick(0.1)
    if (bots.migrate && now > (migrations + 1) * bots.migrate && !host.isOver()) {
      migrations++
      const saved = JSON.parse(JSON.stringify(host.save()))
      host = createHost(receive, nameOf, random)
      host.takeOver(saved, crew)
    }
    for (const item of pending.splice(0)) {
      if (item.at <= now) item.run()
      else pending.push(item)
    }
  }
  return {log, level, now, host, migrations}
}

for (const size of [2, 3, 5, 8]) {
  test(`a competent crew of ${size} gets through every level with something new`, () => {
    const crew = Array.from({length: size}, (_, i) => `p${i}`)
    const {log, level} = play(crew, size, {react: () => 4, nudge: true}, 26)
    assert.equal(level, 27)

    const kinds = new Set<string>()
    for (const {message} of log) {
      if (message.t !== 'level') continue
      message.panel.controls.forEach(({kind}) => kinds.add(kind))
      const cells = message.panel.controls.reduce(
        (sum, {kind}) => sum + cellsFor(CONTROLS[kind], message.panel.rows), 0)
      assert.equal(cells, message.panel.rows * 2, 'panel is exactly full')
      const {controls} = message.panel
      if (message.level > 1) assert.equal(new Set(controls.map(({kind}) => kind)).size, controls.length, 'no repeats')
    }
    // A pair both have gauges to mind from level 5, so may never have room for a calendar.
    if (size === 2) kinds.add('calendar')
    assert.equal(kinds.size, Object.keys(CONTROLS).length, 'every kind turns up')
  })
}

test('a crew that ignores everything loses the first level and hears why', () => {
  const {log, level} = play(['a', 'b'], 1, {react: () => null}, 5)
  assert.equal(level, 1)
  const last = log.at(-1)!.message
  assert.ok(last.t === 'over' && last.report.level === 1)
  assert.ok(last.t === 'over' && last.report.awards.length)
})

test('each gauge is watched and nudged by different people', () => {
  const {log} = play(['a', 'b', 'c'], 4, {react: () => 3, nudge: true}, 8)
  const levels = log.filter((entry): entry is {to: string; message: Level} => entry.message.t === 'level')
  const watchers = levels.filter(({message}) => message.panel.gauge)
  assert.ok(watchers.length)
  for (const {to, message} of watchers) {
    assert.ok(message.level >= 5)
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
          assert.ok(
            !message.text.endsWith(` ${state}`) &&
              !['Switch', 'Turn'].some(verb => message.text.startsWith(`${verb} ${state} `)),
            message.text)
  }, nameOf, seeded(9))
  host.setPresent(['a', 'b'])
  host.start()
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 1})
  for (let i = 0; i < 1500; i++) host.tick(0.1)
  assert.ok(sent.some(({t}) => t === 'order'))
})

test('losing a player voids orders for their controls, and play goes on', () => {
  const sent: {to: string; message: Down}[] = []
  // One where somebody has an order for c's controls by then.
  const host = createHost((to, message) => sent.push({to, message}), nameOf, seeded(1))
  host.setPresent(['a', 'b', 'c'])
  host.start()
  for (const id of ['a', 'b', 'c']) host.receive(id, {t: 'drilled', level: 1})
  for (let i = 0; i < TUNING.introSeconds * 10 + 20; i++) host.tick(0.1)
  sent.length = 0
  host.setPresent(['a', 'b'])
  for (let i = 0; i < 40; i++) host.tick(0.1)
  assert.ok(sent.every(({to}) => to !== 'c'))
  assert.ok(!sent.some(({message}) => message.t === 'result' && message.outcome === 'missed'))
  assert.ok(sent.some(({message}) => message.t === 'order'))
})

const gaugeRun = (offset: number, then = offset) => {
  // Level 5 with nobody pressing anything, and the needle held in one place.
  let info: Panel['gauge'] = null
  let nudger = ''
  let gauge = 0
  let progress = 0
  const host = createHost((to, message) => {
    if (message.t === 'level' && message.panel.gauge) info = message.panel.gauge
    if (message.t === 'level' && message.panel.nudger) nudger = to
    if (message.t === 'status') {
      gauge = message.gauge ?? gauge
      progress = message.progress
    }
  }, nameOf, seeded(6))
  host.setPresent(['a', 'b'])
  host.start(5)
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 5})
  const {low, high} = info!
  const history: number[] = []
  for (let i = 0; i < TUNING.introSeconds * 10 + 100; i++) {
    const goal = (low + high) / 2 + (i < TUNING.introSeconds * 10 + 40 ? offset : then) * (high - low) / 2
    host.tick(0.1)
    host.receive(nudger, {t: 'nudge', gauge: info!.id, by: goal - gauge})
    history.push(progress)
  }
  return history
}

test('a centred gauge speeds the dive up, more than one near the edge', () => {
  const centred = gaugeRun(0).at(-1)!
  const edge = gaugeRun(0.8).at(-1)!
  assert.ok(centred > edge && edge >= 0, `${centred} > ${edge}`)
  assert.ok(centred > 0.4)
})

test('a gauge out of the zone undoes progress, but never below nothing', () => {
  assert.equal(gaugeRun(1.8).at(-1), 0)
})

test('a needle has a moment outside before it undoes progress', () => {
  const history = gaugeRun(0, 1.8)
  const best = Math.max(...history)
  // When it stopped adding anything, and when it began to take it away.
  const [left, falling] = [history.indexOf(best), history.lastIndexOf(best)]
  assert.ok(Math.abs((falling - left) / 10 - TUNING.gaugeGrace) < 0.35, `${(falling - left) / 10} s`)
  assert.ok(history.at(-1)! < best)
  // However short of time an order is, it still has longer than that.
  const quickest = Math.min(...Object.values(CONTROLS).map(({seconds}) => seconds)) * TUNING.pace(99, 2)
  assert.ok(TUNING.gaugeGrace < quickest / 2)
})

test('a small crew starts out with less time for each order, but ends up with the same', () => {
  /** The time given for every first-level order, as a multiple of what its kind allows. */
  const paces = (size: number) => {
    const {log, host} = play(Array.from({length: size}, (_, i) => `p${i}`), size, {react: () => null}, 1, 1, 12)
    const {crew} = host.save().level
    const panels = crew.flatMap(({panel}) => panel.controls)
    const orders = log.flatMap(({message}) => (message.t === 'order' ? [message] : []))
    assert.ok(orders.length >= size)
    return orders.map(({text, ms}) => {
      const {kind, digits} = panels.find(control => valueFor(control, text) !== undefined)!
      return ms / 1000 / secondsFor(CONTROLS[kind], digits)
    })
  }
  for (const [size, expected] of [[2, 1.05], [3, 1.225], [4, 1.4], [8, 1.4]]) {
    for (const pace of paces(size)) assert.ok(Math.abs(pace - expected) < 1e-9, `${size} players: ${pace}`)
  }
  assert.equal(TUNING.pace(30, 2), TUNING.pace(30, 4))
})

test('gauges and dive keys come in when they should', () => {
  for (const crew of [2, 3, 4, 6, 8]) {
    const counts = Array.from({length: 17}, (_, level) => TUNING.gauges(level, crew, false))
    assert.ok(counts.slice(0, 5).every(count => count === 0))
    assert.ok(counts.slice(5, 10).every(count => count === 1))
    assert.ok(counts.slice(10, 13).every(count => count === Math.min(2, Math.floor(crew / 2))))
    assert.equal(TUNING.gauges(10, crew, true), 1)
  }
  // Even with so few that they could all be busy learning about gauges.
  for (const crew of [['a', 'b'], ['a', 'b', 'c'], ['a', 'b', 'c', 'd', 'e']]) {
    for (let seed = 0; seed < 5; seed++) {
      const {log} = play(crew, seed, {react: () => 1, nudge: true, keyGap: 0.3}, 7)
      const taught = log.flatMap(({to, message}) =>
        message.t === 'level' && message.level === 7 && message.drills.includes('key') ? [to] : [])
      assert.equal(new Set(taught).size, 2, `${crew.length} players: ${taught}`)
      assert.ok(!log.some(({message}) => message.t === 'level' && message.level < 7 && keyIn(message.panel)))
    }
  }
})

test('dive keys are dealt and drilled in pairs, until everyone has met them, and now and then after that', () => {
  for (const size of [2, 3, 5, 8]) {
    const crew = Array.from({length: size}, (_, i) => `p${i}`)
    const learnt = new Set<string>()
    let [withKeys, without] = [0, 0]
    for (let seed = 0; seed < 3; seed++) {
      learnt.clear()
      const {log} = play(crew, seed, {react: () => 3, nudge: true}, 25)
      const levels = Map.groupBy(
        log.flatMap(({to, message}) => (message.t === 'level' ? [{to, message}] : [])), ({message}) => message.level)
      for (const [level, dealt] of levels) {
        const pair = dealt.filter(({message}) => keyIn(message.panel))
        assert.ok(pair.length === 0 || pair.length === 2, `${pair.length} keys`)
        for (const {to, message} of dealt) {
          const other = pair.find(({to: other}) => other !== to)
          assert.equal(message.partner, pair.some(({to: one}) => one === to) ? `Name of ${other!.to}` : null)
        }
        // If it's new to either then both practise, as nobody can by themselves.
        const isNew = pair.some(({to}) => !learnt.has(to))
        for (const {message} of pair) assert.equal(message.drills.includes('key'), isNew)
        pair.forEach(({to}) => learnt.add(to))
        if (level > 15) pair.length ? withKeys++ : without++
      }
      assert.equal(learnt.size, size)
    }
    assert.ok(withKeys && without, `${withKeys} levels with keys and ${without} without`)
  }
})

test('dive keys work together, and only together', () => {
  const together = play(['a', 'b', 'c'], 3, {react: () => 3, nudge: true, keyGap: 0.3}, 14, 9)
  const apart = play(['a', 'b', 'c'], 3, {react: () => 3, nudge: true, keyGap: 1.5}, 14, 9)
  const count = ({log}: typeof apart, matches: (message: Down) => boolean) => log.filter(({message}) => matches(message)).length
  const isDesync = ({t}: Down) => t === 'desync'
  assert.ok(count(together, wantsKeys) >= 2)
  assert.equal(count(together, isDesync), 0)
  // Each time, both hear of it.
  assert.ok(count(apart, isDesync) >= 2 && count(apart, isDesync) % 2 === 0)
})

test('only one of the pair is told to turn their dive keys, and the other gets orders as usual', () => {
  let [asked, meanwhile] = [0, 0]
  for (let seed = 0; seed < 5; seed++) {
    const {log} = play(['a', 'b', 'c'], seed, {react: () => 6, nudge: true}, 14, 9)
    const partners = new Map<string, string | null>()
    let holder: string | null = null
    for (const {to, message} of log) {
      if (message.t === 'level') {
        partners.set(to, message.partner)
        holder = null
      } else if (wantsKeys(message)) {
        assert.equal(holder, null, 'never two at once')
        assert.ok(message.t === 'order' && message.text === `Turn keys with ${partners.get(to)}!`)
        holder = to
        asked++
      } else if (message.t === 'result' && to === holder) holder = null
      else if (message.t === 'order' && holder && partners.get(holder) === nameOf(to)) meanwhile++
    }
  }
  assert.ok(asked > 5 && meanwhile > 0, `${asked} orders for the keys, and ${meanwhile} meanwhile`)
})

/** At level 7, where `one` and `other` have the dive key to learn, and anybody else is ready. */
const keyDrill = (crew: string[]) => {
  const game = session(3)
  const {host, sent, levels} = game
  host.setPresent(crew)
  host.start(7)
  const [one, other, ...rest] = crew.toSorted(
    (a, b) => Number(levels(b)[0].drills.includes('key')) - Number(levels(a)[0].drills.includes('key')))
  for (const player of rest) host.receive(player, {t: 'drilled', level: 7})
  sent.length = 0
  const turn = (player: string) => {
    const {seats, level} = host.save()
    const {panel} = level.crew.find(({seat}) => seats[seat].occupant === player)!
    host.receive(player, {t: 'act', control: keyIn(panel)!, value: 'TURNED'})
  }
  return {...game, one, other, turn}
}

test('the drill for a dive key takes two, at once', () => {
  const {host, wait, got, sent, one, other, turn} = keyDrill(['a', 'b'])
  // Twice over by one person doesn't count.
  turn(one)
  turn(one)
  wait(TUNING.keyWindow + 0.2)
  assert.ok(got(one, 'desync') && got(other, 'desync'))
  assert.ok(!got(one, 'nice') && !got(other, 'nice'))
  turn(other)
  wait(TUNING.keyWindow - 0.2)
  turn(one)
  assert.ok(got(one, 'nice') && got(other, 'nice'))
  // It was only practice.
  const {level} = host.save()
  assert.deepEqual([level.record.keyPairs, level.record.people, level.progress], [[], [], 0])
  for (const player of [one, other]) host.receive(player, {t: 'drilled', level: 7})
  wait(0.1)
  assert.ok(sent.some(({message}) => message.t === 'dive'))
})

test('nobody is stuck in the drill for a dive key without the other', () => {
  // Gone, with enough others for the level to carry on.
  const left = keyDrill(['a', 'b', 'c'])
  left.host.setPresent(['a', 'b', 'c'].filter(id => id !== left.other))
  left.turn(left.one)
  assert.ok(left.got(left.one, 'nice'))

  // Already done, as when a reload loses track of it.
  const done = keyDrill(['a', 'b'])
  done.host.receive(done.other, {t: 'drilled', level: 7})
  done.turn(done.one)
  assert.ok(done.got(done.one, 'nice'))

  // But with nobody else here, the level is at a standstill, and there's no skipping it.
  const alone = keyDrill(['a', 'b'])
  alone.host.setPresent([alone.one])
  alone.turn(alone.one)
  alone.wait(2)
  assert.ok(!alone.got(alone.one, 'nice') && !alone.got(alone.one, 'desync'))
})

test('whoever does something nobody asked for is told, but not for putting a control back where it was', () => {
  const {host, sent, levels, wait} = session(4)
  host.setPresent(['a', 'b'])
  host.start(1)
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 1})
  wait(1)
  const {controls} = levels('a')[0].panel
  const strays = () => sent.flatMap(({to, message}) => (message.t === 'stray' ? [{to, control: message.control}] : []))
  const {id: buttons, options: [verb]} = controls.find(({kind}) => kind === 'actions')!
  host.receive('a', {t: 'act', control: buttons, value: verb})
  assert.deepEqual(strays(), [{to: 'a', control: buttons}])

  const {id, options, state} = controls.find(({kind}) => CONTROLS[kind].stateful && !CONTROLS[kind].gradual)!
  host.receive('a', {t: 'act', control: id, value: state})
  assert.equal(strays().length, 1)
  host.receive('a', {t: 'act', control: id, value: options.find(option => option !== state)!})
  assert.deepEqual(strays()[1], {to: 'a', control: id})
})

test('getting an order wrong is a mistake, and it can still be done right', () => {
  /** Too many, a digit out, or simply another. */
  const wrongly = ({kind, options, state}: Control, value: string) =>
    kind === 'pump' || kind === 'crank' ? `${Number(value) + 1}`
    : CONTROLS[kind].digits ? value.slice(0, -1) + (Number(value.at(-1)) + 1) % 10
    : options.find(option => option !== value && option !== state)!
  const wanted = new Set(['pump', 'crank', 'keypad', 'phone', 'safe', 'gearstick', 'automatic', 'actions', 'clock', 'compass'])
  for (let seed = 0; seed < 300 && wanted.size; seed++) {
    const {host, sent, levels, wait} = session(seed)
    host.setPresent(['a', 'b'])
    host.start(16)
    for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 16})
    wait(TUNING.introSeconds + 0.5)
    const orders = sent.flatMap(({message}) => (message.t === 'order' ? [message.text] : []))
    const dealt = ['a', 'b'].flatMap(owner => levels(owner)[0].panel.controls.map(control => ({owner, control})))
    for (const text of orders) for (const {owner, control} of dealt) {
      const value = valueFor(control, text)
      if (value === undefined || !wanted.delete(control.kind)) continue
      sent.length = 0
      host.receive(owner, {t: 'act', control: control.id, value: wrongly(control, value)})
      // Those that have to go by way of wrong settings are let off.
      const isLetOff = control.kind === 'clock' || control.kind === 'compass'
      assert.deepEqual(sent, isLetOff ? [] : [{to: owner, message: {t: 'stray', control: control.id}}], control.kind)
      host.receive(owner, {t: 'act', control: control.id, value})
      assert.deepEqual(sent.at(-1), {to: owner, message: {t: 'nice', control: control.id}}, control.kind)
    }
  }
  assert.deepEqual([...wanted], [])
})

test('a tune is judged on every note', () => {
  /** An order for a tune, and what comes of each note played: right so far, wrong, or done. */
  const recital = () => {
    for (let seed = 0; seed < 300; seed++) {
      const {host, sent, levels, wait} = session(seed)
      host.setPresent(['a', 'b'])
      host.start(8)
      for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 8})
      wait(TUNING.introSeconds + 0.5)
      const orders = sent.flatMap(({message}) => (message.t === 'order' ? [message.text] : []))
      for (const owner of ['a', 'b']) {
        const control = levels(owner)[0].panel.controls.find(({kind}) => kind === 'notes')
        const tune = control && orders.map(text => valueFor(control, text)).find(value => value !== undefined)
        if (!tune) continue
        const play = (notes: string) => [...notes].map(value => {
          const before = sent.length
          host.receive(owner, {t: 'act', control: control.id, value})
          const news = sent.slice(before).filter(({to}) => to === owner).map(({message}) => message.t)
          return news.includes('stray') ? '✗' : news.includes('nice') ? '✓' : '·'
        }).join('')
        const wrong = [...'CDEFG'].find(note => !tune.includes(note))!
        return {play, wait, one: tune[0], two: tune[1], three: tune[2], wrong}
      }
    }
    throw new Error('Nobody was asked for a tune')
  }
  const hear = (notes: (tune: ReturnType<typeof recital>) => string) => {
    const tune = recital()
    return tune.play(notes(tune))
  }
  // Done on the third note, after which there's nothing left to play.
  assert.equal(hear(({one, two, three, wrong}) => one + two + three + wrong), '··✓✗')
  assert.equal(hear(({wrong}) => wrong + wrong + wrong), '✗✗✗')
  // A slip costs one, whether it's before, between or after, and then it's from the top.
  assert.equal(hear(({one, two, three, wrong}) => wrong + one + two + three), '✗··✓')
  assert.equal(hear(({one, two, three, wrong}) => one + wrong + one + two + three), '·✗··✓')
  assert.equal(hear(({one, two, three, wrong}) => one + two + wrong + one + two + three), '··✗··✓')
  assert.equal(hear(({one, two, three, wrong}) => one + wrong + two + three), '·✗✗✗')
  // One too many is a mistake even if it's a right note, though it may do as a fresh start.
  assert.equal(hear(({one, two, three}) => one + one + two + three), '·✗·✓')
  assert.equal(hear(({one, two, three}) => one + two + one + two + three), '··✗·✓')
  assert.equal(hear(({one, two, three}) => one + two + two + three), '··✗✗')
  // Or they can start afresh after it, which costs nothing more, but only the once.
  assert.equal(hear(({one, two, three}) => one + two + one + one + two + three), '··✗··✓')
  assert.equal(hear(({one, two, three}) => one + one + one + two + three), '·✗··✓')
  assert.equal(hear(({one, two, three}) => one + two + one + one + one + two + three), '··✗·✗·✓')
  assert.equal(hear(({one, two, three, wrong}) => one + wrong + one + one + two + three), '·✗·✗·✓')
  // However long it takes.
  const {play, wait, one, two, three} = recital()
  assert.equal(play(one), '·')
  wait(5)
  assert.equal(play(two + three), '·✓')
})

/** Two players under way at `level`, and the orders they hold, with what operates the control each is for. */
const ordered = (seed: number, level: number) => {
  const game = session(seed)
  const {host, sent, wait} = game
  host.setPresent(['a', 'b'])
  host.start(level)
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level})
  wait(TUNING.introSeconds + 0.8)
  const orders = () => {
    const {seats, level: {crew}} = host.save()
    return crew.flatMap(({task}) => {
      if (task.t !== 'order') return []
      const {kind} = crew.find(({seat}) => seat === task.owner)!.panel.controls.find(({id}) => id === task.control)!
      const operate = (value: string) => host.receive(seats[task.owner].occupant, {t: 'act', control: task.control, value})
      const steps = stepsFor(CONTROLS[kind], task.value)
      return [{...task, kind, operate, steps, carryOut: () => steps.forEach(operate)}]
    })
  }
  const strays = () => sent.filter(({message}) => message.t === 'stray').length
  /** Lets all of these run out, and no more. */
  const miss = (those: ReturnType<typeof orders>) =>
    wait(Math.max(...those.map(({allowed, elapsed}) => allowed - elapsed)) + TUNING.grace + 0.2)
  return {...game, orders, strays, miss}
}

test('doing an order too late is no further mistake, but doing it again is', () => {
  const kinds = new Set<string>()
  for (let seed = 0; seed < 120; seed++) {
    const {host, orders, strays, miss} = ordered(seed, 16)
    const [order] = orders()
    miss([order])
    const {hull} = host.save().level
    assert.ok(hull < 100)
    order.carryOut()
    assert.equal(strays(), 0, order.kind)
    assert.equal(host.save().level.hull, hull)
    kinds.add(order.kind)
    // Unless it's stayed where it was put, or been asked for again.
    if (CONTROLS[order.kind].stateful || CONTROLS[order.kind].change || CONTROLS[order.kind].gradual) continue
    if (orders().some(({control}) => control === order.control)) continue
    order.carryOut()
    assert.ok(strays() > 0, order.kind)
  }
  assert.ok(kinds.size > 12, [...kinds].join())
})

test('an order that ran out is forgotten once its owner has done another in time', () => {
  let tried = 0
  for (let seed = 0; seed < 200; seed++) {
    const {orders, strays, miss, wait} = ordered(seed, 1)
    const [late] = orders()
    if (late.kind !== 'actions') continue
    miss([late])
    wait(TUNING.breather + 0.3)
    const next = orders().find(({owner, control}) => owner === late.owner && control !== late.control)
    if (!next) continue
    tried++
    next.carryOut()
    assert.equal(strays(), 0)
    late.carryOut()
    assert.equal(strays(), 1)
  }
  assert.ok(tried > 3, `${tried}`)
})

test('a tune that ran out half way can be finished, and one started late is judged as usual', () => {
  let tried = 0
  for (let seed = 0; seed < 800 && tried < 4; seed++) {
    const {orders, strays, miss} = ordered(seed, 8)
    const tune = orders().find(({kind}) => kind === 'notes')
    if (!tune) continue
    tried++
    tune.operate(tune.steps[0])
    miss([tune])
    if (tried % 2) {
      tune.steps.slice(1).forEach(tune.operate)
      assert.equal(strays(), 0)
    } else {
      tune.operate([...'CDEFG'].find(note => !tune.steps.includes(note))!)
      assert.equal(strays(), 1)
      tune.carryOut()
      assert.equal(strays(), 1)
    }
  }
  assert.equal(tried, 4)
})

test('turning the dive keys too late is no further mistake for either of the pair', () => {
  for (let seed = 0; seed < 100; seed++) {
    const {host, orders, strays, miss, wait} = ordered(seed, 14)
    wait(TUNING.firstKeys + 1)
    // Wait for whoever's next to be given them.
    for (let i = 0; i < 300 && !host.isOver() && !orders().some(({kind}) => kind === 'key'); i++) {
      orders().forEach(({carryOut}) => carryOut())
      wait(0.1)
    }
    const keys = orders().find(({kind}) => kind === 'key')
    if (!keys) continue
    const before = strays()
    miss([keys])
    const {seats, level: {crew}} = host.save()
    const turn = () => crew.forEach(({seat, panel}) =>
      host.receive(seats[seat].occupant, {t: 'act', control: keyIn(panel)!, value: 'TURNED'}))
    turn()
    assert.equal(strays(), before)
    turn()
    assert.equal(strays(), before + 2)
    return
  }
  assert.fail('Nobody was asked to turn their keys')
})

test('nobody is asked to wipe a porthole before its slime is back, even if it was wiped for fun', () => {
  const kind = CONTROLS.scrub
  let asked = 0
  for (let seed = 0; seed < 800; seed++) {
    const portholes = new Map<string, {owner: string; name: string; wiped: number}>()
    let now = 0
    const host = createHost((to, message) => {
      if (message.t === 'level') {
        for (const {id, kind, name} of message.panel.controls) if (kind === 'scrub') portholes.set(id, {owner: to, name, wiped: -Infinity})
      } else if (message.t === 'order') {
        for (const {name, wiped} of portholes.values()) {
          if (kind.order(name, 'CLEAN') !== message.text) continue
          asked++
          assert.ok(now - wiped >= kind.recovery! - 0.2, `asked ${now - wiped} s after`)
        }
      }
    }, nameOf, seeded(seed))
    host.setPresent(['a', 'b'])
    host.start(9)
    for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 9})
    for (; now < 90 && !host.isOver(); now += 0.1) {
      host.tick(0.1)
      // Wiped now and then, asked for or not.
      for (const [id, porthole] of portholes) {
        if (now - porthole.wiped < 14) continue
        porthole.wiped = now
        host.receive(porthole.owner, {t: 'act', control: id, value: 'CLEAN'})
      }
    }
  }
  assert.ok(asked > 5, `${asked} orders`)
})

test('wiping slime clears a streak and piles it up beside it, and it can creep back', () => {
  const film = blankFilm(100, 60)
  film.thick.fill(0.5)
  const splat = blankFilm(100, 60)
  splat.thick.fill(0.5)
  const at = (x: number, y: number) => film.thick[y * film.width + x]
  wipe(film, {x: 20, y: 30}, {x: 80, y: 30}, 10)
  assert.ok(at(50, 30) < 0.1)
  assert.ok(Math.max(...Array.from({length: 8}, (_, i) => at(50, 39 + i))) > 0.7, 'no ridge')
  assert.equal(at(50, 5), 0.5)
  creep(film, splat, {x: 50, y: 30}, 14, 1)
  assert.equal(at(50, 30), 0.5)
})

/** What a drill teaches: the toggle and the lights are near enough the same. */
const learntFrom = (topic: string) => (topic === 'toggle' || topic === 'neon' ? ['toggle', 'neon'] : [topic])

test('a drill for the toggle or the lights brings both, there and then', () => {
  const drilled = new Set<string>()
  for (let seed = 0; seed < 60; seed++) {
    const {host, levels} = session(seed)
    host.setPresent(['a', 'b'])
    host.start()
    for (const player of ['a', 'b']) {
      const {drills, panel} = levels(player)[0]
      const [topic, ...others] = drills.filter(topic => learntFrom(topic).length > 1)
      assert.deepEqual(others, [])
      if (!topic) continue
      drilled.add(topic)
      const kinds = panel.controls.map(({kind}) => kind)
      assert.ok(kinds.includes('toggle') && kinds.includes('neon'), `${kinds}`)
      host.receive(player, {t: 'drilled', level: 1})
      const learnt = learntBy(host, player)!
      assert.ok(learnt.toggle === 1 && learnt.neon === 1)
    }
  }
  assert.equal(drilled.size, 2)
})

test('each player learns one new thing a level, or two at first, once, and only for what they have', () => {
  for (const size of [2, 3, 5, 8]) {
    for (let seed = 0; seed < 5; seed++) {
      const crew = Array.from({length: size}, (_, i) => `p${i}`)
      const {log} = play(crew, seed, {react: () => 3, nudge: true}, 15)
      const learnt = new Map(crew.map(id => [id, new Set<string>(['actions'])]))
      for (const {to, message} of log) {
        if (message.t !== 'level') continue
        const known = learnt.get(to)!
        const {drills, panel, level} = message
        // Buttons need no drill, so the very first panel has two things besides.
        assert.equal(drills.length, level === 1 ? 2 : 1, `${size} at level ${level}: ${drills}`)
        const duties = [panel.gauge, panel.nudger].flatMap(duty => duty ? [duty.style] : [])
        const own = new Set<string>([...panel.controls.map(({kind}) => kind), ...duties])
        for (const topic of drills) {
          // Someone who knows the dive key may have to help someone who doesn't.
          assert.ok((!known.has(topic) || topic === 'key') && own.has(topic), topic)
          for (const one of learntFrom(topic)) known.add(one)
        }
        for (const topic of own) assert.ok(known.has(topic), `${topic} without a drill`)
        // The easier relative comes first.
        for (const topic of known) {
          const after = topic in CONTROLS && CONTROLS[topic as keyof typeof CONTROLS].after
          if (after) assert.ok(known.has(after), `${topic} before ${after}`)
        }
      }
    }
  }
})

test('nobody dives until everyone present has done their drills', () => {
  const sent: {to: string; message: Down}[] = []
  const host = createHost((to, message) => sent.push({to, message}), nameOf, seeded(3))
  const dives = () => sent.filter(({message}) => message.t === 'dive').length
  const wait = () => { for (let i = 0; i < 100; i++) host.tick(0.1) }
  host.setPresent(['a', 'b', 'c'])
  host.start()
  host.receive('a', {t: 'drilled', level: 1})
  host.receive('b', {t: 'drilled', level: 7})
  wait()
  assert.equal(dives(), 0)
  assert.ok(!sent.some(({message}) => message.t === 'order'))
  host.receive('b', {t: 'drilled', level: 1})
  wait()
  assert.equal(dives(), 0)
  // Someone wandering off doesn't hold up the rest, and they can catch up.
  host.setPresent(['a', 'b'])
  wait()
  assert.equal(dives(), 2)
  host.setPresent(['a', 'b', 'c'])
  assert.deepEqual(sent.at(-1), {to: 'c', message: {t: 'dive', introMs: 0}})
})

test('someone who joins late is drilled on their own panel', () => {
  const levels: {to: string; message: Level}[] = []
  const host = createHost((to, message) => {
    if (message.t === 'level') levels.push({to, message})
    if (message.t === 'order') orders.push(message.text)
  }, nameOf, seeded(5))
  const orders: string[] = []
  host.setPresent(['a', 'b'])
  host.start(6)
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 6})
  host.setPresent(['a', 'b', 'c'])
  // Get to the end of the level by doing whatever anyone's asked.
  for (let i = 0; i < 4000 && levels.length < 5; i++) {
    host.tick(0.1)
    for (const text of orders.splice(0)) for (const {to, message} of levels.slice()) for (const control of message.panel.controls) {
      const value = valueFor(control, text)
      if (value !== undefined) for (const act of actsFor(control, value)) host.receive(to, act)
    }
  }
  const late = levels.find(({to}) => to === 'c')!
  assert.ok(late)
  // Like anyone's first level, however far down the rest have got.
  assert.deepEqual(new Set(['actions', ...late.message.drills]), new Set(late.message.panel.controls.map(({kind}) => kind)))
  assert.equal(late.message.drills.length, 2)
  const old = levels.find(({to, message}) => to === 'a' && message.level === 7)!
  assert.equal(old.message.drills.length, 1)
})

test('a game survives its host changing again and again', () => {
  for (const [size, migrate] of [[2, 11], [3, 7.3], [5, 17]]) {
    const crew = Array.from({length: size}, (_, i) => `p${i}`)
    const {log, level, migrations} = play(crew, size, {react: () => 3, nudge: true, migrate}, 11)
    assert.equal(level, 12)
    assert.ok(migrations > 15, `${migrations} migrations`)
    // Nobody is failed for an order that was lost on the way.
    assert.ok(!log.some(({message}) => message.t === 'result' && message.outcome === 'missed'))
  }
})

test('a copied game keeps its panels, settings, progress and hull', () => {
  const sent: {to: string; message: Down}[] = []
  const panels = new Map<string, Panel>()
  const first = createHost((to, message) => {
    if (message.t === 'level') panels.set(to, structuredClone(message.panel))
  }, nameOf, seeded(14))
  first.setPresent(['a', 'b', 'c'])
  first.start()
  for (const id of ['a', 'b', 'c']) first.receive(id, {t: 'drilled', level: 1})
  for (let i = 0; i < 300; i++) first.tick(0.1)
  const fader = panels.get('b')!.controls.find(({state}) => state)!
  const value = fader.options.find(option => option !== fader.state)!
  first.receive('b', {t: 'act', control: fader.id, value})
  const saved = first.save()
  assert.ok(saved.level.hull < 100)

  const second = createHost((to, message) => sent.push({to, message}), nameOf, seeded(13))
  second.takeOver(JSON.parse(JSON.stringify(saved)), ['b', 'c'])
  const panel = sent.flatMap(({to, message}) => (to === 'b' && message.t === 'level' ? [message.panel] : []))[0]
  assert.equal(panel.controls.find(({id}) => id === fader.id)!.state, value)
  assert.deepEqual(panel.controls.map(({name}) => name), panels.get('b')!.controls.map(({name}) => name))
  const later = second.save()
  assert.deepEqual(
    [later.level.hull, later.level.progress, later.level.number], [saved.level.hull, saved.level.progress, 1])
  assert.ok(sent.every(({to}) => to !== 'a'))

  // The old host comes back, and gets its own panel.
  second.setPresent(['a', 'b', 'c'])
  const back = sent.findLast(({to, message}) => to === 'a' && message.t === 'level')!.message as Level
  assert.deepEqual(back.panel.controls.map(({name}) => name), panels.get('a')!.controls.map(({name}) => name))
  assert.deepEqual(back.drills, [])
})

test('reloading the page gets you your old place, but nobody else’s', () => {
  const sent: {to: string; message: Down}[] = []
  const host = createHost((to, message) => sent.push({to, message}), nameOf, seeded(6))
  host.setPresent(['a', 'b'])
  host.start(8)
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 8})
  for (let i = 0; i < 100; i++) host.tick(0.1)
  const panelOf = (id: string) => sent.findLast(({to, message}) => to === id && message.t === 'level')?.message as Level | undefined
  const before = panelOf('b')!

  host.rejoin('b', 'thief')
  host.setPresent(['a', 'b', 'thief'])
  assert.equal(panelOf('thief'), undefined)

  host.setPresent(['a', 'newcomer'])
  host.rejoin('b', 'newcomer')
  host.setPresent(['a', 'newcomer'])
  assert.deepEqual(panelOf('newcomer')!.panel, before.panel)
  for (let i = 0; i < 100; i++) host.tick(0.1)
  assert.ok(sent.some(({to, message}) => to === 'newcomer' && message.t === 'order'))
  assert.ok(!JSON.stringify(host.save()).includes('"b"'))
})

test('it only ever gets deeper', () => {
  for (let level = 1; level < 40; level++) {
    assert.ok(depthOf(level + 1).fathoms > depthOf(level).fathoms)
    assert.ok(depthOf(level).note)
  }
})

test('awards go to those who stand out, and to nobody for a fluke', () => {
  const order = (holder: string, owner: string, elapsed: number) => ({
    holder, owner, elapsed, allowed: 20, value: '',
    control: {id: 'x', kind: 'dial', name: 'Moist Bagpipe', options: [], digits: 0, state: ''}
  } as const)
  const record = createRecord()
  record.done(order('a', 'b', 2))
  record.missed(order('b', 'a', 20))
  assert.deepEqual(giveAwards(record, nameOf, seeded(1)), [])

  for (let i = 0; i < 3; i++) {
    record.done(order('a', 'b', 2))
    record.missed(order('b', 'a', 20))
  }
  const awards = giveAwards(record, nameOf, seeded(1))
  assert.equal(new Set(awards.map(({who}) => who)).size, 2)
  assert.ok(awards.some(({why}) => why.includes('Moist Bagpipe') || why.includes('4 orders')))
})

/** An order for `giveAwards` to go by, done or missed. */
const job = (holder: string, owner: string, elapsed: number) =>
  ({holder, owner, elapsed, allowed: 20, control: {name: 'Moist Bagpipe'}})

test('nobody gets the same award twice, nor any couple, whatever it is called', () => {
  for (let seed = 0; seed < 20; seed++) {
    const random = seeded(seed)
    const past: Citation[] = []
    const whys: string[] = []
    for (let level = 0; level < 12; level++) {
      const record = createRecord()
      for (let i = 0; i < 4; i++) record.done(job('a', 'b', 2))
      record.missed(job('b', 'a', 20))
      // The same couple, but swapping places.
      const [watcher, nudger] = level % 2 ? ['a', 'b'] : ['b', 'a']
      record.gauge('wheel', watcher, nudger, 0.9, 20)
      record.gauge('wheel', watcher, nudger, -0.1, 1)
      record.keys([nudger, watcher], 'done')
      for (const {ids, why} of giveAwards(record, nameOf, random, past)) whys.push(`${[...ids].sort()}: ${why}`)
    }
    // One each for shouting and pressing, and two that they share.
    assert.deepEqual(whys.sort(), [
      'a,b: Kept the needle right where the engineers like it.',
      'a,b: Turned their keys as one, first time.',
      'a: 4 orders shouted, 4 obeyed at once. Passing whales have complained.',
      'b: Never missed, and dealt with the Moist Bagpipe in 2.0 seconds.'
    ])
  }
})

test('an award that someone has had can go to the next most deserving', () => {
  const past: Citation[] = []
  const cited = () => {
    const record = createRecord()
    for (let i = 0; i < 9; i++) record.stray('a')
    for (let i = 0; i < 7; i++) record.stray('b')
    return giveAwards(record, nameOf, seeded(1), past).map(({who}) => who)
  }
  assert.deepEqual([cited(), cited(), cited()], [['Name of a'], ['Name of b'], []])
})

test('the whole crew is rewarded for making no mistakes, and otherwise for missing nothing', () => {
  const given = (spoil?: (record: CrewRecord) => void) => {
    const record = createRecord()
    // Too slow to be worth an award, but not slow enough either.
    for (let i = 0; i < 4; i++) record.done(job('a', 'b', 11))
    record.keys(['a', 'b'], 'done')
    spoil?.(record)
    return giveAwards(record, nameOf, seeded(1)).filter(({ids}) => !ids.length)
  }
  const [flawless, ...more] = given()
  assert.equal(flawless.who, 'The whole crew')
  assert.ok(flawless.why.includes('not one mistake') && !more.length)
  for (const spoil of [
    (record: CrewRecord) => record.stray('a'),
    (record: CrewRecord) => record.keys(['a', 'b'], 'failed')
  ]) assert.deepEqual(given(spoil).map(({why}) => why.startsWith('All 4 orders')), [true])
  assert.deepEqual(given(record => record.missed(job('a', 'b', 20))), [])
  assert.deepEqual(given(record => record.keys(['a', 'b'], 'missed')), [])
  assert.deepEqual(giveAwards(createRecord(), nameOf, seeded(1)), [], 'for doing nothing')
})

test('each style of gauge has its own award for the whole crew, for never leaving the green', () => {
  const past: Citation[] = []
  const given = (style: GaugeStyle, out: number, citations: Citation[] = []) => {
    const record = createRecord()
    record.missed(job('a', 'b', 20))
    record.gauge(style, 'a', 'b', 0.2, 30)
    // Another pair's gauge of the same style counts just as much.
    record.gauge(style, 'c', 'd', 0.2, 30)
    if (out) record.gauge(style, 'c', 'd', -0.1, out)
    return giveAwards(record, nameOf, seeded(1), citations).filter(({ids}) => !ids.length).map(({why}) => why)
  }
  const whys = GAUGE_STYLES.flatMap(style => {
    assert.deepEqual(given(style, 0.1), [])
    return given(style, 0, past)
  })
  assert.equal(new Set(whys).size, GAUGE_STYLES.length)
  for (const style of GAUGE_STYLES) assert.deepEqual(given(style, 0, past), [], 'only once a game')
})

test('awards given are remembered over a whole game, even by a new host', () => {
  let team = 0
  for (const migrate of [undefined, 20]) {
    for (let seed = 0; seed < 4; seed++) {
      const {host} = play(['a', 'b', 'c'], seed, {react: () => 3, nudge: true, migrate}, 12)
      const {citations} = host.save()
      const keys = citations.map(({award, ids}) => `${award} ${[...ids].sort()}`)
      assert.ok(keys.length > 3)
      assert.equal(new Set(keys).size, keys.length)
      team += citations.filter(({ids}) => !ids.length).length
    }
  }
  assert.ok(team > 0)
})

test('a crew meets gauges one pair at a time, however big it is', () => {
  for (const size of [2, 5, 8]) {
    const crew = Array.from({length: size}, (_, i) => `p${i}`)
    for (let seed = 0; seed < 5; seed++) {
      const {log} = play(crew, seed, {react: () => 1, nudge: true}, 11)
      const counts = new Map<number, Set<string>>()
      for (const {message} of log) {
        if (message.t !== 'level' || !message.panel.gauge) continue
        counts.set(message.level, (counts.get(message.level) ?? new Set()).add(message.panel.gauge.id))
      }
      const [first, ...later] = [...counts.values()].map(({size}) => size)
      assert.equal(first, 1)
      assert.equal(Math.max(...later) > 1, size > 2)
    }
  }
})

test('trying the first level with a gauge again brings no more of them', () => {
  const seats = Array.from({length: 6}, (_, id) => ({
    id, occupant: `p${id}`,
    learnt: Object.fromEntries([...Object.keys(CONTROLS).map(kind => [kind, 1]), ...(id < 2 ? [['wheel', 10]] : [])])
  }))
  const gaugesAt = (level: number) => plan(
    {seats: structuredClone(seats), timesDealt: {}, gaugesDealt: {wheel: 1}} as unknown as Career,
    seats.map(({occupant}) => occupant), level, seeded(1)
  ).gauges.length
  assert.equal(gaugesAt(10), 1)
  assert.equal(gaugesAt(11), 2)
})

test('nobody ever has two gauges to deal with', () => {
  for (const size of [2, 3, 6]) {
    const crew = Array.from({length: size}, (_, i) => `p${i}`)
    for (let seed = 0; seed < 5; seed++) {
      const {log} = play(crew, seed, {react: () => 1, nudge: true}, 12, 5)
      for (const {message} of log) {
        if (message.t !== 'level' || !message.panel.gauge) continue
        assert.equal(message.panel.nudger, null)
      }
    }
  }
})

test('two people are never told to use the same control at once', () => {
  for (const size of [2, 3, 8]) {
    const crew = Array.from({length: size}, (_, i) => `p${i}`)
    for (let seed = 0; seed < 5; seed++) {
      const {log} = play(crew, seed, {react: () => 9, nudge: true}, 9)
      const controls = new Map<string, Control>()
      const live = new Map<string, string>()
      let checked = 0
      let level = 0
      for (const {to, message} of log) {
        if (message.t === 'level') {
          if (message.level !== level) controls.clear()
          level = message.level
          live.clear()
          message.panel.controls.forEach(control => controls.set(control.id, control))
        } else if (message.t === 'result') live.delete(to)
        else if (message.t === 'order') {
          const isKeys = wantsKeys(message)
          const those = [...controls.values()].filter(control =>
            isKeys ? control.kind === 'key' : valueFor(control, message.text) !== undefined)
          assert.equal(those.length, isKeys ? 2 : 1, message.text)
          const [{id, name}] = those
          assert.ok(![...live.values()].includes(id), `${name} twice`)
          live.set(to, id)
          checked++
        }
      }
      assert.ok(checked > 20)
    }
  }
})

test('codes start at three digits and grow one at a time', () => {
  for (const [kind, most] of [['keypad', 7], ['phone', 6], ['safe', 6]] as const) {
    const {digits, target} = CONTROLS[kind]
    for (let practice = 0; practice < 20; practice++) assert.equal(digits!(practice), Math.min(most, 3 + practice))
    const random = seeded(4)
    for (let i = 0; i < 200; i++) {
      const code = target!(random, {options: [], digits: 5, state: '', look: 0})
      assert.match(code, /^\d{5}$/)
      if (kind === 'safe') {
        assert.ok(!/^0|(\d)\1/.test(code), code)
        assert.match(code, /^[0-5]+$/)
      }
    }
  }
})

test('each player’s codes get longer only when they’ve had that kind of control before', () => {
  let longest = 0
  for (let seed = 0; seed < 4; seed++) {
    const crew = ['a', 'b', 'c']
    const {log, level} = play(crew, seed, {react: () => 3, nudge: true, migrate: 40}, 16)
    assert.equal(level, 17)
    /** What each player was dealt on each level, though a new host will have told them more than once. */
    const panels = new Map<string, Panel>()
    for (const {to, message} of log) if (message.t === 'level') panels.set(`${to} ${message.level}`, message.panel)
    for (const player of crew) {
      const times = new Map<string, number>()
      for (let level = 1; level <= 17; level++) {
        for (const {kind, digits} of panels.get(`${player} ${level}`)!.controls) {
          if (!digits) continue
          const before = times.get(kind) ?? 0
          assert.equal(digits, CONTROLS[kind].digits!(before), `${kind} for the ${before + 1}th time`)
          longest = Math.max(longest, digits)
          times.set(kind, before + 1)
        }
      }
    }
  }
  assert.ok(longest > 5, `${longest}`)
})

test('whoever skips levels has had practice on the way', () => {
  const {host} = session(2)
  host.setPresent(['a', 'b', 'c'])
  host.start(12)
  // They always have buttons.
  for (const {practice} of host.save().seats) assert.equal(practice.actions, 11)
})

test('codes that are dialled get longer than those that are typed', () => {
  const {keypad, phone, safe} = CONTROLS
  assert.equal(phone.order('Moist Bagpipe', '123'), 'Dial 1-2-3 on the Moist Bagpipe')
  for (let digits = 3; digits <= 6; digits++) {
    for (const slow of [phone, safe]) assert.ok(secondsFor(slow, digits) >= secondsFor(keypad, digits) * 1.5)
  }
})

test('overlaid outlines are told apart, even with a wobbly finger', () => {
  const random = seeded(11)
  for (const a of SHAPES) for (const b of SHAPES) for (const c of SHAPES) {
    if (a === b || b === c || a === c) continue
    const matcher = createMatcher([a, b, c])
    const drift = {x: 0, y: 0}
    let result: string | null = null
    // Start anywhere on closed shapes, and go round a bit past the start.
    const points = OUTLINES[a]
    const closed = points[0].x === points.at(-1)!.x || ['CIRCLE', 'HEART', 'INFINITY', 'STAR'].includes(a)
    const offset = closed ? Math.floor(random() * (points.length - 1)) : 0
    const loop = closed ? [...points.slice(offset, -1), ...points.slice(0, offset + 2)] : points
    for (let i = 1; i < loop.length && !result; i++) {
      for (let t = 0; t <= 1 && !result; t += 0.1) {
        for (const axis of ['x', 'y'] as const) drift[axis] = drift[axis] * 0.9 + (random() - 0.5) * 3
        result = matcher.visit({
          x: loop[i - 1].x + (loop[i].x - loop[i - 1].x) * t + drift.x,
          y: loop[i - 1].y + (loop[i].y - loop[i - 1].y) * t + drift.y
        })
      }
    }
    assert.equal(result, a, `${a} among ${b}, ${c}`)
  }
})

test('scribbling is not tracing', () => {
  const matcher = createMatcher(['CIRCLE', 'STAR', 'WAVE'])
  let result: string | null = null
  for (let y = 5; y < 95 && !result; y += 5) for (let x = 5; x < 95 && !result; x += 3) result = matcher.visit({x, y})
  assert.equal(result, 'STRAY')
})

test('control names are unique, even for a huge crew', () => {
  assert.equal(new Set(controlNames(300, seeded(3))).size, 300)
})

test('action buttons and other controls alike can be named after an object or with a pair of words', () => {
  const names = {actions: new Set<string>(), others: new Set<string>()}
  for (let seed = 0; seed < 20; seed++) {
    const career = {seats: [], timesDealt: {}, gaugesDealt: {}} as unknown as Career
    for (const {panel} of dealLevel(career, ['a', 'b', 'c'], 1, seeded(seed)).crew) {
      for (const {kind, name} of panel.controls) names[kind === 'actions' ? 'actions' : 'others'].add(name)
    }
  }
  const isObject = (name: string) => list(objects).includes(name)
  for (const given of Object.values(names)) {
    assert.ok([...given].some(isObject))
    assert.ok(![...given].every(isObject))
  }
})

test('icons are single pictures, and not repeated within a level', () => {
  assert.equal(new Set(ICONS).size, ICONS.length)
  for (const icon of ICONS) assert.match(icon, /^\p{Emoji_Presentation}$/u)
  const {take} = createIcons(seeded(3))
  const taken = Array.from({length: ICONS.length / 10 | 0}, () => take(10)).flat()
  assert.equal(new Set(taken).size, taken.length)
  // Even when they run out, those taken together are different.
  for (let i = 0; i < 50; i++) assert.equal(new Set(take(10)).size, 10)
})

const LABELS = {toggle: [labelPairs, iconPairs], lever: [labelTriplets, iconTriplets]} as const

test('label lists have the right number on every line, all different', () => {
  for (const [kind, count] of [['toggle', 2], ['lever', 3]] as const) {
    for (const line of LABELS[kind].flatMap(list)) {
      const labels = line.split('/')
      assert.equal(labels.length, count, line)
      assert.equal(new Set(labels).size, count, line)
      for (const label of labels) assert.ok(label && label === label.trim(), line)
    }
  }
})

test('toggles and levers are labelled with words at first, and then more and more with icons', () => {
  const isPictured = ({options}: {options: string[]}) => options.every(option => /\p{Extended_Pictographic}/u.test(option))
  for (const kind of ['toggle', 'lever'] as const) {
    const share = (practice: number) => {
      const random = seeded(practice)
      return Array.from({length: 500}, () => deal(CONTROLS[kind], practice, random)).filter(isPictured).length / 500
    }
    assert.equal(share(0), 0)
    const shares = [1, 3, 6].map(share)
    assert.ok(shares[0] > 0 && shares[0] < shares[1] && shares[1] < shares[2] && shares[2] < 1, `${shares}`)
  }
})

test('icons on toggles and levers are pictures, and not on anything else in the level', () => {
  for (let seed = 0; seed < 50; seed++) {
    const icons = createIcons(seeded(seed))
    const first = icons.take(40)
    const sets = [['🌵', '🦀'], ['🌙', '☀️'], ['🙈', '🙉']]
    const free = sets.filter(set => !set.some(icon => first.includes(icon)))
    const set = icons.takeSet(sets)
    assert.ok(free.includes(set))
    assert.ok(!icons.take(40).some(icon => set.includes(icon)))
  }
  // However it was typed, it's asked to be a picture.
  const [options] = [labelled('A/B', '☀/🌙')(() => 0, 9, createIcons(() => 0))]
  assert.deepEqual(options, ['☀️', '🌙'])
})

/** The icons on each side of a patch bay. */
const sidesOf = ({options}: {options: string[]}) =>
  [1, 2].map(side => [...new Set(options.map(option => option.split(' ')[side]))])

test('patch bays turn up from level 4, beside a full panel, with icons nobody else has', () => {
  let bays = 0
  for (let seed = 0; seed < 6; seed++) {
    const {log} = play(['a', 'b', 'c', 'd', 'e'], seed, {react: () => 2, nudge: true}, 12)
    const seen = new Map<number, string[]>()
    for (const {message} of log) {
      if (message.t !== 'level') continue
      const those = message.panel.controls.filter(({kind}) => kind === 'patch')
      assert.ok(those.length <= 1)
      for (const bay of those) {
        bays++
        assert.ok(message.level >= 4)
        const sides = sidesOf(bay)
        for (const side of sides) assert.ok(side.length >= 3 && side.length <= 5)
        seen.set(message.level, [...(seen.get(message.level) ?? []), ...sides.flat()])
      }
    }
    for (const icons of seen.values()) assert.equal(new Set(icons).size, icons.length)
  }
  assert.ok(bays > 20)
})

test('the drill for a patch bay is to plug a cable in, and then to unplug it', () => {
  for (let seed = 0; seed < 20; seed++) {
    let emit = (_: string) => {}
    let wanted = ''
    // One without a screen, that shows what it's asked for and only does as it's told.
    const {orders, mount} = control({
      ...CONTROLS.patch,
      mount(_, {preview}, tell) {
        [emit, wanted] = [tell, preview!]
        return {demo: function* (goal) { shown.push(goal) }}
      }
    }).lesson(seeded(seed))
    const shown: string[] = []
    let managed = 0
    const {demo} = mount(null!, () => void managed++, null!, null!)
    const cable = wanted.replace('PATCH ', '')
    assert.deepEqual(orders, [`PATCH ${cable}`, `UNPLUG ${cable}`].map(value => CONTROLS.patch.order('', value)))
    const does = (value: string, after: number) => {
      emit(value)
      assert.equal(managed, after, value)
    }
    does('PATCH 🐙 🧦', 0)
    does('UNPLUG 🐙 🧦', 0)
    does(`PATCH ${cable}`, 1)
    does('UNPLUG 🐙 🧦', 1)
    does(`UNPLUG ${cable}`, 2)
    assert.deepEqual([...demo()], [])
    assert.deepEqual(shown, [`PATCH ${cable}`, `UNPLUG ${cable}`])
  }
})

test('patch bays are asked only for what can be done, whichever side is named first', () => {
  const {patch} = CONTROLS
  const verbs = {Patch: 0, Unplug: 0}
  const leftFirst = new Set<boolean>()
  for (let seed = 0; seed < 20; seed++) {
    const random = seeded(seed)
    const bay = deal(patch, 0, random)
    const [left, right] = sidesOf(bay)
    assert.equal(bay.state, '')
    let cables: string[] = []
    for (let i = 0; i < 40; i++) {
      const value = ask(patch, bay, random)
      const text = patch.order('', value)
      const [, verb, one, other] = /^(Patch|Unplug) (\S+) (?:into|from) (\S+)$/.exec(text)!
      verbs[verb as keyof typeof verbs]++
      leftFirst.add(left.includes(one))
      assert.ok(left.includes(one) ? right.includes(other) : left.includes(other) && right.includes(one))
      const cable = [one, other].sort().join()
      if (verb === 'Unplug') {
        assert.ok(cables.includes(cable))
        cables = cables.filter(item => item !== cable)
      } else {
        assert.ok(!cables.some(item => item.includes(one) || item.includes(other)))
        cables.push(cable)
      }
      bay.state = patch.change!(bay.state, value)!
      // It can't be done twice.
      assert.equal(patch.change!(bay.state, value), null)
    }
  }
  assert.ok(verbs.Patch > 100 && verbs.Unplug > 100)
  assert.equal(leftFirst.size, 2)
})

test('the host remembers every cable, and ignores impossible ones', () => {
  for (let seed = 0; ; seed++) {
    const panels = new Map<string, Panel>()
    const host = createHost((to, message) => {
      if (message.t === 'level') panels.set(to, structuredClone(message.panel))
    }, nameOf, seeded(seed))
    host.setPresent(['a', 'b'])
    host.start(8)
    const found = [...panels].find(([, {controls}]) => controls.some(({kind}) => kind === 'patch'))
    if (!found) continue
    const [player, {controls}] = found
    const bay = controls.find(({kind}) => kind === 'patch')!
    const [[a, b], [x, y]] = sidesOf(bay)
    for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 8})
    host.tick(0.1)
    const act = (value: string) => {
      host.receive(player, {t: 'act', control: bay.id, value})
      host.refresh(player)
      return panels.get(player)!.controls.find(({id}) => id === bay.id)!.state
    }
    assert.equal(act(`PATCH ${a} ${x}`), `${a} ${x}`)
    assert.equal(act(`PATCH ${a} ${y}`), `${a} ${x}`)
    assert.equal(act(`PATCH ${a} ${b}`), `${a} ${x}`)
    assert.equal(act(`UNPLUG ${b} ${y}`), `${a} ${x}`)
    assert.equal(act(`PATCH ${b} ${y}`), `${a} ${x},${b} ${y}`)
    assert.equal(act(`UNPLUG ${a} ${x}`), `${b} ${y}`)
    return
  }
})

test('a loose cable dangles from its socket, then falls', () => {
  const start = Array.from({length: 17}, (_, i) => ({x: 15 * i, y: 100}))
  const rope = createRope(start)
  for (let i = 0; i < 300; i++) rope.advance(1 / 60)
  assert.deepEqual(rope.points[0], start[0])
  const end = rope.points.at(-1)!
  assert.ok(Math.abs(end.x) < 60, `${end.x}`)
  assert.ok(end.y > 300 && end.y < 100 + 240 * 1.1, `${end.y}`)
  rope.drop()
  for (let i = 0; i < 60; i++) rope.advance(1 / 60)
  assert.ok(rope.points.every(({y}) => y > 900))
})

test('a phone that dozes through the end of a level still gets the report', () => {
  const sent: {to: string; message: Down}[] = []
  const panels = new Map<string, Panel>()
  const host = createHost((to, message) => {
    sent.push({to, message})
    if (message.t === 'level') panels.set(to, message.panel)
  }, nameOf, seeded(5))
  host.setPresent(['a', 'b'])
  host.start()
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 1})
  host.setPresent(['a', 'b', 'late'])
  assert.ok(sent.some(({to, message}) => to === 'late' && message.t === 'busy'))
  const cleared = () => sent.some(({message}) => message.t === 'level' && message.level === 2)
  for (let i = 0; i < 6000 && !cleared() && !host.isOver(); i++) {
    host.tick(0.1)
    const order = sent.findLast(({message}) => message.t === 'order')?.message
    for (const [player, control] of ['a', 'b'].flatMap(id => panels.get(id)!.controls.map(c => [id, c] as const))) {
      const value = order?.t === 'order' ? valueFor(control, order.text) : undefined
      if (value === undefined) continue
      host.receive(player, {t: 'act', control: control.id, value})
    }
  }
  assert.ok(cleared())
  host.setPresent(['b'])
  host.receive('b', {t: 'drilled', level: 2})
  sent.length = 0
  host.setPresent(['a', 'b'])
  assert.deepEqual(sent.map(({message}) => message.t), ['level'])
  const [{message}] = sent
  // The report and the new controls come together, so there's one wait, not two.
  assert.ok(message.t === 'level' && message.report?.level === 1 && message.drills.length && !message.ready)

  // It stays up until everyone has finished with it.
  sent.length = 0
  for (let i = 0; i < 50; i++) host.tick(0.1)
  assert.ok(!sent.some(({message}) => message.t === 'dive'))
  host.receive('a', {t: 'drilled', level: 2})
  host.tick(0.1)
  assert.ok(sent.some(({message}) => message.t === 'dive'))
})

test('a level with nothing new still waits for everyone to read the report', () => {
  const {log} = play(['a', 'b'], 4, {react: () => 3, nudge: true}, 39, 39)
  const plain = log.filter(({message}) => message.t === 'level' && message.level === 40)
  assert.equal(plain.length, 2)
  for (const {message} of plain) {
    assert.ok(message.t === 'level' && !message.drills.length && message.report && !message.ready)
  }
})

test('gearsticks can be asked back into neutral, but only from a gear', () => {
  let neutral = 0
  for (let seed = 0; seed < 8; seed++) {
    const {log} = play(['a', 'b', 'c'], seed, {react: () => 3, nudge: true}, 11, 6)
    neutral += log.filter(({message}) => message.t === 'order' && message.text.includes('NEUTRAL')).length
  }
  assert.ok(neutral > 0)
})

test('guarded switches start off, in every level and drill', () => {
  let dealt = 0
  for (let seed = 0; seed < 100; seed++) {
    // Looked at as it's sent, before anyone can touch it.
    const host = createHost((_, message) => {
      if (message.t !== 'level') return
      for (const {kind, state} of message.panel.controls) {
        if (kind !== 'guarded') continue
        dealt++
        assert.equal(state, 'OFF')
      }
    }, nameOf, seeded(seed))
    host.setPresent(['a', 'b', 'c'])
    host.start(5 + (seed % 20))
    // An order always asks for a change, so this one must have been off.
    assert.deepEqual(CONTROLS.guarded.lesson(seeded(seed)).orders, ['Switch ON the Big Red Switch'])
  }
  assert.ok(dealt > 20, `${dealt}`)
})

test('the end of the game honours the whole voyage', () => {
  const order = (holder: string, owner: string, elapsed: number) => ({
    holder, owner, elapsed, allowed: 20, value: '',
    control: {id: 'x', kind: 'dial', name: 'Moist Bagpipe', options: [], digits: 0, state: ''}
  } as const)
  const record = createRecord()
  for (let i = 0; i < 9; i++) record.done(order('a', 'b', 2))
  for (let i = 0; i < 4; i++) record.done(order('b', 'c', 15))
  for (let i = 0; i < 5; i++) record.missed(order('c', 'a', 20))
  for (let seed = 0; seed < 20; seed++) {
    const awards = giveHonours(record, nameOf, seeded(seed))
    assert.ok(awards.length >= 2)
    assert.equal(new Set(awards.map(({who}) => who)).size, awards.length)
    for (const {why} of awards) assert.ok(!/undefined|NaN|null/.test(why), why)
  }
})

test('someone who may have missed things is sent them again', () => {
  const sent: {to: string; message: Down}[] = []
  const host = createHost((to, message) => sent.push({to, message}), nameOf, seeded(2))
  host.setPresent(['a', 'b'])
  host.start()
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 1})
  for (let i = 0; i < TUNING.introSeconds * 10 + 30; i++) host.tick(0.1)
  const before = sent.findLast(({to, message}) => to === 'a' && message.t === 'order')!.message
  sent.length = 0
  host.refresh('a')
  assert.deepEqual(sent.map(({to, message}) => [to, message.t]), [['a', 'level'], ['a', 'dive'], ['a', 'order']])
  const after = sent.at(-1)!.message
  assert.ok(after.t === 'order' && before.t === 'order' && after.text === before.text && after.ms < before.ms)
})

test('each style of gauge turns up, but not too soon, with only one heading', () => {
  const {log} = play(['a', 'b', 'c', 'd', 'e', 'f'], 3, {react: () => 3, nudge: true}, 16)
  const styles = new Map<number, string[]>()
  for (const {message} of log) {
    if (message.t !== 'level' || !message.panel.gauge) continue
    styles.set(message.level, [...(styles.get(message.level) ?? []), message.panel.gauge.style])
  }
  const all = [...styles.values()].flat()
  for (const [style, {level: from}] of Object.entries(GAUGES)) {
    assert.ok(all.includes(style), style)
    for (const [level, used] of styles) if (level < from) assert.ok(!used.includes(style))
  }
  for (const used of styles.values()) assert.ok(used.filter(style => style === 'helm').length <= 1)
})

test('a throttle can always bring its gauge back, and remembers where it was left', () => {
  let tried = 0
  for (let seed = 0; seed < 60; seed++) {
    let gauge = 0
    const panels = new Map<string, Panel>()
    const host = createHost((to, message) => {
      if (message.t === 'level') panels.set(to, message.panel)
      if (message.t === 'status') gauge = message.gauge ?? gauge
    }, nameOf, seeded(seed))
    host.setPresent(['a', 'b'])
    host.start(9)
    for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 9})
    const [nudger, {nudger: lever}] = [...panels].find(([, panel]) => panel.nudger)!
    const {low, high} = [...panels.values()].find(panel => panel.gauge)!.gauge!
    if (lever!.style !== 'throttle') continue
    tried++
    // Let it drift, then give it what it needs.
    let {at: position} = lever!
    for (let i = 0; i < 90; i++) host.tick(0.1)
    for (let i = 0; i < 30; i++) {
      host.tick(0.2)
      // A bit at a time, as a player would.
      const wanted = (low + high) / 2 - gauge
      position = Math.min(1, Math.max(0, position + Math.min(0.07, Math.max(-0.07, wanted))))
      host.receive(nudger, {t: 'nudge', gauge: lever!.id, to: position})
    }
    host.tick(0.2)
    assert.ok(gauge > low && gauge < high, `seed ${seed}: ${gauge} in ${low}–${high}`)
    host.refresh(nudger)
    const {at} = panels.get(nudger)!.nudger!
    assert.equal(at, position)
    assert.ok(at >= 0 && at <= 1 && Math.abs(at - gauge) <= TUNING.throttleSlip + 0.01)
  }
  assert.ok(tried > 5)
})

/** A pair at level 9 whose gauge is moved by the wanted style, playing. */
const nudging = (wanted: (style: NudgerInfo['style']) => boolean) => {
  for (let seed = 0; ; seed++) {
    const panels = new Map<string, Panel>()
    const host = createHost((to, message) => {
      if (message.t === 'level') panels.set(to, structuredClone(message.panel))
    }, nameOf, seeded(seed))
    host.setPresent(['a', 'b'])
    host.start(9)
    for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 9})
    const [player, {nudger}] = [...panels].find(([, panel]) => panel.nudger)!
    if (!wanted(nudger!.style)) continue
    for (let i = 0; i < TUNING.introSeconds * 10 + 5; i++) host.tick(0.1)
    /** Where the host has the lever and the needle. */
    const state = () => {
      const saved = host.save()
      return {
        at: saved.level.crew.find(({seat}) => saved.seats[seat].occupant === player)!.panel.nudger!.at,
        value: saved.level.gauges.find(({id}) => id === nudger!.id)!.value
      }
    }
    const send = (move: Move) => host.receive(player, {t: 'nudge', gauge: nudger!.id, ...move})
    return {state, send}
  }
}

test('repeated or lost messages can’t leave a throttle and its host disagreeing', () => {
  const {state, send} = nudging(style => !!GAUGES[style].stays)
  const before = state()
  // Towards the middle, so that nothing hits an end.
  const step = before.value < 0.5 ? 0.04 : -0.04
  const phone = [1, 2, 3].map(steps => before.at + steps * step)
  // The second message is lost, and the third arrives twice.
  send({to: phone[0]})
  send({to: phone[2]})
  send({to: phone[2]})
  const after = state()
  assert.equal(after.at, phone[2])
  assert.ok(Math.abs(after.value - before.value - (after.at - before.at)) < 1e-9)
  // It goes no further than the lever can.
  send({to: 7})
  assert.equal(state().at, 1)
})

test('each nudger is only moved in its own way, and only by numbers', () => {
  for (const stays of [true, false]) {
    const {state, send} = nudging(style => !!GAUGES[style].stays === stays)
    const before = state()
    send(stays ? {by: 0.05} : {to: 0.05})
    for (const junk of [NaN, Infinity, null, '1']) send((stays ? {to: junk} : {by: junk}) as Move)
    assert.deepEqual(state(), before)
  }
})

test('compasses have four points at first, then eight', () => {
  const {options: optionsFor} = CONTROLS.compass
  const options = (random: () => number, practice: number) => optionsFor(random, practice, createIcons(random))
  assert.deepEqual(options(seeded(1), 0), ['NORTH', 'EAST', 'SOUTH', 'WEST'])
  assert.deepEqual(options(seeded(1), 9), [...POINTS])
})

test('button panels have two buttons at first, then four', () => {
  const {log} = play(['a', 'b', 'c'], 5, {react: () => 3, nudge: true}, 8)
  for (const {message} of log) {
    if (message.t !== 'level') continue
    for (const {kind, options} of message.panel.controls) {
      if (kind === 'actions') assert.equal(options.length, message.level < 6 ? 2 : 4, `level ${message.level}`)
    }
  }
})

test('the calendar has every day of the year, and only turns up where there is room', () => {
  assert.equal(new Set(DATES).size, 365)
  assert.ok(DATES.includes('28 FEBRUARY') && !DATES.includes('29 FEBRUARY') && DATES.at(-1) === '31 DECEMBER')
  let seen = 0
  for (let seed = 0; seed < 12; seed++) {
    const {log} = play(['a', 'b', 'c'], seed, {react: () => 3, nudge: true}, 10)
    for (const {message} of log) {
      if (message.t !== 'level' || !message.panel.controls.some(({kind}) => kind === 'calendar')) continue
      seen++
      assert.ok(message.panel.rows === 3 && !message.panel.gauge && !message.panel.nudger)
    }
  }
  assert.ok(seen > 5)
})

const graphemes = (text: string) => [...new Intl.Segmenter().segment(text)].length

test('everyone gets their own account of the voyage, even after a change of host', () => {
  let ends = 0
  for (const migrate of [undefined, 20]) {
    const {log} = play(['a', 'b', 'c'], 3, {react: level => (level < 4 ? 3 : null), nudge: true, migrate}, 9)
    const overs = log.flatMap(({to, message}) => (message.t === 'over' ? [{to, ...message}] : []))
    assert.equal(overs.length, 3)
    for (const {to, voyage, report} of overs) {
      ends++
      assert.deepEqual([voyage.crew, voyage.level, voyage.hulls.length], [3, 4, 3])
      assert.ok(voyage.hulls.every(hull => hull > 0 && hull <= 100) && voyage.shouted > 0 && voyage.handled > 0)
      const own = report.awards.find(({who}) => who.split(' & ').includes(nameOf(to)))
      assert.equal(voyage.award?.title, own?.title)
    }
  }
  assert.equal(ends, 6)
})

test('a summary fits in a post, and gives nobody away', () => {
  const url = 'https://orac.github.io/crew-stars/'
  const voyage = {
    crew: 4, level: 6, hulls: [100, 82, 61, 30, 9], shouted: 14, handled: 17,
    award: {title: 'The Greased Eel', why: 'Once dealt with the Haunted Kettle in 0.8 seconds.'}
  }
  const text = summarise(voyage, url)
  for (const part of ['Level 6', '550 fathoms', 'Crew of 4', '🟩🟩🟨🟧🟥💥', 'The Greased Eel', '0.8 seconds', url]) {
    assert.ok(text.includes(part), part)
  }
  assert.equal(new URL(blueskyLink(text)).searchParams.get('text'), text)
  assert.ok(summarise({...voyage, crew: 2, award: null}, url).includes('14 shouted · 🔧 17 handled'))
  // The longest there could be.
  const long = summarise({
    crew: 20, level: 99, hulls: Array(98).fill(100), shouted: 9999, handled: 9999,
    award: {title: 'x'.repeat(50), why: 'y'.repeat(200)}
  }, url)
  assert.ok(graphemes(long) <= 300 && long.endsWith(url))

  for (let seed = 0; seed < 10; seed++) {
    const {log} = play(['a', 'b', 'c', 'd'], seed, {react: level => (level < 3 ? 3 : null)}, 9)
    for (const {message} of log) {
      if (message.t !== 'over') continue
      const text = summarise(message.voyage, url)
      assert.ok(graphemes(text) <= 300 && !text.includes('Name of'), text)
    }
  }
})

/** A host, what it's sent, and ways to move it along. */
const session = (seed: number) => {
  const sent: {to: string; message: Down}[] = []
  const send = (to: string, message: Down) => sent.push({to, message})
  const host = createHost(send, nameOf, seeded(seed))
  const wait = (seconds: number, hosting = host) => {
    for (let i = 0; i < seconds * 10; i++) hosting.tick(0.1)
  }
  const levels = (player: string) =>
    sent.flatMap(({to, message}) => (to === player && message.t === 'level' ? [message] : []))
  const got = (player: string, t: Down['t']) => sent.some(({to, message}) => to === player && message.t === t)
  return {sent, send, host, wait, levels, got}
}

/** What has been saved of what a phone's player has learnt, if anything. */
const learntBy = (host: ReturnType<typeof createHost>, player: string) =>
  host.save().seats.find(({occupant, spare}) => occupant === player && !spare)?.learnt

/** The phones of those dealt into the level. */
const dealtIn = (host: ReturnType<typeof createHost>) => {
  const {seats, level} = host.save()
  return level.crew.map(({seat}) => seats[seat].occupant)
}

/** `a` and `b` are playing level 4, with a hull and report behind them, and `c` is waiting. */
const underway = (phase: 'drill' | 'intro' | 'play') => {
  const game = session(8)
  const {host, sent, wait} = game
  host.setPresent(['a', 'b'])
  host.start(4)
  host.takeOver({...host.save(), hulls: [90, 80, 70], lastReport: {level: 3, awards: []}}, ['a', 'b'])
  if (phase !== 'drill') {
    for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 4})
    wait(phase === 'intro' ? 1 : TUNING.introSeconds + 5)
  }
  host.setPresent(['a', 'b', 'c', 'd'])
  sent.length = 0
  return game
}

test('newcomers who take over an abandoned level are dealt into it', () => {
  const {host, send, sent, wait, levels, got} = session(2)
  host.setPresent(['a', 'z'])
  host.start()
  for (const id of ['a', 'z']) host.receive(id, {t: 'drilled', level: 1})
  wait(TUNING.introSeconds + 5)
  host.setPresent(['a', 'z', 'b', 'c'])
  const next = createHost(send, nameOf, seeded(3))
  next.takeOver(JSON.parse(JSON.stringify(host.save())), ['b', 'c'])
  sent.length = 0

  wait(TUNING.abandonedAfter - 1, next)
  assert.deepEqual(sent, [])
  wait(2, next)
  assert.deepEqual(levels('b').map(({level, report}) => [level, report]), [[1, null]])
  for (const id of ['b', 'c']) next.receive(id, {t: 'drilled', level: 1})
  wait(TUNING.introSeconds + 5, next)
  assert.ok(got('b', 'order'))
})

for (const phase of ['drill', 'intro', 'play'] as const) {
  test(`a level whose crew all leave during the ${phase} is dealt afresh to whoever waited`, () => {
    const {host, sent, wait, levels, got} = underway(phase)
    host.setPresent(['c', 'd'])
    wait(TUNING.abandonedAfter + 1)
    assert.deepEqual(levels('c').map(({level, report}) => [level, report]), [[4, null]])
    assert.ok(sent.every(({to, message}) => (to === 'c' || to === 'd') && message.t !== 'dive'))
    const saved = host.save()
    const {number, hull, progress} = saved.level
    assert.deepEqual([number, saved.hulls, hull, progress], [4, [90, 80, 70], 100, 0])

    // The old crew are newcomers now, but haven't forgotten anything.
    host.setPresent(['a', 'c'])
    assert.ok(got('a', 'busy'))
    assert.equal(levels('a').length, 0)
    assert.ok(Object.keys(learntBy(host, 'a')!).length)
  })

  test(`a crew that briefly drops out during the ${phase} keeps its level`, () => {
    const {host, sent, wait} = underway(phase)
    const before = host.save()
    // Twice over, so the second isn't added to the first.
    for (let i = 0; i < 2; i++) {
      host.setPresent(['c', 'd'])
      wait(TUNING.abandonedAfter - 1)
      // Nothing moves on while they're away.
      const away = host.save()
      assert.deepEqual(
        [away.level.phase, away.level.hull, away.level.progress],
        [before.level.phase, before.level.hull, before.level.progress])
      assert.ok(!sent.some(({to}) => to === 'c' || to === 'd'))
      host.setPresent(['a', 'b', 'c', 'd'])
      wait(0.1)
    }
    assert.deepEqual(dealtIn(host).sort(), ['a', 'b'])
    assert.ok(sent.every(({to, message}) => (to !== 'c' && to !== 'd') || message.t === 'busy'))
  })
}

test('a new host waits afresh for an abandoned level’s crew', () => {
  const {host, send, wait, levels} = underway('play')
  host.setPresent(['c', 'd'])
  wait(TUNING.abandonedAfter - 1)
  const next = createHost(send, nameOf, seeded(3))
  next.takeOver(JSON.parse(JSON.stringify(host.save())), ['c', 'd'])
  wait(TUNING.abandonedAfter - 1, next)
  assert.equal(levels('c').length, 0)
  wait(2, next)
  assert.equal(levels('c').length, 1)
})

test('reloading after your level was dealt away keeps what you learnt', () => {
  const {host, wait} = underway('play')
  host.setPresent(['c', 'd'])
  wait(TUNING.abandonedAfter + 1)
  const before = learntBy(host, 'a')!
  assert.ok(Object.keys(before).length)
  host.setPresent(['c', 'd', 'again'])
  host.rejoin('a', 'again')
  assert.deepEqual(learntBy(host, 'again'), before)
  assert.equal(learntBy(host, 'a'), undefined)
})

test('the count of those still drilling keeps up with who is here', () => {
  const {host, sent, wait} = session(3)
  const count = (player: string) => {
    wait(0.5)
    const message = sent.findLast(entry => entry.to === player && entry.message.t === 'status')?.message
    return message?.t === 'status' ? message.waiting : null
  }
  host.setPresent(['a', 'b', 'c'])
  host.start()
  host.receive('a', {t: 'drilled', level: 1})
  assert.equal(count('a'), 2)
  host.setPresent(['a', 'b'])
  assert.equal(count('a'), 1)
  // Someone already ready who is sent everything again hears it too.
  sent.length = 0
  host.refresh('a')
  assert.equal(count('a'), 1)
  host.receive('b', {t: 'drilled', level: 1})
  assert.equal(count('a'), 0)
})

/** A game with a bit of everything in it: orders, gauges and dive keys. */
const busy = () => {
  const crew = ['a', 'b', 'c', 'd']
  for (let seed = 0; seed < 100; seed++) {
    const game = session(seed)
    const {host, sent, wait} = game
    host.setPresent(crew)
    host.start(8)
    for (const id of crew) host.receive(id, {t: 'drilled', level: 8})
    for (let i = 0; i < 40 && !sent.some(({message}) => wantsKeys(message)); i++) wait(1)
    const {keys, gauges, crew: dealt} = host.save().level
    if (keys && gauges.length && dealt.filter(({task}) => task.t === 'order').length > 1) return game
  }
  throw new Error('Nobody had everything at once')
}

test('a save is a snapshot, of plain data', () => {
  const {host, wait} = busy()
  const saved = host.save()
  assert.deepEqual(saved, JSON.parse(JSON.stringify(saved)))
  const then = structuredClone(saved)
  wait(30)
  assert.notDeepEqual(host.save(), then)
  assert.deepEqual(saved, then)
})

test('a new host that loads a save has the same game to save', () => {
  const {host, send} = busy()
  const next = createHost(send, nameOf, seeded(4))
  next.takeOver(JSON.parse(JSON.stringify(host.save())), ['a', 'b', 'c', 'd'])
  const saved = next.save()
  const third = createHost(send, nameOf, seeded(5))
  third.takeOver(JSON.parse(JSON.stringify(saved)), ['a', 'b', 'c', 'd'])
  assert.deepEqual(third.save(), saved)
})

test('reloading keeps your awards tally and your gauge', () => {
  const panels = new Map<string, Panel>()
  let gauge: number | null = null
  const host = createHost((to, message) => {
    if (message.t === 'level') panels.set(to, message.panel)
    if (message.t === 'status' && to === 'again') gauge = message.gauge
  }, nameOf, seeded(6))
  const wait = () => { for (let i = 0; i < 100; i++) host.tick(0.1) }
  host.setPresent(['a', 'b'])
  host.start(8)
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 8})
  wait()
  const [watcher] = [...panels].find(([, panel]) => panel.gauge)!
  const other = watcher === 'a' ? 'b' : 'a'
  // Something nobody asked for, to have something in the tally.
  const {id, options} = panels.get(watcher)!.controls.find(({kind}) => kind === 'actions')!
  for (const value of options) host.receive(watcher, {t: 'act', control: id, value})
  const tally = () => {
    const {seats, record} = host.save()
    const seat = seats.find(({occupant}) => occupant === watcher || occupant === 'again')!.id
    return {seat, person: record.people.find(([id]) => id === seat)?.[1]}
  }
  const before = tally()
  assert.ok(before.person)

  host.setPresent([other])
  host.rejoin(watcher, 'again')
  host.setPresent([other, 'again'])
  assert.deepEqual(tally(), before)
  assert.deepEqual(panels.get('again')!.gauge, panels.get(watcher)!.gauge)
  wait()
  assert.equal(typeof gauge, 'number')
  const saved = host.save()
  assert.equal(saved.seats[saved.level.gauges[0].watcher].occupant, 'again')
})

test('reloading with two seats to your name leaves nothing to learn again', () => {
  const {host, wait, levels} = session(1)
  const dealtAfresh = (...crew: string[]) => {
    host.setPresent(crew)
    wait(TUNING.abandonedAfter + 1)
  }
  const drill = (player: string) => {
    host.receive(player, {t: 'drilled', level: 1})
    return levels(player).at(-1)!.drills
  }
  // `x` is there throughout, as it takes two.
  host.setPresent(['a', 'x'])
  host.start()
  const first = drill('a')
  // Back under a new ID, dealt in as a newcomer before anyone knows who they are.
  dealtAfresh('again', 'x')
  const second = drill('again')
  assert.ok(first.some(topic => !second.includes(topic)) && second.some(topic => !first.includes(topic)))

  dealtAfresh('b', 'x')
  host.setPresent(['b', 'x', 'again'])
  // Whatever they were given in the newer seat was theirs too.
  const {seats} = host.save()
  const [old, newer] = ['a', 'again'].map(id => seats.find(({occupant}) => occupant === id)!.id)
  seats[old].practice = {toggle: 2, dial: 1}
  seats[newer].practice = {toggle: 1, lever: 1}
  host.takeOver({...host.save(), seats, citations: [{award: 'x', ids: [newer]}]}, ['b', 'x', 'again'])
  host.rejoin('a', 'again')
  assert.deepEqual(host.save().seats[old].practice, {toggle: 3, dial: 1, lever: 1})
  assert.deepEqual(host.save().citations, [{award: 'x', ids: [old]}])
  const lessons = [...new Set(['actions', ...[...first, ...second].flatMap(learntFrom)])].sort()
  assert.deepEqual(Object.keys(learntBy(host, 'again')!).sort(), lessons)
  dealtAfresh('again', 'x')
  const third = levels('again').at(-1)!.drills
  assert.deepEqual(third.filter(topic => lessons.includes(topic)), [])
})

/** `a` and `b` at level 9, in the phase asked for. */
const couple = (seed: number, phase: 'drill' | 'intro' | 'play') => {
  const game = session(seed)
  const {host, sent, wait} = game
  host.setPresent(['a', 'b'])
  host.start(9)
  if (phase !== 'drill') {
    for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 9})
    wait(phase === 'intro' ? 1 : TUNING.introSeconds + 3)
  }
  sent.length = 0
  return game
}

/** What mustn't change while a level stands still. */
const stakes = (host: ReturnType<typeof createHost>) => {
  const {level: {number, phase, hull, progress, gauges, introLeft, keys}, record, hulls} = host.save()
  return {number, phase, hull, progress, gauges, introLeft, keys, record, hulls}
}

const awayFor = (sent: {to: string; message: Down}[], player: string) => {
  const message = sent.findLast(entry => entry.to === player && entry.message.t === 'status')?.message
  return message?.t === 'status' ? message.away : undefined
}

const tasks = (host: ReturnType<typeof createHost>) => host.save().level.crew.map(({task}) => task.t)

for (const phase of ['drill', 'intro', 'play'] as const) {
  test(`someone left alone during the ${phase} waits, losing nothing, until the other’s back`, () => {
    const {host, sent, wait, got} = couple(3, phase)
    host.setPresent(['a'])
    const before = stakes(host)
    wait(300)
    assert.deepEqual(stakes(host), before)
    assert.deepEqual(tasks(host), ['rest', 'rest'])
    assert.ok(!['order', 'dive', 'level'].some(t => got('a', t as Down['t'])))
    assert.deepEqual(awayFor(sent, 'a'), ['Name of b'])

    sent.length = 0
    host.setPresent(['a', 'b'])
    assert.ok(got('b', 'level'))
    if (phase === 'drill') for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 9})
    if (phase === 'intro') {
      // Both screens get what's left of the introduction.
      for (const player of ['a', 'b']) {
        const dive = sent.find(({to, message}) => to === player && message.t === 'dive')!.message
        assert.ok(dive.t === 'dive' && Math.abs(dive.introMs - (TUNING.introSeconds - 1) * 1000) < 150)
      }
    }
    wait(1)
    assert.deepEqual(awayFor(sent, 'a'), [])
    if (phase === 'play') assert.ok(!got('a', 'order'), 'a breather first')
    wait(TUNING.introSeconds + 3)
    assert.ok(got('a', 'order') && got('b', 'order'))
  })
}

test('keys and orders for your own panel are called off with nobody at fault', () => {
  // An order for the dive keys, in a game where `a` gets it with only one missed before. Nobody carries out orders, so the hull has to last until they're asked for again.
  const wanted = ({sent}: ReturnType<typeof couple>) => sent.some(({message}) => wantsKeys(message))
  const findKeys = () => {
    for (let seed = 0; seed < 100; seed++) {
      const game = couple(seed, 'play')
      for (let i = 0; i < 40 && !wanted(game); i++) game.wait(0.5)
      if (stakes(game.host).hull >= 100 - TUNING.missDamage(2) && game.sent.some(({to, message}) => to === 'a' && wantsKeys(message))) return game
    }
    throw new Error('Nobody was asked to turn their dive key')
  }
  const keys = findKeys()
  const {hull} = stakes(keys.host)
  keys.sent.length = 0
  keys.host.setPresent(['a'])
  assert.deepEqual(keys.sent.filter(({to}) => to === 'a').map(({message}) => message), [{t: 'result', outcome: 'void'}])
  keys.wait(120)
  assert.equal(stakes(keys.host).hull, hull)
  keys.host.setPresent(['a', 'b'])
  keys.sent.length = 0
  for (let i = 0; i < 60 && !wanted(keys); i++) keys.wait(1)
  assert.ok(wanted(keys))

  // An order for a control on the holder's own panel, which doesn't need anyone else.
  // They're rare, so look for a game that has one.
  const findOwn = () => {
    for (let seed = 0; seed < 100; seed++) {
      const game = couple(seed, 'play')
      for (let i = 0; i < 400; i++) {
        const {seats, level} = game.host.save()
        if (level.crew.some(({seat, task}) => task.t === 'order' && task.owner === seat && seats[seat].occupant === 'a')) return game
        game.wait(0.1)
      }
    }
    throw new Error('Nobody was given an order for their own panel')
  }
  const {host, sent} = findOwn()
  sent.length = 0
  host.setPresent(['a'])
  assert.deepEqual(sent.map(({to, message}) => [to, message]), [['a', {t: 'result', outcome: 'void'}]])
  assert.deepEqual(tasks(host), ['rest', 'rest'])
})

test('someone alone and a newcomer are dealt in together, at the same level', () => {
  const {host, sent, wait, levels, got} = couple(3, 'play')
  host.setPresent(['a'])
  wait(120)
  sent.length = 0
  host.setPresent(['a', 'c'])
  assert.ok(got('c', 'busy'))
  wait(TUNING.abandonedAfter - 1)
  assert.equal(levels('a').length, 0)
  // They'll be dealt in shortly, so there's nothing to be said about who's gone.
  assert.deepEqual(awayFor(sent, 'a'), [])
  wait(2)
  for (const player of ['a', 'c']) assert.deepEqual(levels(player).map(({level}) => level), [9])
  for (const player of ['a', 'c']) host.receive(player, {t: 'drilled', level: 9})
  wait(TUNING.introSeconds + 3)
  assert.ok(got('a', 'order') && got('c', 'order'))
})

test('a reload gets its own place back, however long the old ID takes to go', () => {
  for (const linger of [0, 3]) {
    const {host, sent, wait, levels} = couple(3, 'play')
    const panel = host.save().level.crew[1].panel
    const [, b] = dealtIn(host)
    const a = b === 'b' ? 'a' : 'b'
    // The new page is here before the old one is given up, so is refused at first.
    host.setPresent([a, b, 'again'])
    host.rejoin(b, 'again')
    wait(linger)
    host.setPresent([a, 'again'])
    wait(TUNING.abandonedAfter - 1)
    host.rejoin(b, 'again')
    host.setPresent([a, 'again'])
    wait(TUNING.abandonedAfter + 1)
    assert.equal(levels(a).length, 0, 'not dealt again')
    assert.deepEqual(levels('again').at(-1)!.panel, panel)
    assert.ok(sent.some(({to, message}) => to === 'again' && message.t === 'order'))
  }
})

test('the last one left takes over, and waits', () => {
  const {host, send, sent, wait, levels, got} = couple(3, 'play')
  const next = createHost(send, nameOf, seeded(4))
  next.takeOver(JSON.parse(JSON.stringify(host.save())), ['a'])
  const before = stakes(next)
  wait(300, next)
  assert.deepEqual(stakes(next), before)
  assert.ok(got('a', 'host') && !got('a', 'order'))
  assert.deepEqual(awayFor(sent, 'a'), ['Name of b'])
  next.setPresent(['a', 'b'])
  wait(10, next)
  assert.ok(got('a', 'order') && got('b', 'order'))
  assert.equal(levels('b').length, 1)
})

test('nobody is dealt the next level alone, if the other goes just as this one is cleared', () => {
  const {host, wait, levels} = session(3)
  host.setPresent(['a', 'b'])
  host.start()
  for (const id of ['a', 'b']) host.receive(id, {t: 'drilled', level: 1})
  wait(TUNING.introSeconds + 1)
  // The order that clears it has been carried out, but b goes before anyone's told.
  const saved = host.save()
  saved.level.progress = saved.level.goal
  host.takeOver(saved, ['a'])
  wait(30)
  assert.equal(levels('a').at(-1)!.level, 1)
  host.setPresent(['a', 'b'])
  wait(1)
  assert.deepEqual([levels('a').at(-1)!.level, levels('b').at(-1)!.level], [2, 2])
  assert.deepEqual(dealtIn(host).sort(), ['a', 'b'])
})
