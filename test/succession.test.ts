import assert from 'node:assert/strict'
import {test} from 'node:test'
import {compareReigns, createSuccession, type Copy} from '../src/game/succession.ts'
import type {SavedGame} from '../src/game/host.ts'
import type {Pulse} from '../src/game/protocol.ts'
import {createMesh, type Packet} from '../src/mesh.ts'

type Down = {term: number; message: 'status' | 'over' | 'idle'}
/** Whether to lose a message on one of the game's channels. */
type Loses = (from: string, to: string, channel: string) => boolean

/**
 * Phones running the real mesh and succession, wired together as in game.ts
 * with a stand-in for the rules, over a network that can misbehave.
 */
const createRoom = (ids: string[]) => {
  let time = 0
  const now = () => time
  const cut = new Set<string>()
  const closed = new Set<string>()
  const pair = (a: string, b: string) => [a, b].sort().join()
  const asleep = new Set<string>()
  let loses: Loses = () => false
  let delay: (from: string, to: string, channel: string) => number = () => 0
  let queue: {at: number; to: string; run: () => void}[] = []

  const createPhone = (self: string) => {
    const mesh = createMesh({
      self,
      addresses: () => [self],
      peers: () => ids.filter(peer => peer !== self && !closed.has(pair(self, peer))),
      send: (packet: Packet, targets: string[]) => {
        for (const target of targets) {
          if (cut.has(pair(self, target))) continue
          let wait = 0
          if (packet.k === 'data') {
            const from = packet.from ?? self
            const to = packet.to ?? target
            if (loses(from, to, packet.channel)) continue
            wait = delay(from, to, packet.channel)
          }
          const copy = structuredClone(packet)
          queue.push({at: time + wait, to: target, run: () => phones.get(target)!.mesh.receive(copy, self)})
        }
      }
    }, self, '1', now)
    const succession = createSuccession(self, now)
    const down = mesh.channel<Down>('down')
    const copies = mesh.channel<Copy>('copy')
    const pulses = mesh.channel<Pulse>('pulse')

    /** When each game of ours began, or null if we're not running one. */
    let hostingSince: number | null = null
    /** When we took over or started, and from whose copy. */
    const runs: {at: number; players: string[]; from: string | null}[] = []
    const phone = {
      mesh,
      succession,
      runs,
      /** “The host left.” */
      lost: 0,
      lostAt: 0,
      /** Times it has gone back to the room, for whatever reason. */
      closes: 0,
      /** Whether the screen would say we've lost touch. */
      outOfTouch: false,
      hostingNow: () => hostingSince !== null
    }
    const stopHosting = () => (hostingSince = null)
    const close = () => {
      phone.closes++
      phone.outOfTouch = false
      succession.close()
      stopHosting()
    }
    const hostLeft = () => {
      close()
      phone.lost++
      phone.lostAt = time
    }
    const receive = (from: string, {term, message}: Down) => {
      succession.said(from)
      if (!succession.accept(from, term)) return
      phone.outOfTouch = false
      if (from !== self) stopHosting()
      if (message === 'idle') {
        succession.finish()
        close()
      } else if (message === 'over') {
        succession.finish()
        stopHosting()
      }
    }
    let myTerm = 0
    const toPlayer = (player: string, message: Down['message']) => {
      if (player === self) receive(self, {term: myTerm, message})
      else down.send({term: myTerm, message}, player)
    }
    const players = () => [self, ...succession.here(mesh.peers())]
    const sendCopy = () =>
      copies.send({term: myTerm, game: {present: players(), by: self} as unknown as SavedGame})
    const run = (from: string | null, crew: string[]) => {
      myTerm = succession.claim()
      hostingSince = time
      runs.push({at: time, players: crew, from})
      for (const player of crew) toPlayer(player, 'status')
    }
    const sendPulse = () => pulses.send(succession.pulse(null))

    down.listen((message, from) => receive(from, message))
    copies.listen((message, from) => {
      succession.said(from)
      succession.copy(from, message)
      if (!succession.hosting()) stopHosting()
    })
    pulses.listen((message, from) => {
      succession.said(from)
      const news = succession.pulsed(from, message)
      if (!succession.hosting()) stopHosting()
      if (news === 'ended') close()
    })
    mesh.onJoin(sendPulse)
    mesh.onLeave(peer => {
      const outcome = succession.left(peer)
      if (outcome === 'lost') hostLeft()
      if (outcome === 'soon') sendPulse()
    })

    return Object.assign(phone, {
      start() {
        if (succession.inGame()) return
        succession.introduce(mesh.peers())
        run(null, players())
      },
      /** The submarine is lost. */
      sink() {
        for (const player of players()) toPlayer(player, 'over')
        for (const peer of mesh.peers()) toPlayer(peer, 'idle')
      },
      step() {
        if (time % 500 === 0) mesh.tick()
        if (time % 500 === 0) {
          const seen = succession.look(mesh.peers())
          if (seen) phone.outOfTouch = seen.lost
          if (seen?.gone) hostLeft()
          else if (seen?.takeOver) {
            run((seen.takeOver.game as unknown as {by: string}).by, seen.takeOver.players)
            sendPulse()
          }
        }
        if (time % 1000 === 0) sendPulse()
        if (hostingSince !== null) {
          if ((time - hostingSince) % 1000 === 100) sendCopy()
          if (time % 200 === 0) for (const player of players()) if (player !== self) toPlayer(player, 'status')
        }
      }
    })
  }

  const phones = new Map(ids.map(id => [id, createPhone(id)]))

  const settle = () => {
    for (let n = 0; ; n++) {
      assert.ok(n < 10_000, 'messages die down')
      const i = queue.findIndex(({at, to}) => at <= time && !asleep.has(to))
      if (i < 0) return
      queue.splice(i, 1)[0].run()
    }
  }
  const run = (ms: number) => {
    for (const end = time + ms; time < end; ) {
      time += 100
      settle()
      for (const [id, phone] of phones) {
        if (!asleep.has(id)) phone.step()
        settle()
      }
    }
  }
  const update = () => {
    for (const [id, phone] of phones) if (!asleep.has(id)) phone.mesh.update()
    settle()
  }

  const room = {
    now,
    run,
    phone: (id: string) => phones.get(id)!,
    lose: (rule: Loses) => (loses = rule),
    delay: (rule: typeof delay) => (delay = rule),
    /** Breaks every link between two groups, silently. */
    partition(these: string[], those: string[]) {
      for (const a of these) for (const b of those) cut.add(pair(a, b))
    },
    heal() {
      cut.clear()
      closed.clear()
      loses = () => false
      update()
    },
    /** Properly closes their connections, as when a tab is closed. */
    leave(id: string) {
      for (const other of ids) if (other !== id) closed.add(pair(id, other))
      asleep.add(id)
      update()
    },
    sleep: (id: string) => void asleep.add(id),
    /** Loses whatever is waiting for it. */
    forget: (id: string) => (queue = queue.filter(({to}) => to !== id)),
    wake: (id: string) => void asleep.delete(id),
    /** Everyone listed is in one game, run by `host` alone. */
    agreed(host: string, among = ids) {
      const term = phones.get(host)!.succession.pulse(null).term
      for (const id of among) {
        const {succession, hostingNow} = phones.get(id)!
        assert.deepEqual(
          [id, succession.inGame(), succession.hostId(), succession.pulse(null).term, hostingNow()],
          [id, true, host, term, id === host]
        )
      }
    },
    nobodyPlaying(among = ids) {
      for (const id of among) {
        const {succession, hostingNow} = phones.get(id)!
        assert.deepEqual([id, succession.inGame(), hostingNow()], [id, false, false])
      }
    }
  }
  return room
}

