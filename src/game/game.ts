// Joins the game to the room. One phone, picked by the lobby, hosts; the
// others send it what they do and it sends back what they should see.
import type {Room} from 'trystero'
import {createHost, type Host} from './host.ts'
import type {Down, Up} from './protocol.ts'
import {createView, type View} from './view.ts'

const TICK_MS = 100
const HEARTBEAT_MS = 1000
/** Silence for this long means someone's phone is asleep or out of range. */
const SILENCE_MS = 4000

export type GameStatus = 'idle' | 'waiting' | 'playing'

export const createGame = (
  room: Room,
  self: string,
  code: string,
  root: HTMLElement,
  nameOf: (peer: string) => string,
  on: {
    status: (status: GameStatus) => void
    hostLeft: () => void
    quit: () => void
  }
) => {
  const down = room.makeAction<Down>('down')
  const up = room.makeAction<Up>('up')
  const lastHeard = new Map<string, number>()

  let hostId: string | null = null
  let host: Host | null = null
  let hostTimer = 0
  let view: View | null = null
  let over = false

  const swallow = (sending: Promise<void>) =>
    sending.catch(error => console.warn('Couldn’t send', error))

  const toHost = (message: Up) => {
    if (host) host.receive(self, message)
    else if (hostId) void swallow(up.send(message, {target: hostId}))
  }

  const toPlayer = (player: string, message: Down) => {
    if (player === self) receive(self, message)
    else if (room.getPeers()[player]) void swallow(down.send(message, {target: player}))
  }

  const stopHosting = () => {
    clearInterval(hostTimer)
    host = null
  }

  const close = () => {
    stopHosting()
    hostId = null
    over = false
    view?.destroy()
    view = null
    on.status('idle')
  }

  const receive = (from: string, message: Down) => {
    lastHeard.set(from, performance.now())
    if (message.t === 'level' || message.t === 'busy') {
      // If two phones somehow both start, everyone settles on the lower ID.
      if (hostId && !over && from !== hostId && from > hostId) return
      if (from !== self) stopHosting()
      hostId = from
      over = false
      if (message.t === 'busy') {
        view?.destroy()
        view = null
        return on.status('waiting')
      }
      view ??= createView(root, code, toHost, close, on.quit)
      on.status('playing')
    }
    if (from !== hostId || over) return
    if (message.t === 'idle') return close()
    view?.show(message)
    if (message.t === 'report' && !message.report.cleared) {
      over = true
      view?.setLost(false)
      stopHosting()
    }
  }

  const crew = () => {
    const now = performance.now()
    return [
      self,
      ...Object.keys(room.getPeers()).filter(
        peer => now - (lastHeard.get(peer) ?? -Infinity) < SILENCE_MS
      )
    ]
  }

  const start = (level = 1) => {
    if (hostId && !over) return
    const now = performance.now()
    for (const peer of Object.keys(room.getPeers())) lastHeard.set(peer, now)
    const hosting = createHost(toPlayer, nameOf)
    host = hosting
    hostId = self
    over = false
    hosting.setPresent(crew())
    hosting.start(level)

    let last = now
    hostTimer = window.setInterval(() => {
      const time = performance.now()
      // Timers stall if this phone sleeps. Capping the step pauses the game
      // instead of failing everybody's orders at once.
      const dt = Math.min(0.5, (time - last) / 1000)
      last = time
      hosting.setPresent(crew())
      hosting.tick(dt)
      if (hosting.isOver()) {
        // Anyone who saw the final report ignores this.
        for (const peer of Object.keys(room.getPeers())) toPlayer(peer, {t: 'idle'})
      }
    }, TICK_MS)
  }

  const heartbeat = setInterval(() => {
    if (!hostId || over || host) return
    toHost({t: 'here'})
    view?.setLost(performance.now() - (lastHeard.get(hostId) ?? 0) > SILENCE_MS)
  }, HEARTBEAT_MS)

  const subscriptions = [
    down.onMessage((message, {peerId}) => receive(peerId, message)),
    up.onMessage((message, {peerId}) => {
      lastHeard.set(peerId, performance.now())
      host?.receive(peerId, message)
    }),
    room.onPeerJoin(({peerId}) => {
      // Counts as being heard from, so the host will tell them what's going on.
      lastHeard.set(peerId, performance.now())
    }),
    room.onPeerLeave(({peerId}) => {
      lastHeard.delete(peerId)
      if (peerId !== hostId || over) return
      close()
      on.hostLeft()
    })
  ]

  return {
    start,
    destroy() {
      clearInterval(heartbeat)
      subscriptions.forEach(unsubscribe => unsubscribe())
      stopHosting()
      view?.destroy()
      view = null
    }
  }
}
