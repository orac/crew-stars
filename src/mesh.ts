// Keeps everyone in the room in touch, even when some pairs of phones can't
// connect directly: if you can't reach someone but a friend can, messages go
// through the friend. Knows nothing of WebRTC; see net.ts for that.
import {createHeard, createNapCheck} from './liveness.ts'

export type Packet =
  | {
      // `k`, `id`, `name`, `version` and `built` must keep their meaning for good: they're
      // how different versions recognise each other. All else may change.
      k: 'hello'
      id: string
      name: string
      /** Which build this is. Those from before there was one send nothing. */
      version: string
      /** When it was built. Those from before this was added send nothing. */
      built: number
      /** Addresses the sender has had. It gets a new one each time it reconnects. */
      addresses: string[]
      /** Those the sender hears directly, and those of them who hear it too. */
      hears: string[]
      links: string[]
      /** Everyone it can reach, one way or another. */
      known: Record<string, {name: string; addresses: string[]}>
    }
  /** `to` is only set when it needs passing on, and `from` when it has been. */
  | {k: 'data'; channel: string; body: unknown; from?: string; to?: string}

/** Deals in addresses, whereas the rest of this file deals in people's IDs. */
export type Transport = {
  self: string
  addresses: () => string[]
  /** Those with a direct connection, as far as WebRTC knows. */
  peers: () => string[]
  send: (packet: Packet, targets: string[]) => void
}

// How these fit with the game's own waits is set out in game/succession.ts.
const HELLO_MS = 1000
/** Not hearing from someone for this long means the connection isn't working. */
const FRESH_MS = 3500
/** Connected for this long without a word: something's wrong. */
const MUTE_MS = 7000
/** How long someone on another version is listed after their last word. */
const STRANGER_MS = 5000

export type Join = {
  peer: string
  /** They were here already, but anything sent lately may not have reached them. */
  again: boolean
}

/** Someone on another version, and whether it's older than ours. If not, it's we who are behind. */
export type Stranger = {id: string; name: string; older: boolean}

type Hello = Extract<Packet, {k: 'hello'}>
type Line = {since: number; hello: Hello | null}