/** A room a few seconds into a game that `a` started. */
const playing = (ids = ['a', 'b', 'c', 'd']) => {
  const room = createRoom(ids)
  room.run(2000)
  room.phone('a').start()
  room.run(4000)
  room.agreed('a')
  return room
}
const runsBy = (room: ReturnType<typeof createRoom>, ids: string[]) =>
  ids.map(id => room.phone(id).runs.length)

test('a later term wins, and in the same term whoever goes first', () => {
  const reign = (term: number, host: string) => ({term, host})
  assert.ok(compareReigns(reign(2, 'b'), reign(1, 'a')) > 0)
  assert.ok(compareReigns(reign(1, 'a'), reign(1, 'b')) > 0)
  assert.ok(compareReigns(reign(1, 'b'), reign(1, 'a')) < 0)
  assert.equal(compareReigns(reign(1, 'a'), reign(1, 'a')), 0)
})

test('when the host leaves, the next in line takes over at once, from its copy', () => {
  const room = playing()
  const left = room.now()
  room.leave('a')
  room.run(500)
  room.agreed('b', ['b', 'c', 'd'])
  const [taken] = room.phone('b').runs
  assert.ok(taken.at - left <= 500)
  assert.equal(taken.from, 'a')
  assert.deepEqual(taken.players.sort(), ['b', 'c', 'd'])
  room.run(10_000)
  room.agreed('b', ['b', 'c', 'd'])
  assert.deepEqual(runsBy(room, ['b', 'c', 'd']), [1, 0, 0])
})

