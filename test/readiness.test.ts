import assert from 'node:assert/strict'
import {test} from 'node:test'
import {pitchFor} from '../src/chord.ts'
import {announce, assess, isStuck, listNames, ownTroubles, readTroubles, type Facts, type Trouble} from '../src/readiness.ts'

const NAMES: Record<string, string> = {a: 'Ada', b: 'Bob', c: 'Cy', d: 'Dee'}
const person = (id: string) => ({id, name: NAMES[id]})
const stranger = (id: string, older = true) => ({...person(id), older})

/** Ada's view of a crew. */
const facts = (changes: Partial<Facts> & {holding?: string[]} = {}): Facts => {
  const {holding = [], ...rest} = changes
  return {
    self: 'a',
    crew: ['a', 'b', 'c'],
    isHolding: peer => holding.includes(peer),
    unreached: [],
    mismatched: [],
    waiting: false,
    connecting: false,
    failed: [],
    reports: new Map(),
    ...rest
  }
}

const say = (given: Facts, countdown: number | null = null) =>
  announce(assess(given), {
    self: given.self,
    nameOf: peer => NAMES[peer] ?? 'Someone',
    crew: given.crew.length,
    holding: given.isHolding(given.self),
    countdown
  })

const everyone = ['a', 'b', 'c']
const kinds = (given: Facts) => assess(given).blockers.map(({kind}) => kind)

test('nothing stops a crew that’s all holding', () => {
  assert.deepEqual(assess(facts({holding: everyone})), {blockers: [], warnings: []})
  assert.equal(say(facts({holding: everyone}), 3).text, 'Diving in 3…')
  assert.equal(say(facts({holding: everyone}), 0).text, 'Diving…')
})

test('blockers come in order of importance', () => {
  const given = facts({unreached: [person('d')], mismatched: [stranger('d')], waiting: true})
  assert.deepEqual(kinds(given), ['unreached', 'version', 'game', 'holding'])
  assert.equal(say(given).text, '⚠️ Can’t reach Dee')
  assert.equal(say(facts({waiting: true})).text, '⏳ You’re in at the next depth')
})

test('we’re only stuck if something’s wrong, not while waiting for people to hold', () => {
  for (const holding of [[], ['a'], everyone]) {
    assert.ok(!isStuck(assess(facts({holding}))))
    assert.ok(!isStuck(assess(facts({holding, connecting: true, failed: ['Dee']}))))
    const reports = new Map<string, Trouble[]>([['b', [{kind: 'unreached', people: [person('d')]}]]])
    for (const wrong of [{crew: ['a']}, {unreached: [person('d')]}, {mismatched: [stranger('d')]}, {waiting: true}, {reports}]) {
      assert.ok(isStuck(assess(facts({holding, ...wrong}))))
      // And then nobody's told to wait for the rest to hold.
      assert.doesNotMatch(Object.values(say(facts({holding, ...wrong}))).join(), /to hold|Diving/)
    }
  }
})

test('one person can’t start a dive, holding or not', () => {
  for (const holding of [[], ['a']]) {
    const alone = facts({crew: ['a'], holding})
    assert.deepEqual(kinds(alone), holding.length ? ['alone'] : ['alone', 'holding'])
    assert.deepEqual(say(alone), {text: 'It takes two to dive', detail: 'Share the code to find a crew'})
    // With no dive to miss, there's no talk of missing it.
    assert.equal(say(facts({crew: ['a'], holding, connecting: true})).detail, 'Someone’s still connecting.')
    assert.equal(say(facts({crew: ['a'], holding, failed: ['Dee']})).detail, 'Dee couldn’t connect.')
  }
})

test('if there’s someone who can’t join us, that’s said rather than that we’re alone', () => {
  for (const holding of [[], ['a']]) {
    const unreached = facts({crew: ['a'], holding, unreached: [person('d')]})
    assert.equal(kinds(unreached)[0], 'unreached')
    assert.deepEqual(say(unreached), {text: '⚠️ Can’t reach Dee', detail: ''})
    const old = facts({crew: ['a'], holding, mismatched: [stranger('d')]})
    assert.equal(kinds(old)[0], 'version')
    assert.deepEqual(say(old), {text: '⚠️ Dee has an old version', detail: ''})
    const waiting = facts({crew: ['a'], holding, waiting: true})
    assert.deepEqual(kinds(waiting).slice(0, 2), ['game', 'alone'])
    assert.deepEqual(say(waiting), {text: '⏳ You’re in at the next depth', detail: ''})
  }
})

test('the hints say who’s to hold', () => {
  assert.equal(say(facts()).text, 'All hold together')
  assert.equal(say(facts({holding: ['b']})).text, '⏳ You and Cy')
  assert.equal(say(facts({holding: ['a']})).text, '⏳ Waiting for Bob and Cy to hold')
})

test('“you” has a capital only where it starts the line', () => {
  assert.equal(say(facts({crew: ['a', 'b', 'c', 'd', 'e'], holding: ['b']})).text, '⏳ You, Cy and 2 others')
  const unreached = facts({unreached: [person('b')]})
  assert.equal(say(unreached).text, '⚠️ Can’t reach Bob')
  const reports = new Map<string, Trouble[]>([['b', [{kind: 'unreached', people: [person('a')]}]]])
  assert.equal(say(facts({holding: everyone, reports})).text, '⚠️ Bob can’t reach you')
})

