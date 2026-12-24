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

const POLL_MS = 2000
const MAX_NAME = 20

const $ = <T extends HTMLElement>(id: string) =>
  document.getElementById(id) as T

const home = $('home')
const roomView = $('room')
const nameInput = $<HTMLInputElement>('name')
const codeInput = $<HTMLInputElement>('code')
const crewList = $('crew')

type Session = {code: string; leave: () => Promise<void>}
let session: Session | null = null
// Trystero refuses to rejoin a room until the previous leave() has finished.
let leaving: Promise<void> = Promise.resolve()

const pick = (options: string[]) =>
  options[Math.floor(Math.random() * options.length)]

const randomName = () =>
  `${pick(['Captain', 'Ensign', 'Doctor', 'Cadet', 'Engineer', 'Pilot'])} ` +
  pick(['Wobble', 'Sprocket', 'Nebula', 'Biscuit', 'Quasar', 'Fader', 'Comet'])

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

const startSession = (room: Room, code: string, myName: string): Session => {
  const errorText = $('room-error')
  const links = new Map<string, string>()
  // null is what others hold for us until our name arrives.
  const names = room.makeUserState<string | null>('name', null, {
    validate: isName
  })

  const render = () => {
    const peers = Object.entries(room.getPeers())
    const me = document.createElement('li')
    me.append(span('name', myName), span('link', 'you'))

    crewList.replaceChildren(
      me,
      ...peers.map(([peerId, {userId}]) => {
        const row = document.createElement('li')
        row.append(
          span('name', names.get(userId) ?? 'Unknown crew member'),
          span('link', links.get(peerId) ?? 'measuring…')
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

  await leaving
  if (session) return
  try {
    session = startSession(connect(code), code, name)
  } catch (error) {
    homeError.textContent = `Couldn’t open the room: ${(error as Error).message}`
    return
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
