// Joins the game to the room. One phone hosts; the others send it what they do
// and it sends back what they should see. It also sends everyone a copy of the
// game, so that if it goes quiet another phone can carry on.
import type {Mesh} from '../mesh.ts'
import {createHost, type Host} from './host.ts'
import type {Down, Pulse, Up} from './protocol.ts'
import {createSuccession, type Copy} from './succession.ts'
import {createView, type View} from './view.ts'

const TICK_MS = 100
const PULSE_MS = 1000
const WATCH_MS = 500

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
  const copy = mesh.channel<Copy>('copy')

  const previousId = seat.load(code)
  /** Decides who is host; this file does what it says. */
  const succession = createSuccession(self, () => performance.now())
  let host: Host | null = null
  let hostTimer = 0
  let view: View | null = null

  const toHost = (message: Up) => {
    if (host) host.receive(self, message)
    else {
      const hostId = succession.hostId()
      if (hostId) up.send(message, hostId)
    }
  }

  const stopHosting = () => {
    clearInterval(hostTimer)
    host = null
  }

  /** Stops running the game, if another phone now does. */
  const giveWay = () => {
    if (!succession.hosting()) stopHosting()
  }

  /** Back to the room. */
  const close = () => {
    succession.close()
    stopHosting()
    view?.destroy()
    view = null
    on.status('idle')
  }

  const receive = (from: string, itsTerm: number, message: Down) => {
    succession.said(from)
    if (!succession.accept(from, itsTerm)) return
    giveWay()
    view?.setLost(false)
    if (message.t === 'idle') {
      succession.finish()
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
      succession.finish()
      stopHosting()
    }
  }

  /** The others we've heard from lately. */
  const others = () => succession.here(mesh.peers())

  const run = (begin: (hosting: Host) => void) => {
    const myTerm = succession.claim()
    const toPlayer = (player: string, message: Down) => {
      if (player === self) receive(self, myTerm, message)
      else down.send({term: myTerm, message}, player)
    }
    const hosting = createHost(toPlayer, nameOf)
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
    if (succession.inGame()) return
    succession.introduce(mesh.peers())
    run(hosting => {
      hosting.setPresent([self, ...others()])
      hosting.start(level)
    })
  }

  const sendPulse = () => pulse.send(succession.pulse(previousId))

  /** Takes over from a host that has gone quiet, if that's up to us. */
  const watch = () => {
    const seen = succession.look(mesh.peers())
    if (!seen) return
    view?.setLost(seen.lost)
    if (!seen.takeOver) return
    const {game, players} = seen.takeOver
    run(hosting => hosting.takeOver(game, players))
    sendPulse()
  }

  const timers = [setInterval(sendPulse, PULSE_MS), setInterval(watch, WATCH_MS)]

  const subscriptions = [
    down.listen(({term, message}, peer) => receive(peer, term, message)),
    copy.listen((message, peerId) => {
      succession.said(peerId)
      succession.copy(peerId, message)
      giveWay()
    }),
    up.listen((message, peerId) => {
      succession.said(peerId)
      host?.receive(peerId, message)
    }),
    pulse.listen((message, peerId) => {
      succession.said(peerId)
      const news = succession.pulsed(peerId, message)
      giveWay()
      if (news === 'ended') close()
      if (message.was) host?.rejoin(message.was, peerId)
    }),
    mesh.onJoin(({peer, again}) => {
      // They count as here once they say so, as they may be reclaiming a place.
      if (again) host?.refresh(peer)
      sendPulse()
    }),
    mesh.onLeave(peerId => {
      const outcome = succession.left(peerId)
      if (outcome === 'lost') {
        close()
        return on.hostLeft()
      }
      // No need to wait and see.
      if (outcome === 'soon') sendPulse()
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