export const createMesh = (
  {self, addresses, peers: connected, send: transmit}: Transport,
  myName: string,
  /** Only phones with the same version can play together. Of others, whichever was built first is the older. */
  {version, built}: {version: string; built: number},
  now: () => number = () => performance.now()
) => {
  /** What we know about each connection, by address. */
  const lines = new Map<string, Line>()
  /** When each was last heard from. */
  const heard = createHeard<string>(now)
  const names = new Map([[self, myName]])
  /** Those on another version, by address. They're no part of the crew. */
  const strangers = new Map<string, Stranger & {heard: number}>()
  /** Whose each address is or was. */
  const owners = new Map<string, string>()
  /** How to reach each person: null directly, or through whom. */
  let routes = new Map<string, string | null>()
  let lastHello = -Infinity
  const nap = createNapCheck(now, FRESH_MS)
  let awakeSince = -Infinity

  const listeners = new Map<string, (body: any, from: string) => void>()
  const joins = new Set<(join: Join) => void>()
  const leaves = new Set<(peer: string) => void>()
  const changes = new Set<() => void>()
  const on = <T>(handlers: Set<T>) => (handler: T) => {
    handlers.add(handler)
    return () => void handlers.delete(handler)
  }

  /**
   * If this phone has been asleep, it's no wonder that we've heard nothing and
   * that nobody has heard us. Everyone gets a moment to catch up.
   */
  const checkAwake = () => {
    if (!nap.slept()) return
    awakeSince = now()
    for (const [address, line] of lines) if (line.hello) heard.hear(address)
  }

  /** The best line to each person we hear, and whether they hear us. */
  const audible = () => {
    const result = new Map<string, {address: string; hello: Hello; mutual: boolean}>()
    for (const address of connected()) {
      const hello = lines.get(address)?.hello
      if (!hello || !heard.lately(address, FRESH_MS)) continue
      // Just after a reconnection there can be an old line as well as the new one.
      const other = result.get(hello.id)
      if (other && heard.when(other.address) > heard.when(address)) continue
      result.set(hello.id, {address, hello, mutual: hello.hears.includes(self) || now() - awakeSince < FRESH_MS})
    }
    return result
  }
  const direct = () => new Map([...audible()].filter(([, {mutual}]) => mutual))

  const addressesOf = (id: string) =>
    [...owners].filter(([, owner]) => owner === id).map(([address]) => address)

  const hello = () => {
    lastHello = now()
    transmit(
      {
        k: 'hello',
        id: self,
        name: myName,
        version,
        built,
        addresses: addresses(),
        hears: [...audible().keys()],
        links: [...direct().keys()],
        known: Object.fromEntries(
          [...routes.keys()].map(peer => [peer, {name: names.get(peer) ?? '', addresses: addressesOf(peer)}])
        )
      },
      connected()
    )
  }

  let lastLinks = ''
  const update = () => {
    const present = connected()
    for (const address of present) {
      if (!lines.has(address)) lines.set(address, {since: now(), hello: null})
    }
    for (const address of lines.keys()) {
      if (present.includes(address)) continue
      lines.delete(address)
      heard.forget(address)
    }
    for (const address of strangers.keys()) if (!present.includes(address)) strangers.delete(address)

    const near = direct()
    const next = new Map<string, string | null>([...near.keys()].map(peer => [peer, null]))
    for (const [friend, {hello}] of near) {
      for (const peer of hello.links) {
        if (peer === self || near.has(peer)) continue
        // Stick with whoever is passing things on already, if they still can.
        if (!next.has(peer) || routes.get(peer) === friend) next.set(peer, friend)
      }
    }
    const before = routes
    routes = next
    for (const peer of before.keys()) {
      if (!next.has(peer)) leaves.forEach(handler => handler(peer))
    }
    for (const [peer, via] of next) {
      const known = before.has(peer)
      // Finding a direct route loses nothing; having to find a way round may have.
      const again = known && via !== null && via !== before.get(peer)
      if (!known || again) joins.forEach(handler => handler({peer, again}))
    }
    // Tell others at once, or they'd go on thinking we can reach someone who's gone.
    const links = [audible(), near, next].map(map => [...map.keys()].sort().join()).join(';')
    if (links !== lastLinks) {
      lastLinks = links
      hello()
    }
    changes.forEach(handler => handler())
  }

  const send = (channel: string, body: unknown, target?: string) => {
    const near = direct()
    const targets = target === undefined ? [...routes.keys()] : routes.has(target) ? [target] : []
    const addressed = targets.flatMap(peer => near.get(peer)?.address ?? [])
    if (addressed.length) transmit({k: 'data', channel, body}, addressed)
    for (const to of targets) {
      const friend = near.has(to) ? undefined : near.get(routes.get(to) ?? '')
      if (friend) transmit({k: 'data', channel, body, to}, [friend.address])
    }
  }

  const meet = (id: string, name: string, theirs: string[]) => {
    if (id === self) return
    if (name) names.set(id, name)
    for (const address of theirs) owners.set(address, id)
  }

  return {
    self,
    /** Everyone reachable, one way or another. */
    peers: () => [...routes.keys()],
    /** Who passes messages on to them, or null if nobody needs to. */
    via: (peer: string) => routes.get(peer) ?? null,
    nameOf: (peer: string) => names.get(peer) || 'Someone',
    /** Where to find them directly, if anywhere. */
    addressOf: (peer: string) => direct().get(peer)?.address,
    ownerOf: (address: string) => owners.get(address),
    /** Those whom others can reach but we can't. */
    unreached: () => {
      const result = new Set<string>()
      for (const {hello} of direct().values()) {
        for (const peer of Object.keys(hello.known)) if (peer !== self && !routes.has(peer)) result.add(peer)
      }
      return [...result]
    },
    /** Names of those connected but not answering, or not in a way we understand. */
    mute: () =>
      connected().flatMap(address => {
        const line = lines.get(address)
        const id = line?.hello?.id
        if (!line || strangers.has(address) || (id && routes.has(id)) || now() - line.since < MUTE_MS) return []
        return names.get(id ?? '') ?? ''
      }),

    /** Those connected but on another version of the game. */
    mismatched: (): Stranger[] => {
      const result = new Map<string, Stranger>()
      for (const address of connected()) {
        const stranger = strangers.get(address)
        if (!stranger || now() - stranger.heard >= STRANGER_MS) continue
        const {id, name, older} = stranger
        result.set(id, {id, name, older})
      }
      return [...result.values()]
    },

    channel: <T>(name: string) => ({
      send: (body: T, target?: string) => send(name, body, target),
      listen: (handler: (body: T, from: string) => void) => {
        listeners.set(name, handler)
        return () => void listeners.delete(name)
      }
    }),
    onJoin: on(joins),
    onLeave: on(leaves),
    onChange: on(changes),

    /** Feed in whatever the transport receives, and the address it came from. */
    receive(packet: Packet, address: string) {
      checkAwake()
      const line = lines.get(address) ?? {since: now(), hello: null}
      lines.set(address, line)
      heard.hear(address)
      if (packet.k === 'hello') {
        if (packet.version !== version) {
          // With no hello on the line, their data is ignored too.
          line.hello = null
          const name = String(packet.name ?? '').slice(0, 20) || 'Someone'
          strangers.set(address, {id: String(packet.id), name, older: !(packet.built > built), heard: now()})
          return update()
        }
        strangers.delete(address)
        line.hello = packet
        for (const [id, {name, addresses}] of Object.entries(packet.known)) meet(id, name, addresses)
        meet(packet.id, packet.name, [address, ...packet.addresses])
        return update()
      }
      const sender = line.hello?.id
      if (!sender) return
      if (packet.to && packet.to !== self) {
        const {to, ...rest} = packet
        const next = direct().get(to)
        if (next) transmit({...rest, from: sender}, [next.address])
      } else {
        listeners.get(packet.channel)?.(packet.body, packet.from ?? sender)
      }
    },
    /** Call when a connection is made or lost, */
    update() {
      hello()
      update()
    },
    /** and a couple of times a second. */
    tick() {
      checkAwake()
      nap.stir()
      if (now() - lastHello >= HELLO_MS) hello()
      update()
    }
  }
}

export type Mesh = ReturnType<typeof createMesh>
