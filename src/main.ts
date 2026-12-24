import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/vt323/latin-400.css'
import qrcode from 'qrcode-generator'
import type {Room} from 'trystero'
import {
  connect,
  describePath,
  generateCode,
  isValidCode,
  normaliseCode,
  relayStatus
} from './net'
import {createGame, type GameStatus} from './game/game'
import {createHold} from './hold'

const POLL_MS = 2000
const MAX_NAME = 20

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T

const home = $('home')
const roomView = $('room')
const nameInput = $<HTMLInputElement>('name')
const codeInput = $<HTMLInputElement>('code')
const crewList = $('crew')
const gameView = $('game')
const startButton = $<HTMLButtonElement>('start')

type Session = {code: string; leave: () => Promise<void>}
let session: Session | null = null
let entering = false
// Trystero refuses to rejoin a room until the previous leave() has finished.
let leaving: Promise<void> = Promise.resolve()

// ?level=5 starts there, to try out later mechanics without earning them.
const firstLevel = Math.min(
  30,
  Math.max(1, Math.floor(Number(new URLSearchParams(location.search).get('level'))) || 1)
)

const pick = (options: string[]) =>
  options[Math.floor(Math.random() * options.length)]

const randomName = () =>
  `${pick(['Captain', 'Ensign', 'Doctor', 'Bosun', 'Engineer', 'Admiral'])} ` +
  pick(['Wobble', 'Sprocket', 'Barnacle', 'Biscuit', 'Halibut', 'Fader', 'Kelp'])

const isName = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= MAX_NAME

const roomUrl = (code: string) => {
  const url = new URL(location.href)
  url.hash = code
  return url.href
}

const renderQr = (url: string) => {
  const qr = qrcode(0, 'M')
  qr.addData(url)
  qr.make()
  $('qr').innerHTML = qr.createSvgTag({scalable: true})
}

const span = (className: string, text: string) => {
  const element = document.createElement('span')
  element.className = className
  element.textContent = text
  return element
}

const startSession = (room: Room, self: string, code: string, myName: string): Session => {
  const errorText = $('room-error')
  const links = new Map<string, string>()
  // null is what others hold for us until our name arrives.
  const names = room.makeUserState<string | null>('name', null, {
    validate: isName
  })

  let gameStatus: GameStatus = 'idle'
  /** Remembers names, as citations may go to people who've dropped out. */
  const knownNames = new Map([[self, myName]])
  const nameOf = (peer: string) => {
    const userId = room.getPeers()[peer]?.userId
    const name = userId && names.get(userId)
    if (name && peer !== self) knownNames.set(peer, name)
    return knownNames.get(peer) ?? 'Unknown crew member'
  }
  const game = createGame(room, self, code, gameView, nameOf, {
    status: status => {
      gameStatus = status
      hold.setEnabled(status === 'idle')
      const playing = status === 'playing'
      document.body.classList.toggle('playing', playing)
      gameView.hidden = !playing
      roomView.hidden = playing
      if (playing) errorText.textContent = ''
      render()
    },
    hostLeft: () => {
      errorText.textContent =
        'The phone running the game left before anyone could take over. Anyone can start a new one.'
    },
    quit: () => {
      if (confirm('Leave the game and the room?')) leaveRoom()
    }
  })

  const hold = createHold(room, self, startButton, firstLevel, {
    change: () => render(),
    start: game.start
  })

  const render = () => {
    const peers = Object.keys(room.getPeers())
    startButton.disabled = gameStatus === 'waiting'
    $('start-label').textContent = gameStatus === 'waiting' ? 'Wait' : peers.length ? 'Dive' : 'Practise'
    const missing = hold.missing()
    $('start-hint').textContent =
      gameStatus === 'waiting'
        ? 'Game in progress. You’ll join at the next depth.'
        : !peers.length
          ? 'Hold the button to practise on your own.'
          : missing.length > peers.length
            ? 'To dive, everyone must hold the button at once.'
            : missing.length
              ? `Waiting for ${missing.map(peer => (peer === self ? 'you' : nameOf(peer))).join(', ')}`
              : 'Hold on…'

    crewList.replaceChildren(
      ...[self, ...peers].map(peer => {
        const row = document.createElement('li')
        row.classList.toggle('ready', hold.isHolding(peer))
        row.append(
          span('lamp', ''),
          span('name', nameOf(peer)),
          span('link', peer === self ? 'you' : (links.get(peer) ?? 'measuring…'))
        )
        return row
      })
    )
    $('count').textContent = `(${peers.length + 1})`
    $('waiting').textContent = peers.length
      ? ''
      : `Nobody else here yet. If you expected company, check that everyone’s code is ${code}.`
  }

  const measure = async (peerId: string) => {
    const connection = room.getPeers()[peerId]?.connection
    if (!connection) return
    let link: string
    try {
      const [ms, path] = await Promise.all([
        room.ping(peerId),
        describePath(connection)
      ])
      link = `${Math.round(ms)} ms · ${path}`
    } catch {
      link = 'not responding'
    }
    // The peer may have left while we were waiting.
    if (room.getPeers()[peerId]) links.set(peerId, link)
  }

  const poll = async () => {
    const {open, total} = relayStatus()
    $('relays').textContent = `Matchmaking relays connected: ${open} of ${total}`
    await Promise.all(Object.keys(room.getPeers()).map(measure))
    if (!stopped) render()
  }

  let stopped = false
  let polling = false
  const timer = setInterval(async () => {
    if (polling) return
    polling = true
    await poll().finally(() => (polling = false))
  }, POLL_MS)

  room.onPeerJoin(({peerId}) => {
    errorText.textContent = ''
    render()
    void measure(peerId).then(() => stopped || render())
  })
  room.onPeerLeave(({peerId}) => {
    links.delete(peerId)
    render()
  })
  names.onChange(render)
  room.onError(error => {
    console.warn('Room error', error)
    errorText.textContent =
      error.code === 'peer-connect-failed'
        ? 'Found someone, but couldn’t connect to them. This Wi-Fi may block phone-to-phone traffic; try a phone hotspot.'
        : `Connection problem: ${error.message}`
  })

  void names.set(myName)
  $('relays').textContent = 'Connecting to matchmaking relays…'
  errorText.textContent = ''
  render()

  return {
    code,
    leave: () => {
      stopped = true
      hold.destroy()
      game.destroy()
      gameView.hidden = true
      document.body.classList.remove('playing')
      clearInterval(timer)
      return room.leave()
    }
  }
}

