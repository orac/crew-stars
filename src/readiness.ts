// What's stopping the dive. hold.ts goes by this to start one and main.ts to say
// why it hasn't, so that the two can't disagree.

/** How much of what another phone says is worth listening to. */
const MAX_PEOPLE = 12
const MAX_ID = 32
const MAX_NAME = 20

export type Person = {id: string; name: string}
/** Someone on another version. Unless theirs is older, ours is. */
export type Stranger = Person & {older: boolean}

/** What's stopping one phone, which it tells the others: they may not be able to see it. */
export type Trouble =
  | {kind: 'unreached'; people: Person[]}
  | {kind: 'version'; people: Stranger[]}
  | {kind: 'game'}

/** `by` is whose trouble it is. */
export type Blocker =
  | (Trouble & {by: string})
  /** There's nobody to dive with. */
  | {kind: 'alone'}
  | {kind: 'holding'; waiting: string[]}

/** These don't stop the dive, but someone will miss it. */
export type Warning = {kind: 'connecting'} | {kind: 'failed'; names: string[]}

export type Readiness = {blockers: Blocker[]; warnings: Warning[]}

export type Facts = {
  self: string
  /** Us, and everyone we can reach. */
  crew: string[]
  isHolding: (peer: string) => boolean
  /** Those whom others can reach but we can't. */
  unreached: Person[]
  /** Those on another version of the game. */
  mismatched: Stranger[]
  /** A game is on already, and we're not in it yet. */
  waiting: boolean
  connecting: boolean
  /** Names, where known, of those who couldn't connect. */
  failed: string[]
  /** What the others say is stopping them. */
  reports: Map<string, Trouble[]>
}

const ORDER = ['unreached', 'version', 'game', 'alone', 'holding']

export const ownTroubles = ({unreached, mismatched, waiting}: Facts): Trouble[] => {
  const troubles: Trouble[] = []
  const trim = <Someone extends Person>(people: Someone[]) =>
    people.slice(0, MAX_PEOPLE).map(person => ({...person, name: person.name.slice(0, MAX_NAME)}))
  if (unreached.length) troubles.push({kind: 'unreached', people: trim(unreached)})
  if (mismatched.length) troubles.push({kind: 'version', people: trim(mismatched)})
  if (waiting) troubles.push({kind: 'game'})
  return troubles
}

/** Makes what we can of another phone's troubles, which could say anything. */
export const readTroubles = (value: unknown): Trouble[] => {
  if (!Array.isArray(value)) return []
  const troubles = new Map<string, Trouble>()
  for (const item of value.slice(0, ORDER.length)) {
    const kind = item?.kind
    if (kind === 'game') troubles.set(kind, {kind})
    if ((kind !== 'unreached' && kind !== 'version') || !Array.isArray(item.people)) continue
    const people = item.people.slice(0, MAX_PEOPLE).flatMap((person: any) =>
      typeof person?.id === 'string' && typeof person.name === 'string'
        ? [{
            id: person.id.slice(0, MAX_ID), name: person.name.slice(0, MAX_NAME) || 'Someone',
            ...(kind === 'version' && {older: person.older !== false})
          }]
        : []
    )
    if (people.length) troubles.set(kind, {kind, people})
  }
  return [...troubles.values()]
}

export const assess = (facts: Facts): Readiness => {
  const {self, crew, isHolding, reports, connecting, failed} = facts
  const own = ownTroubles(facts)
  const blockers: Blocker[] = own.map(trouble => ({...trouble, by: self}))
  const mismatched = new Set(facts.mismatched.map(({id}) => id))
  for (const peer of crew) {
    if (peer === self) continue
    for (const trouble of reports.get(peer) ?? []) {
      if (trouble.kind === 'game') {
        blockers.push({...trouble, by: peer})
        continue
      }
      // Leave out what we can see for ourselves, and the other side of what's said already.
      if (trouble.kind === 'version') {
        const people = trouble.people.filter(({id}) => id !== self && !mismatched.has(id))
        if (people.length) blockers.push({...trouble, people, by: peer})
        continue
      }
      const people = trouble.people.filter(({id}) =>
        !blockers.some(other =>
          other.kind === 'unreached' && other.by === id && other.people.some(them => them.id === peer)))
      if (people.length) blockers.push({...trouble, people, by: peer})
    }
  }
  if (crew.length < 2) blockers.push({kind: 'alone'})
  const waiting = crew.filter(peer => !isHolding(peer))
  if (waiting.length) blockers.push({kind: 'holding', waiting})
  // A stable sort, so ours stay ahead of others' of the same kind.
  blockers.sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind))

  const warnings: Warning[] = []
  if (failed.length) warnings.push({kind: 'failed', names: [...new Set(failed.map(name => name || 'Someone'))]})
  if (connecting) warnings.push({kind: 'connecting'})
  return {blockers, warnings}
}

