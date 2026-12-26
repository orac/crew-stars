// Joins the game to the room. One phone hosts; the others send it what they do
// and it sends back what they should see. It also sends everyone a copy of the
// game, so that if it goes quiet another phone can carry on.
import type {Mesh} from '../mesh.ts'
import {createHost, type Host, type SavedGame} from './host.ts'
import type {Down, Pulse, Up} from './protocol.ts'
import {createView, type View} from './view.ts'

const TICK_MS = 100
const PULSE_MS = 1000
const WATCH_MS = 500
/** Silence for this long means someone's phone is asleep or out of range. */
const SILENCE_MS = 4000
/** The host has gone quiet for long enough that others should take over. */
const TAKEOVER_MS = 5000
/** How much longer each next in line waits, in case the first can't. */
const TURN_MS = 3000

export type GameStatus = 'idle' | 'waiting' | 'playing'

/** Remembers who we were in a room, to get our place back after a reload. */
const seat = {
  key: 'seat',
  load(code: string): string | null {
    // Prefer this tab's own memory, as other tabs may be other players.
    for (const storage of ['sessionStorage', 'localStorage'] as const) {
      try {
        const saved = JSON.parse(window[storage].getItem(seat.key) ?? 'null')
        if (saved?.code === code && typeof saved.id === 'string') return saved.id
      } catch {
        // Storage can be blocked; then a reload just means joining afresh.
      }
    }
    return null
  },
  save(code: string, id: string) {
    for (const storage of ['sessionStorage', 'localStorage'] as const) {
      try {
        window[storage].setItem(seat.key, JSON.stringify({code, id}))
      } catch {
        // As above.
      }
    }
  }
}