// A sleeping phone drops its connections, so keep the screen on in a room.
let wakeLock: WakeLockSentinel | null = null
const updateWakeLock = async () => {
  if (!session) {
    await wakeLock?.release()
    wakeLock = null
  } else if (document.visibilityState === 'visible') {
    // Unsupported or refused (e.g. low power mode): carry on without it.
    wakeLock = (await navigator.wakeLock?.request('screen').catch(() => null)) ?? null
    // The player may have left while the request was pending.
    if (!session) await wakeLock?.release()
  }
}
document.addEventListener('visibilitychange', updateWakeLock)

const enterRoom = async (code: string) => {
  const homeError = $('home-error')
  homeError.textContent = ''
  if (!window.isSecureContext) {
    homeError.textContent = 'Crew Stars needs HTTPS (or localhost) to connect.'
    return
  }

  const name = nameInput.value.trim() || randomName()
  nameInput.value = name
  try {
    localStorage.setItem('name', name)
  } catch {
    // Storage can be blocked; the name just won't be remembered.
  }

  if (entering) return
  entering = true
  await leaving
  try {
    const room = connect(code)
    const {peerId} = await room.getSelf()
    session = startSession(room, peerId, code, name)
  } catch (error) {
    homeError.textContent = `Couldn’t open the room: ${(error as Error).message}`
    return
  } finally {
    entering = false
  }

  history.replaceState(null, '', `#${code}`)
  $('room-code').textContent = code
  renderQr(roomUrl(code))
  home.hidden = true
  roomView.hidden = false
  scrollTo(0, 0)
  void updateWakeLock()
}

const leaveRoom = () => {
  if (!session) return
  leaving = session.leave().catch(console.warn)
  session = null
  void updateWakeLock()
  history.replaceState(null, '', location.pathname + location.search)
  codeInput.value = ''
  roomView.hidden = true
  home.hidden = false
}

// A room link fills in the code but still waits for an explicit "Join room".
const readLink = () => {
  const code = normaliseCode(location.hash)
  if (!code || code === session?.code) return
  leaveRoom()
  codeInput.value = code
}

$('create').addEventListener('click', () => enterRoom(generateCode()))
$('join-form').addEventListener('submit', event => {
  event.preventDefault()
  const code = normaliseCode(codeInput.value)
  if (isValidCode(code)) {
    void enterRoom(code)
  } else {
    $('home-error').textContent =
      'That isn’t a Crew Stars room code. Check the four letters and try again.'
    codeInput.focus()
  }
})
codeInput.addEventListener('input', () => {
  codeInput.value = normaliseCode(codeInput.value)
})
$('leave').addEventListener('click', leaveRoom)
addEventListener('hashchange', readLink)

try {
  nameInput.value = localStorage.getItem('name') ?? ''
} catch {
  // As above.
}
nameInput.value ||= randomName()
readLink()
