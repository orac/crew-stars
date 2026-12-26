// Who is host, and when another phone should take over. Knows nothing of timers,
// the screen or the rules: it's told what happens, and asked what to do.
import {createHeard, createNapCheck} from '../liveness.ts'
import {goesBefore, inTurn} from '../turns.ts'
import type {SavedGame} from './host.ts'
import type {Pulse} from './protocol.ts'

// How the waits for a quiet phone relate, shortest first:
//   HELLO_MS    1000  each says hello to the others this often (mesh.ts)
//   FRESH_MS    3500  the mesh drops a silent phone (mesh.ts). That counts as
//                     leaving, so a takeover normally follows then.
//   SILENCE_MS  4000  one not heard in the game no longer counts as here
//   TAKEOVER_MS 5000  the others take over. This matters when the mesh still
//                     hears the host but the game doesn't.

/** Silence for this long means someone's phone is asleep or out of range. */
const SILENCE_MS = 4000
/** The host has gone quiet for long enough that others should take over. */
const TAKEOVER_MS = 5000
/** How much longer each next in line waits, in case the first can't. */
const TURN_MS = 3000
/** This long between looks means that it's us who have been asleep. */
const NAP_MS = 2500

/** A phone's time as host, which began with the `term`th change of host. */
export type Reign = {term: number; host: string}

/** Positive if `a` wins: the later term, or in the same one, whoever goes first. */
export const compareReigns = (a: Reign, b: Reign) =>
  a.term - b.term || (a.host === b.host ? 0 : goesBefore(a.host, b.host) ? 1 : -1)

/** The game as the host of that term last sent it. */
export type Copy = {term: number; game: SavedGame}

export const createSuccession = (self: string, now: () => number) => {
  /**
   * When each of the others last said anything on the game's channels. Being in
   * the room isn't enough to count as here, as they may be reclaiming a place.
   */
  const introductions = createHeard<string>(now)
  const fromHost = createHeard<'host'>(now)
  const nap = createNapCheck(now, NAP_MS)
  /** Whether each of the others can hear the host. */
  const hearsHost = new Map<string, boolean>()

  /**
   * The latest term we know of. Messages from an earlier one come from a phone
   * that was away when another took over, and are ignored.
   */
  let latest = 0
  /** The last term whose game we saw to its end. */
  let ended = 0
  /**
   * The host we follow, and the term it's for: behind `latest` if there's a new
   * host we've yet to hear from.
   */
  let term = 0
  let host: string | null = null
  let backup: Copy | null = null
  let hosting = false
  let over = false

  const inGame = () => host !== null && !over
  const here = (peers: string[]) => peers.filter(peer => introductions.lately(peer, SILENCE_MS))
  const usableCopy = () => (backup?.term === latest ? backup.game : null)

  /** Whether to listen to this phone as host. If so, it becomes ours. */
  const accept = (from: string, itsTerm: number) => {
    if (itsTerm < latest || itsTerm <= ended) return false
    // If two phones take over at once, everyone settles on one of them.
    if (host !== null && compareReigns({term: itsTerm, host: from}, {term, host}) < 0) return false
    if (from !== self) hosting = false
    if (itsTerm > term) over = false
    host = from
    latest = term = itsTerm
    fromHost.hear('host')
    return true
  }

  /** The game to carry on and who with, if it's our turn to. */
  const takeOver = (peers: string[], silence: number) => {
    if (silence < TAKEOVER_MS) return null
    const others = here(peers).filter(peer => peer !== host)
    // If anyone can still hear the host, the trouble is only between it and us.
    if (others.some(peer => hearsHost.get(peer) !== false)) return null
    const game = usableCopy()
    if (!game) return null
    // Likewise if we can't hear most of the others either.
    const expected = game.present.filter(peer => peer !== self && peer !== host)
    if (expected.filter(peer => others.includes(peer)).length < expected.length / 2) return null
    const players = [self, ...others]
    if (silence < TAKEOVER_MS + inTurn(players).indexOf(self) * TURN_MS) return null
    return {game, players}
  }

  return {
    accept,
    inGame,
    here,
    /** Who to send to, if we're not hosting ourselves. */
    hostId: () => host,
    /** False once we should stop running the game, if we were. */
    hosting: () => hosting,

    /** They said something on one of the game's channels. */
    said(peer: string) {
      introductions.hear(peer)
    },
    /** Starting a game takes in everyone in the room, whether or not they've said anything yet. */
    introduce(peers: string[]) {
      for (const peer of peers) introductions.hear(peer)
    },

    /** A copy of the game arrived. */
    copy(from: string, message: Copy) {
      if (accept(from, message.term)) backup = message
    },

    /** We're about to host, whether starting or taking over. Returns our term. */
    claim() {
      const next = latest + 1
      accept(self, next)
      hosting = true
      return next
    },

    /** The game is over. */
    finish() {
      over = true
      ended = latest
      hosting = false
    },

    /** We're back in the room. */
    close() {
      hosting = false
      host = null
      backup = null
      over = false
    },

    /** Returns 'ended' if it shows that our game finished without us. */
    pulsed(from: string, message: Pulse): 'ended' | null {
      hearsHost.set(from, message.hears)
      if (message.term > latest) {
        // Things moved on while we were away. The new host will be in touch.
        latest = message.term
        hosting = false
        fromHost.hear('host')
        if (inGame() && !message.live) return 'ended'
      }
      return null
    },

    /** What to tell the others. */
    pulse(was: string | null): Pulse {
      const hears = inGame() && term === latest && (hosting || fromHost.lately('host', SILENCE_MS / 2))
      return {term: latest, live: inGame(), hears, was}
    },

    /**
     * Time to look around, as often as twice a second. Null if there's no host
     * to watch; otherwise whether we've lost touch, whether to give the game up,
     * and whether to take over.
     */
    look(peers: string[]) {
      // If we're the one who has been asleep, give the others a chance to be heard.
      const slept = nap.slept()
      nap.stir()
      if (slept) {
        fromHost.hear('host')
        hearsHost.clear()
      }
      if (!inGame() || hosting) return null
      const silence = fromHost.quietFor('host')
      // The host left, and the one we heard had replaced it has had long enough
      // to get in touch. (A replaced host follows itself, and hasn't left.)
      const gone = latest > term && host !== self && !peers.includes(host!) && silence >= TAKEOVER_MS
      return {lost: silence > SILENCE_MS, gone, takeOver: takeOver(peers, silence)}
    },

    /**
     * Someone left the room. 'lost' means they were the host and we can't carry
     * on without them; 'soon' that someone should take over without waiting.
     * Null if it makes no difference yet.
     */
    left(peer: string): 'lost' | 'soon' | null {
      introductions.forget(peer)
      hearsHost.delete(peer)
      if (peer !== host || !inGame()) return null
      // Another has taken over already: wait for it to get in touch (see `look`).
      if (latest > term) return null
      if (!usableCopy()) return 'lost'
      fromHost.hear('host', TAKEOVER_MS)
      return 'soon'
    }
  }
}