test('a host that falls silent in the game is replaced after five seconds', () => {
  const room = playing()
  // The mesh still hears it.
  room.lose(from => from === 'a')
  const quiet = room.now()
  room.run(4000)
  assert.deepEqual(runsBy(room, ['b', 'c', 'd']), [0, 0, 0])
  room.run(2000)
  const [taken] = room.phone('b').runs
  assert.ok(taken.at - quiet >= 4700 && taken.at - quiet <= 5500, `${taken.at - quiet}`)
  room.agreed('b', ['b', 'c', 'd'])
  // Hearing of the later term, the old one stops.
  assert.ok(!room.phone('a').hostingNow())
  room.heal()
  room.run(3000)
  room.agreed('b')
})

test('a host that dies without a word is replaced once the mesh gives it up', () => {
  const room = playing()
  const quiet = room.now()
  room.sleep('a')
  room.run(5000)
  room.agreed('b', ['b', 'c', 'd'])
  assert.ok(room.phone('b').runs[0].at - quiet <= 4500)
})

test('if the next in line can’t take over either, the one after does', () => {
  const room = createRoom(['a', 'b', 'c', 'd'])
  // b never gets a copy, so it has nothing to carry on from.
  room.lose((_, to, channel) => to === 'b' && channel === 'copy')
  room.run(2000)
  room.phone('a').start()
  room.run(4000)
  room.lose((from, to, channel) => from === 'a' || (to === 'b' && channel === 'copy'))
  const quiet = room.now()
  room.run(10_000)
  assert.deepEqual(runsBy(room, ['b', 'c', 'd']), [0, 1, 0])
  const waited = room.phone('c').runs[0].at - quiet
  assert.ok(waited >= 7700 && waited <= 8500, `a turn later: ${waited}`)
  room.agreed('c', ['b', 'c', 'd'])
  room.heal()
  room.run(3000)
  room.agreed('c')
})

test('the host and the next in line failing together', () => {
  const room = playing(['a', 'b', 'c', 'd', 'e'])
  room.sleep('a')
  room.sleep('b')
  room.run(10_000)
  room.agreed('c', ['c', 'd', 'e'])
  room.wake('a')
  room.wake('b')
  room.run(5000)
  room.agreed('c')
})

test('if two take over at once, everyone settles on the lower ID', () => {
  const room = playing()
  // b and c can't hear each other in the game, so each thinks it's first.
  room.lose((from, to) => from === 'a' || [from, to].sort().join() === 'b,c')
  room.run(7000)
  assert.deepEqual(runsBy(room, ['b', 'c']), [1, 1])
  room.agreed('b', ['b', 'd'])
  room.heal()
  room.run(3000)
  room.agreed('b')
})

test('an old host that wakes to find itself replaced gives way', () => {
  const room = playing()
  room.sleep('a')
  room.run(20_000)
  room.agreed('b', ['b', 'c', 'd'])
  assert.ok(room.phone('a').hostingNow(), 'it knows no better yet')
  room.wake('a')
  room.run(3000)
  room.agreed('b')
  assert.equal(room.phone('a').runs.length, 1)
  assert.equal(room.phone('a').lost, 0)
})