export const createGame = (
  mesh: Mesh,
  code: string,
  root: HTMLElement,
  on: {
    status: (status: GameStatus) => void
    hostLeft: () => void
    quit: () => void
  }
) => {
  const {self, nameOf} = mesh
  const down = mesh.channel<{term: number; message: Down}>('down')
  const up = mesh.channel<Up>('up')
  const pulse = mesh.channel<Pulse>('pulse')
  const copy = mesh.channel<{term: number; game: SavedGame}>('copy')

  const previousId = seat.load(code)
  const lastHeard = new Map<string, number>()
  /** Whether each of the others can hear the host. */
  const hearsHost = new Map<string, boolean>()

  /**
   * Counts changes of host. Messages from an earlier term come from a phone that
   * was away when another took over, and are ignored.
   */
  let term = 0
  /** The last term whose game we saw to its end. */
  let ended = 0
  let hostId: string | null = null
  /** The term `hostId` is for. Behind `term` if there's a new host we've yet to hear from. */
  let hostTerm = 0
  let hostHeard = 0
  let backup: {term: number; game: SavedGame} | null = null
  let host: Host | null = null
  let hostTimer = 0
  let view: View | null = null
  let over = false

  const toHost = (message: Up) => {
    if (host) host.receive(self, message)
    else if (hostId) up.send(message, hostId)
  }

  const stopHosting = () => {
    clearInterval(hostTimer)
    host = null
  }

  /** Back to the room. */
  const close = () => {
    stopHosting()
    hostId = null
    backup = null
    over = false
    view?.destroy()
    view = null
    on.status('idle')
  }

  /** Whether to listen to this phone as host. If so, it becomes ours. */
  const accept = (from: string, itsTerm: number) => {
    if (itsTerm < term || itsTerm <= ended) return false
    // If two phones take over at once, everyone settles on the lower ID.
    if (itsTerm === hostTerm && hostId && from > hostId) return false
    if (from !== self) stopHosting()
    if (itsTerm > hostTerm) over = false
    hostId = from
    term = hostTerm = itsTerm
    hostHeard = performance.now()
    return true
  }

  const receive = (from: string, itsTerm: number, message: Down) => {
    lastHeard.set(from, performance.now())
    if (!accept(from, itsTerm)) return
    view?.setLost(false)
    if (message.t === 'idle') {
      ended = term
      return close()
    }
    if (message.t === 'busy') {
      view?.destroy()
      view = null
      return on.status('waiting')
    }
    if (message.t === 'level' || message.t === 'over') {
      seat.save(code, self)
      view ??= createView(root, code, toHost, close, on.quit)
      on.status('playing')
    }
    if (message.t === 'host') {
      return view?.notify(from === self ? 'You’re the host now!' : `${nameOf(from)} is the host now!`)
    }
    view?.show(message)
    if (message.t === 'over') {
      over = true
      ended = term
      stopHosting()
    }
  }

  /** The others we've heard from lately. */
  const others = () => {
    const now = performance.now()
    return mesh.peers().filter(
      peer => now - (lastHeard.get(peer) ?? -Infinity) < SILENCE_MS
    )
  }

  const run = (begin: (hosting: Host) => void) => {
    const myTerm = term + 1
    const toPlayer = (player: string, message: Down) => {
      if (player === self) receive(self, myTerm, message)
      else down.send({term: myTerm, message}, player)
    }
    const hosting = createHost(toPlayer, nameOf)
    accept(self, myTerm)
    clearInterval(hostTimer)
    host = hosting
    begin(hosting)

    let last = performance.now()
    let lastCopy = -Infinity
    let stage = ''
    hostTimer = window.setInterval(() => {
      const time = performance.now()
      // Timers stall if this phone sleeps. Capping the step pauses the game
      // instead of failing everybody's orders at once.
      const dt = Math.min(0.5, (time - last) / 1000)
      last = time
      hosting.setPresent([self, ...others()])
      hosting.tick(dt)
      if (hosting.isOver()) {
        // Anyone who saw the final report ignores this.
        for (const peer of mesh.peers()) toPlayer(peer, {t: 'idle'})
      } else if (host === hosting && (time - lastCopy > PULSE_MS || stage !== hosting.stage())) {
        lastCopy = time
        stage = hosting.stage()
        copy.send({term: myTerm, game: hosting.save()})
      }
    }, TICK_MS)
  }

  const start = (level = 1) => {
    if (hostId && !over) return
    const now = performance.now()
    for (const peer of mesh.peers()) lastHeard.set(peer, now)
    run(hosting => {
      hosting.setPresent([self, ...others()])
      hosting.start(level)
    })
  }

  const inGame = () => hostId !== null && !over
  const sendPulse = () => {
    const hears = inGame() && hostTerm === term && (host !== null || performance.now() - hostHeard < SILENCE_MS / 2)
    pulse.send({term, live: inGame(), hears, was: previousId})
  }

  let lastWatch = performance.now()
  /** Takes over from a host that has gone quiet, if that's up to us. */
  const watch = () => {
    const now = performance.now()
    // If we're the one who has been asleep, give the others a chance to be heard.
    if (now - lastWatch > 2500) {
      hostHeard = now
      hearsHost.clear()
    }
    lastWatch = now
    if (!inGame() || host) return
    const silence = now - hostHeard
    view?.setLost(silence > SILENCE_MS)
    if (silence < TAKEOVER_MS) return

    const crew = others().filter(peer => peer !== hostId)
    // If anyone can still hear the host, the trouble is only between it and us.
    if (crew.some(peer => hearsHost.get(peer) !== false)) return
    if (backup?.term !== term) return
    // Likewise if we can't hear most of the others either.
    const expected = backup.game.present.filter(peer => peer !== self && peer !== hostId)
    if (expected.filter(peer => crew.includes(peer)).length < expected.length / 2) return
    const turn = [self, ...crew].sort().indexOf(self)
    if (silence < TAKEOVER_MS + turn * TURN_MS) return

    const {game} = backup
    run(hosting => hosting.takeOver(game, [self, ...crew]))
    sendPulse()
  }

  const timers = [setInterval(sendPulse, PULSE_MS), setInterval(watch, WATCH_MS)]

  const subscriptions = [
    down.listen(({term, message}, peer) => receive(peer, term, message)),
    copy.listen((message, peerId) => {
      lastHeard.set(peerId, performance.now())
      if (accept(peerId, message.term)) backup = message
    }),
    up.listen((message, peerId) => {
      lastHeard.set(peerId, performance.now())
      host?.receive(peerId, message)
    }),
    pulse.listen((message, peerId) => {
      lastHeard.set(peerId, performance.now())
      hearsHost.set(peerId, message.hears)
      if (message.term > term) {
        // Things moved on while we were away. The new host will be in touch.
        term = message.term
        stopHosting()
        hostHeard = performance.now()
        if (inGame() && !message.live) close()
      }
      if (message.was) host?.rejoin(message.was, peerId)
    }),
    mesh.onJoin(({peer, again}) => {
      // They count as here once they say so, as they may be reclaiming a place.
      if (again) host?.refresh(peer)
      sendPulse()
    }),
    mesh.onLeave(peerId => {
      lastHeard.delete(peerId)
      hearsHost.delete(peerId)
      if (peerId !== hostId || !inGame()) return
      if (backup?.term !== term) {
        close()
        return on.hostLeft()
      }
      // No need to wait and see.
      hostHeard = performance.now() - TAKEOVER_MS
      sendPulse()
    })
  ]

  return {
    start,
    destroy() {
      timers.forEach(clearInterval)
      subscriptions.forEach(unsubscribe => unsubscribe())
      stopHosting()
      view?.destroy()
      view = null
    }
  }
}
