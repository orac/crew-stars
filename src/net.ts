import {clearUserIdentity, getRelaySockets, joinRoom, setRelayConnectivity, type Room} from 'trystero'
import {createMesh, type Packet} from './mesh.ts'

export const CODE_LENGTH = 4

// Codes get shouted across a room, so use only letters whose names sound
// distinct (no B/D/P/T/V, M/N, F/S or J/K pile-ups). Having no vowels also
// stops the generator from spelling anything regrettable.
const CODE_LETTERS = 'BFHJLMQRWXYZ'

export const generateCode = (): string => {
  let code = ''
  while (code.length < CODE_LENGTH) {
    const [byte] = crypto.getRandomValues(new Uint8Array(1))
    // Reject the tail of the range so every letter is equally likely.
    if (byte < 256 - (256 % CODE_LETTERS.length)) {
      code += CODE_LETTERS[byte % CODE_LETTERS.length]
    }
  }
  return code
}

export const normaliseCode = (text: string): string =>
  text.toUpperCase().replace(/[^A-Z]/g, '').slice(0, CODE_LENGTH)

export const isValidCode = (code: string): boolean =>
  code.length === CODE_LENGTH &&
  [...code].every(letter => CODE_LETTERS.includes(letter))

// Comma-separated override, for testing against a local Nostr relay.
const relayOverride = import.meta.env.VITE_RELAY_URLS as string | undefined

/** How long a phone may take to connect before we stop saying it's on its way. */
const CONNECT_MS = 20_000
/** Trystero announces itself about once a minute, so by then it has tried again. */
const FAILURE_MS = 60_000
const APP_ID = 'orac/crew-stars'

/** Joins a room, and can do so afresh without anyone having to type the code again. */
export const connect = (code: string, name: string) => {
  // Trystero says nothing until a connection is complete, so watch for attempts.
  const attempts = new Map<RTCPeerConnection, number>()
  class WatchedConnection extends RTCPeerConnection {
    // An answer or an offer from someone means they're really there.
    setRemoteDescription(description: RTCSessionDescriptionInit) {
      if (!attempts.has(this)) attempts.set(this, performance.now())
      return super.setRemoteDescription(description)
    }
  }

  const failures = new Map<string, number>()
  let room: Room
  let relayError = ''
  let post: ((packet: Packet, targets: string[]) => void) | null = null
  let unsubscribe = () => {}

  const enter = () => {
    room = joinRoom(
      {
        appId: APP_ID,
        // Every tab is its own crew member, so one machine can test a whole crew.
        identity: 'none',
        rtcPolyfill: WatchedConnection,
        ...(relayOverride && {relayConfig: {urls: relayOverride.split(',')}})
      },
      code
    )
    relayError = ''
    void room.getSelf().then(({peerId}) => addresses.push(peerId))
    const action = room.makeAction<any>('mesh')
    post = (packet, targets) =>
      void action.send(packet, {target: targets}).catch(error => console.warn('Couldn’t send', error))
    const subscriptions = [
      action.onMessage((packet, {peerId}) => mesh.receive(packet as Packet, peerId)),
      room.onPeerJoin(({peerId}) => {
        failures.delete(peerId)
        mesh.update()
      }),
      room.onPeerLeave(() => mesh.update()),
      room.onError(error => {
        console.warn('Room error', error)
        if (error.code === 'peer-connect-failed' || error.code === 'handshake-failed') {
          failures.set(error.peerId, performance.now())
        } else if (error.code === 'relay-failed') {
          relayError = 'Couldn’t reach the matchmaking relays. Is this phone online?'
        }
      })
    ]
    unsubscribe = () => subscriptions.forEach(stop => stop())
  }

  let rejoining: Promise<void> | null = null
  let left = false
  const addresses: string[] = []
  const mesh = createMesh(
    {
      // Trystero's IDs are only addresses, as we need a new one to reconnect.
      self: Array.from(crypto.getRandomValues(new Uint8Array(8)), byte => byte.toString(16).padStart(2, '0')).join(''),
      addresses: () => addresses,
      peers: () => (post ? Object.keys(room.getPeers()) : []),
      send: (packet, targets) => {
        if (targets.length) post?.(packet, targets)
      }
    },
    name,
    __VERSION__
  )
  enter()
  const timer = setInterval(mesh.tick, 500)

  const exit = async () => {
    unsubscribe()
    post = null
    mesh.update()
    await room.leave()
  }

  return {
    mesh,
    connection: (peer: string) => (post ? room.getPeers()[mesh.addressOf(peer) ?? '']?.connection : undefined),
    ping: (peer: string) => room.ping(mesh.addressOf(peer) ?? ''),
    relayError: () => relayError,
    /** Whether somebody new is partway through connecting. */
    isConnecting: () => {
      const now = performance.now()
      for (const [attempt, since] of attempts) {
        const waiting = ['new', 'connecting'].includes(attempt.connectionState)
        if (!waiting || now - since > CONNECT_MS) attempts.delete(attempt)
      }
      return attempts.size > 0
    },
    /** Names, if known, of people who tried and couldn't, and whom nobody else can reach either. */
    failed: () => {
      const now = performance.now()
      const names = new Set<string>()
      for (const [address, since] of failures) {
        if (now - since > FAILURE_MS) failures.delete(address)
        const owner = mesh.ownerOf(address)
        if (owner && (mesh.peers().includes(owner) || mesh.unreached().includes(owner))) continue
        names.add(owner ? mesh.nameOf(owner) : 'Someone')
      }
      return [...names]
    },
    /** Starts all connections again, as after a change of network they may be dead. */
    reconnect: () =>
      (rejoining ??= (async () => {
        await exit().catch(console.warn)
        failures.clear()
        attempts.clear()
        // The others may still be busy with a dead attempt to reach our old address.
        await clearUserIdentity(APP_ID).catch(console.warn)
        // Sockets that died with the old network can look open for minutes.
        setRelayConnectivity('offline')
        setRelayConnectivity('auto')
        if (!left) enter()
      })().finally(() => (rejoining = null))),
    leave: async () => {
      left = true
      clearInterval(timer)
      await rejoining
      if (post) await exit()
    }
  }
}

export type Connection = ReturnType<typeof connect>

export const relayStatus = (): {open: number; total: number} => {
  const sockets = Object.values(getRelaySockets())
  return {
    open: sockets.filter(({readyState}) => readyState === WebSocket.OPEN).length,
    total: sockets.length
  }
}

/** Describes the network path WebRTC chose for a peer connection. */
export const describePath = async (
  connection: RTCPeerConnection
): Promise<string> => {
  const stats = new Map<string, any>()
  ;(await connection.getStats()).forEach(entry => stats.set(entry.id, entry))
  const entries = [...stats.values()]

  const transport = entries.find(({type}) => type === 'transport')
  const pair =
    stats.get(transport?.selectedCandidatePairId) ??
    entries.find(
      ({type, state, nominated}) =>
        type === 'candidate-pair' && state === 'succeeded' && nominated
    )
  const ends = [
    stats.get(pair?.localCandidateId)?.candidateType,
    stats.get(pair?.remoteCandidateId)?.candidateType
  ]

  if (ends.includes(undefined)) return 'path unknown'
  if (ends.includes('relay')) return 'via TURN'
  // 'prflx' can hide a local address, so only claim "local" when both ends say so.
  return ends.every(type => type === 'host') ? 'direct, local' : 'direct'
}