test('messages from an earlier term are ignored', () => {
  const room = playing()
  // Whatever a says arrives long after it has been replaced.
  room.delay(from => (from === 'a' ? 9000 : 0))
  room.run(7000)
  room.agreed('b', ['b', 'c', 'd'])
  const {succession} = room.phone('c')
  assert.ok(!succession.accept('a', 1))
  room.delay(() => 0)
  room.run(12_000)
  room.agreed('b')
})

test('a phone cut off from most of the others doesn’t take over', () => {
  const room = playing(['a', 'b', 'c', 'd', 'e'])
  room.partition(['b'], ['a', 'c', 'd', 'e'])
  room.run(30_000)
  assert.deepEqual(runsBy(room, ['b', 'c', 'd', 'e']), [0, 0, 0, 0])
  room.agreed('a', ['a', 'c', 'd', 'e'])
  room.heal()
  room.run(3000)
  room.agreed('a')
})

test('but a half that has lost the host carries on', () => {
  const room = playing(['a', 'b', 'c', 'd', 'e'])
  room.partition(['a'], ['b', 'c', 'd', 'e'])
  room.partition(['b', 'c'], ['d', 'e'])
  room.run(10_000)
  // Nobody can hear as many as half of those they’d expect to.
  assert.deepEqual(runsBy(room, ['b', 'c', 'd', 'e']), [0, 0, 0, 0])
  room.heal()
  room.partition(['a'], ['b', 'c', 'd', 'e'])
  room.run(10_000)
  room.agreed('b', ['b', 'c', 'd', 'e'])
  room.heal()
  room.run(3000)
  room.agreed('b')
})

test('nobody takes over while anyone can still hear the host', () => {
  const room = playing()
  room.lose((from, to) => from === 'a' && to !== 'd')
  room.run(30_000)
  assert.deepEqual(runsBy(room, ['b', 'c', 'd']), [0, 0, 0])
  room.heal()
  room.run(2000)
  room.agreed('a')
})

test('one that has slept gives the others a chance to be heard', () => {
  // With only two, nothing but the wait stops b taking over.
  const room = playing(['a', 'b'])
  room.sleep('b')
  room.run(20_000)
  room.forget('b')
  room.lose((_, to) => to === 'b')
  room.wake('b')
  room.run(4900)
  assert.equal(room.phone('b').runs.length, 0)
  room.heal()
  room.run(3000)
  room.agreed('a')
  assert.equal(room.phone('b').runs.length, 0)
})

test('with no usable copy, the game ends when the host leaves', () => {
  const room = createRoom(['a', 'b', 'c'])
  room.lose((_, __, channel) => channel === 'copy')
  room.run(2000)
  room.phone('a').start()
  room.run(4000)
  room.leave('a')
  room.run(10_000)
  room.nobodyPlaying(['b', 'c'])
  assert.deepEqual([room.phone('b').lost, room.phone('c').lost], [1, 1])
  assert.deepEqual(runsBy(room, ['b', 'c']), [0, 0])
})

test('a finished game isn’t brought back by late messages', () => {
  const room = playing()
  room.delay((from, to, channel) => (channel === 'copy' && to === 'c' ? 3000 : 0))
  room.run(3000)
  room.phone('a').sink()
  room.run(20_000)
  room.nobodyPlaying()
  assert.deepEqual(runsBy(room, ['a', 'b', 'c', 'd']), [1, 0, 0, 0])
  assert.ok(!room.phone('c').succession.accept('a', 1))
  // Nor by the old host leaving.
  room.leave('a')
  room.run(10_000)
  room.nobodyPlaying(['b', 'c', 'd'])
  assert.equal(room.phone('b').lost, 0)
})

test('a new game can follow a finished one', () => {
  const room = playing()
  room.phone('a').sink()
  room.run(3000)
  room.phone('c').start()
  room.run(4000)
  room.agreed('c')
  room.leave('c')
  room.run(3000)
  room.agreed('a', ['a', 'b', 'd'])
})

/**
 * `a` goes quiet and `b` takes over, but all that reaches `d` from `b` at first
 * is its pulse.
 */
