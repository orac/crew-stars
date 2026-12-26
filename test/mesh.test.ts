import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createMesh, type Join, type Mesh, type Packet} from '../src/mesh.ts'

/** Phones joined by links that can be made, silently broken, or properly closed. */
const createNetwork = (ids: string[], versions: Record<string, string | null> = {}) => {
  let time = 0
  const links = new Map<string, 'up' | 'dead'>()
  const id = (a: string, b: string) => [a, b].sort().join()
  const events: string[] = []
  const queue: (() => void)[] = []
  /** Messages wait for a phone that's asleep. */
  let sleeping: string[] = []
  const missed: (() => void)[] = []
  const phones = new Map<string, Mesh>()
  for (const self of ids) {
    phones.set(self, createMesh({
      self,
      addresses: () => [`${self}1`],
      peers: () => ids.filter(peer => links.has(id(self, peer))).map(peer => `${peer}1`),
      send: (packet: Packet, targets: string[]) => {
        for (const address of targets) {
          const target = address[0]
          if (links.get(id(self, target)) !== 'up') continue
          const copy = structuredClone(packet)
          // Builds from before there was a version, or a time, say nothing about it.
          if (versions[self] === null && copy.k === 'hello') delete (copy as {version?: string}).version
          if ((versions[self] === null || versions[self] === 'x') && copy.k === 'hello') delete (copy as {built?: number}).built
          ;(sleeping.includes(target) ? missed : queue).push(() => phones.get(target)!.receive(copy, `${self}1`))
        }
      }
    }, `Name ${self}`, {version: versions[self] ?? '1', built: Number(versions[self] ?? '1')}, () => time))
  }
  for (const [self, phone] of phones) {
    phone.onJoin(({peer, again}: Join) => events.push(`${self}${again ? '~' : '+'}${peer}`))
    phone.onLeave(peer => events.push(`${self}-${peer}`))
  }
  const settle = () => {
    for (let n = 0; queue.length; n++) {
      assert.ok(n < 10_000, 'messages die down')
      queue.shift()!()
    }
  }
  return {
    events,
    phone: (self: string) => phones.get(self)!,
    settle,
    set(a: string, b: string, state: 'up' | 'dead' | 'closed') {
      state === 'closed' ? links.delete(id(a, b)) : links.set(id(a, b), state)
      if (state !== 'dead') for (const self of [a, b]) phones.get(self)!.update()
      settle()
    },
    run(ms: number, asleep: string[] = []) {
      if (!asleep.length) queue.push(...missed.splice(0))
      sleeping = asleep
      for (let t = 0; t < ms; t += 500) {
        time += 500
        for (const [self, phone] of phones) if (!asleep.includes(self)) phone.tick()
        settle()
      }
    }
  }
}

test('a friend passes messages between two phones that can’t connect', () => {
  const net = createNetwork(['a', 'b', 'c'])
  net.set('a', 'b', 'up')
  net.set('a', 'c', 'up')
  net.run(1000)
  const [b, c] = [net.phone('b'), net.phone('c')]
  assert.deepEqual(b.peers().sort(), ['a', 'c'])
  assert.equal(b.via('c'), 'a')
  assert.equal(b.nameOf('c'), 'Name c')
  assert.deepEqual(b.unreached(), [])

  const got: unknown[] = []
  c.channel('x').listen((body, from) => got.push([body, from]))
  net.phone('a').channel('x').listen((body, from) => got.push(['a heard', body, from]))
  b.channel('x').send('private', 'c')
  b.channel('x').send('all')
  net.settle()
  assert.deepEqual(got.sort(), [['a heard', 'all', 'b'], ['all', 'b'], ['private', 'b']])

  net.set('b', 'c', 'up')
  net.run(1000)
  assert.equal(b.via('c'), null, 'a direct route is better')
  assert.ok(!net.events.some(event => event.includes('~') || event.includes('-')))
})

test('a connection that dies silently is routed round, and says so', () => {
  const net = createNetwork(['a', 'b', 'c'])
  net.set('a', 'b', 'up')
  net.set('a', 'c', 'up')
  net.set('b', 'c', 'up')
  net.run(2000)
  net.events.length = 0
  net.set('b', 'c', 'dead')
  net.run(5000)
  assert.equal(net.phone('b').via('c'), 'a')
  assert.equal(net.phone('c').via('b'), 'a')
  assert.deepEqual(net.events.sort(), ['b~c', 'c~b'])
})