test('someone connecting or failed is a warning, not a blocker', () => {
  const connecting = facts({holding: everyone, connecting: true})
  assert.deepEqual(kinds(connecting), [])
  assert.equal(say(connecting, 2).detail, 'Someone’s still connecting. They’ll miss this dive.')
  const failed = facts({holding: everyone, failed: ['Dee', '', '']})
  assert.deepEqual(kinds(failed), [])
  assert.equal(say(failed, 2).detail, 'Dee and Someone couldn’t connect. They’ll miss this dive.')
})

test('another phone’s troubles stop us too', () => {
  const reports = new Map<string, Trouble[]>([['b', [{kind: 'unreached', people: [person('d')]}]]])
  const given = facts({holding: everyone, reports})
  assert.deepEqual(kinds(given), ['unreached'])
  assert.equal(say(given).text, '⚠️ Bob can’t reach Dee')
  // Nor is it said again from the other end.
  const both = new Map<string, Trouble[]>([...reports, ['d', [{kind: 'unreached', people: [person('b')]}]]])
  assert.deepEqual(kinds(facts({holding: [...everyone, 'd'], crew: [...everyone, 'd'], reports: both})), ['unreached'])
  // But not those of people who've gone.
  assert.deepEqual(kinds(facts({holding: everyone, crew: ['a', 'c'], reports})), [])
})

test('what we can see for ourselves isn’t said twice', () => {
  const given = facts({
    crew: ['a', 'b'],
    holding: ['a', 'b'],
    mismatched: [stranger('d')],
    reports: new Map<string, Trouble[]>([['b', [{kind: 'version', people: [stranger('d')]}]]])
  })
  assert.deepEqual(kinds(given), ['version'])
  assert.equal(say(given).text, '⚠️ Dee has an old version')
})

test('only those on the older version are said to have an old one', () => {
  const two = facts({holding: everyone, mismatched: [stranger('d'), {id: 'e', name: 'Eve', older: true}]})
  assert.equal(say(two).text, '⚠️ Dee and Eve have an old version')
  assert.equal(say(facts({mismatched: [stranger('d', false)]})).text, '⚠️ This phone has an old version')
  // Even if someone else's is older still.
  assert.equal(say(facts({mismatched: [stranger('d'), {id: 'e', name: 'Eve', older: false}]})).text, '⚠️ This phone has an old version')
  // Bob's in our crew, so if he's behind then so are we.
  for (const [older, text] of [[true, '⚠️ Dee has an old version'], [false, '⚠️ This phone has an old version']] as const) {
    const heard = readTroubles(JSON.parse(JSON.stringify([{kind: 'version', people: [stranger('d', older)]}])))
    assert.equal(say(facts({holding: everyone, reports: new Map([['b', heard]])})).text, text)
  }
})

test('a crew’s notes are major thirds, the same on every phone', () => {
  const pitches = ['b', 'a', 'c', 'd'].map(self => [self, pitchFor(self, ['c', 'a', 'd', 'b'])] as const)
    .sort(([a], [b]) => (a < b ? -1 : 1)).map(([, pitch]) => pitch)
  for (let i = 1; i < 4; i++) assert.ok(Math.abs(12 * Math.log2(pitches[i] / pitches[i - 1]) - 4) < 1e-9)
  assert.ok(Math.abs(pitches[3] / pitches[0] - 2) < 1e-9)
})

test('own troubles are what others need to hear', () => {
  assert.deepEqual(ownTroubles(facts()), [])
  assert.deepEqual(ownTroubles(facts({unreached: [person('d')], waiting: true})), [
    {kind: 'unreached', people: [person('d')]},
    {kind: 'game'}
  ])
})

test('whatever another phone sends is cut down to size', () => {
  for (const junk of [undefined, null, 7, 'x', {}, [null, 3, {kind: 'nonsense'}, {kind: 'version'}]]) {
    assert.deepEqual(readTroubles(junk), [])
  }
  const [trouble] = readTroubles([{
    kind: 'unreached',
    people: [null, {id: 1, name: 'x'}, ...Array(100).fill({id: 'i'.repeat(100), name: 'n'.repeat(100), extra: true})]
  }])
  assert.ok(trouble.kind === 'unreached')
  assert.equal(trouble.people.length, 10)
  assert.deepEqual(trouble.people[0], {id: 'i'.repeat(32), name: 'n'.repeat(20)})
})

test('long lists of names are shortened', () => {
  assert.equal(listNames(['Ada']), 'Ada')
  assert.equal(listNames(['Ada', 'Bob', 'Cy']), 'Ada, Bob and Cy')
  assert.equal(listNames(['Ada', 'Bob', 'Cy', 'Dee', 'Eve', 'Fay']), 'Ada, Bob and 4 others')
  const long = ['Captain Wobble', 'Ensign Sprocket', 'Doctor Barnacle', 'Bosun Halibut']
  assert.equal(listNames(long), 'Captain Wobble and 3 others')
})