const successorUnheard = (ids: string[], late: number) => {
  const room = playing(ids)
  const game = (channel: string) => channel === 'down' || channel === 'copy'
  room.lose(from => from === 'a')
  room.delay((from, to, channel) => (from === 'b' && to === 'd' && game(channel) ? late : 0))
  return room
}

test('the old host leaving doesn’t end the game once another has been announced', () => {
  const room = successorUnheard(['a', 'b', 'c', 'd'], 3000)
  room.run(6000)
  const d = room.phone('d')
  assert.equal(room.phone('b').runs.length, 1)
  assert.equal(d.succession.hostId(), 'a', 'b is yet to be in touch')
  room.leave('a')
  room.run(100)
  assert.equal(d.closes, 0)
  room.run(8000)
  room.agreed('b', ['b', 'c', 'd'])
  assert.deepEqual([d.closes, d.lost], [0, 0])
})

test('whenever the old host leaves around a takeover, nobody is turned out', () => {
  // How far behind its pulse the new host’s first word to `d` is.
  for (const late of [0, 300, 1000, 3000, 4500]) {
    for (let drop = 0; drop <= 11_000; drop += 100) {
      const room = successorUnheard(['a', 'b', 'c', 'd'], late)
      room.run(drop)
      room.leave('a')
      room.run(12_000)
      room.agreed('b', ['b', 'c', 'd'])
      for (const id of ['b', 'c', 'd']) {
        assert.deepEqual([late, drop, id, room.phone(id).closes], [late, drop, id, 0])
      }
    }
  }
})

test('if the new host never gets in touch, the game ends after a wait', () => {
  const room = successorUnheard(['a', 'b', 'c', 'd'], Infinity)
  const d = room.phone('d')
  const quiet = room.now()
  // b takes over five seconds or so in.
  room.run(6000)
  room.leave('a')
  room.run(3000)
  assert.equal(d.lost, 0)
  assert.ok(!d.outOfTouch, 'too soon to say')
  room.run(500)
  assert.ok(d.outOfTouch)
  room.run(30_000)
  assert.deepEqual([d.closes, d.lost], [1, 1])
  const waited = d.lostAt - quiet
  assert.ok(waited >= 9700 && waited <= 11_000, `${waited}`)
  room.nobodyPlaying(['d'])
  room.agreed('b', ['b', 'c'])
})

test('a new host that leaves before ever being in touch isn’t waited for for ever', () => {
  const room = successorUnheard(['a', 'b', 'd'], Infinity)
  const d = room.phone('d')
  room.run(6000)
  room.leave('a')
  room.run(500)
  room.leave('b')
  assert.equal(d.lost, 0)
  room.run(30_000)
  assert.deepEqual([d.closes, d.lost], [1, 1])
  room.nobodyPlaying(['d'])
})

test('one that leaves before being in touch can still be followed by another', () => {
  const room = successorUnheard(['a', 'b', 'c', 'd'], Infinity)
  room.run(6000)
  room.leave('a')
  room.run(1500)
  room.leave('b')
  room.run(10_000)
  room.agreed('c', ['c', 'd'])
  assert.equal(room.phone('d').closes, 0)
})

test('having napped, it waits afresh for the new host', () => {
  const room = successorUnheard(['a', 'b', 'c', 'd'], Infinity)
  const d = room.phone('d')
  room.run(6000)
  room.leave('a')
  room.run(500)
  room.sleep('d')
  room.run(20_000)
  const woke = room.now()
  room.wake('d')
  room.run(4500)
  assert.equal(d.lost, 0)
  room.run(3000)
  assert.equal(d.lost, 1)
  assert.ok(d.lostAt - woke >= 4900, `${d.lostAt - woke}`)
})

test('a host that leaves with no copy and no successor ends the game at once', () => {
  const room = createRoom(['a', 'b'])
  room.lose((_, __, channel) => channel === 'copy')
  room.run(2000)
  room.phone('a').start()
  room.run(4000)
  room.leave('a')
  assert.deepEqual([room.phone('b').closes, room.phone('b').lost], [1, 1])
})