test('someone who leaves is soon gone for everyone, with no ghosts', () => {
  const ids = ['a', 'b', 'c', 'd', 'e']
  const net = createNetwork(ids)
  for (const x of ids) for (const y of ids) if (x < y) net.set(x, y, 'up')
  net.run(2000)
  for (const x of ids) if (x !== 'c') net.set('c', x, 'closed')
  for (const x of ids) if (x !== 'c') {
    assert.ok(!net.phone(x).peers().includes('c'))
    assert.deepEqual(net.phone(x).unreached(), [])
  }
  // The same if their battery dies and nothing is closed properly.
  for (const x of ids) if (x !== 'd' && x !== 'c') net.set('d', x, 'dead')
  net.run(5000)
  for (const x of ['a', 'b', 'e']) assert.deepEqual(net.phone(x).peers().sort(), ['a', 'b', 'e'].filter(y => y !== x))
})

test('people too far away to reach are at least known about', () => {
  // a - b - c - d: a and d have nobody in common.
  const net = createNetwork(['a', 'b', 'c', 'd'])
  net.set('a', 'b', 'up')
  net.set('b', 'c', 'up')
  net.set('c', 'd', 'up')
  net.run(2000)
  assert.deepEqual(net.phone('a').peers().sort(), ['b', 'c'])
  assert.deepEqual(net.phone('a').unreached(), ['d'])
  assert.equal(net.phone('a').nameOf('d'), 'Name d')
})

test('waking up doesn’t look like everyone else has left', () => {
  const net = createNetwork(['a', 'b'])
  net.set('a', 'b', 'up')
  net.run(2000)
  net.events.length = 0
  net.run(10_000, ['b'])
  assert.deepEqual(net.events, ['a-b'])
  net.run(2000)
  assert.deepEqual(net.events, ['a-b', 'a+b'])
})

test('someone nobody can hear knows about it', () => {
  // Their messages go nowhere, although they still hear everyone else's.
  let time = 0
  const phones: Mesh[] = ['a', 'b'].map((self, i) => createMesh({
    self, addresses: () => [], peers: () => [`${1 - i}`],
    send: packet => {
      if (self === 'b' && time > 2000) return
      const copy = structuredClone(packet)
      queue.push(() => phones[1 - i].receive(copy, `${i}`))
    }
  }, self, '1', () => time))
  const queue: (() => void)[] = []
  const run = (until: number) => {
    for (; time < until; time += 500) {
      phones.forEach(phone => phone.tick())
      while (queue.length) queue.shift()!()
    }
  }
  run(2000)
  assert.deepEqual(phones.map(phone => phone.peers()), [['b'], ['a']])
  run(9500)
  assert.deepEqual(phones.map(phone => phone.peers()), [[], []])
  assert.deepEqual(phones.map(phone => phone.mute()), [['b'], ['a']])
})

for (const [what, other, older] of [
  ['a newer version', '2', false], ['an older version', '0.5', true],
  ['a version of no known age', 'x', true], ['no version', null, true]
] as const) {
  test(`someone with ${what} is listed, but isn’t part of the crew`, () => {
    // b is the odd one out. a and c can only get at each other through b.
    const net = createNetwork(['a', 'b', 'c', 'd'], {b: other})
    const [a, c] = [net.phone('a'), net.phone('c')]
    net.set('a', 'b', 'up')
    net.set('b', 'c', 'up')
    net.set('a', 'd', 'up')
    net.run(10_000)
    assert.deepEqual(a.peers(), ['d'], 'the same version is as reachable as ever')
    assert.deepEqual(a.unreached(), [])
    assert.deepEqual(c.peers(), [])
    assert.deepEqual(a.mismatched(), [{id: 'b', name: 'Name b', older}])
    assert.deepEqual(c.mismatched(), [{id: 'b', name: 'Name b', older}])
    assert.deepEqual(a.mute(), [])
    assert.ok(!net.events.some(event => event.startsWith('a+b') || event.startsWith('a+c')))

    const got: unknown[] = []
    a.channel('x').listen(body => got.push(body))
    net.phone('d').channel('x').listen(body => got.push(body))
    a.receive({k: 'data', channel: 'x', body: 'from a stranger'}, 'b1')
    a.receive({k: 'data', channel: 'x', body: 'to be passed on', to: 'd'}, 'b1')
    a.channel('x').send('not for them', 'b')
    net.settle()
    assert.deepEqual(got, [])

    // They reload, and come back with a new ID and the right version.
    net.set('a', 'b', 'closed')
    net.set('b', 'c', 'closed')
    assert.deepEqual(a.mismatched(), [])
    assert.deepEqual(c.mismatched(), [])
  })
}

test('someone on another version who vanishes without a word is soon forgotten', () => {
  const net = createNetwork(['a', 'b'], {b: '2'})
  net.set('a', 'b', 'up')
  net.run(2000)
  assert.equal(net.phone('a').mismatched().length, 1)
  net.set('a', 'b', 'dead')
  net.run(6000)
  assert.deepEqual(net.phone('a').mismatched(), [])
  assert.deepEqual(net.phone('a').mute(), [])
})
