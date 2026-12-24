import {getRelaySockets, joinRoom, type Room} from 'trystero'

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

export const connect = (code: string): Room =>
  joinRoom(
    {
      appId: 'orac/crew-stars',
      // Every tab is its own crew member, so one machine can test a whole crew.
      identity: 'none',
      ...(relayOverride && {relayConfig: {urls: relayOverride.split(',')}})
    },
    code
  )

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