/** Whether anything's wrong, rather than just that some have yet to hold the button. */
export const isStuck = ({blockers}: Readiness) => blockers.some(({kind}) => kind !== 'holding')

/** Whether it's our own version that's old, going by who else is here. */
export const isBehind = (strangers: Stranger[]) => strangers.some(({older}) => !older)

/** Longer lists of names than this won't fit by the button. */
const MAX_LIST = 36

const join = (names: string[]) =>
  names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`

/** "Ada", "Ada and Bob", "Ada, Bob and Cy", or "Ada, Bob and 4 others". */
export const listNames = (names: string[]) => {
  const shorten = (count: number) => join([...names.slice(0, count), `${names.length - count} others`])
  const list = names.length > 3 ? shorten(2) : join(names)
  // Long names get fewer still.
  return names.length > 2 && list.length > MAX_LIST ? shorten(1) : list
}

/** The words for it: the main thing, and anything else worth knowing. */
export const announce = (
  {blockers, warnings}: Readiness,
  {self, nameOf, crew, holding, countdown}: {
    self: string
    nameOf: (peer: string) => string
    /** How many of us there are. */
    crew: number
    /** Whether we have our own finger on the button. */
    holding: boolean
    /** Seconds to go, once it's under way. */
    countdown: number | null
  }
) => {
  const list = (peers: string[]) =>
    listNames(peers.map(peer => (peer === self ? 'you' : nameOf(peer))))

  const describe = (blocker: Blocker) => {
    if (blocker.kind === 'holding') {
      const {waiting} = blocker
      if (holding) return `⏳ Waiting for ${list(waiting)} to hold`
      if (waiting.length === crew) return 'All hold together'
      // "You" wants a capital if it starts the line.
      const names = waiting.map((peer, i) => (peer === self ? (i ? 'you' : 'You') : nameOf(peer)))
      return `⏳ ${listNames(names)}`
    }
    if (blocker.kind === 'alone') return 'It takes two to dive'
    const {by} = blocker
    if (blocker.kind === 'game') {
      return by === self ? '⏳ You’re in at the next depth' : `⏳ ${nameOf(by)} is waiting for the next depth`
    }
    const names = listNames(blocker.people.map(({id, name}) => (id === self ? 'you' : name)))
    if (blocker.kind === 'unreached') {
      return `⚠️ ${by === self ? 'Can’t' : `${nameOf(by)} can’t`} reach ${names}`
    }
    // Whoever in the crew noticed has the same version as us, so it goes for us too.
    if (isBehind(blocker.people)) return '⚠️ This phone has an old version'
    return `⚠️ ${names} ${blocker.people.length > 1 ? 'have' : 'has'} an old version`
  }

  const [warning] = warnings
  let caveat = !warning
    ? ''
    : warning.kind === 'connecting'
      ? 'Someone’s still connecting.'
      : `${listNames(warning.names)} couldn’t connect.`
  // With nobody to dive with, there's no dive for them to miss.
  if (caveat && crew > 1) caveat += ' They’ll miss this dive.'

  if (countdown !== null) {
    return {text: countdown ? `Diving in ${countdown}…` : 'Diving…', detail: caveat}
  }
  // Whatever else is in the way says more than being alone does, so it isn't added.
  const [first, ...rest] = blockers.filter(({kind}, i) => !i || kind !== 'alone')
  if (!first) return {text: 'Hold on…', detail: caveat}
  if (first.kind === 'alone') return {text: describe(first), detail: caveat || 'Share the code to find a crew'}
  // Nor does it matter who's holding while something's wrong.
  const next = rest.find(({kind}) => kind !== 'holding')
  return {text: describe(first), detail: next ? describe(next) : caveat}
}
