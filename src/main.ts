import '@fontsource/barlow-condensed/latin-600.css'
import '@fontsource/barlow-condensed/latin-700.css'
import '@fontsource/vt323/latin-400.css'
import qrcode from 'qrcode-generator'
import {
  connect,
  describePath,
  generateCode,
  isValidCode,
  normaliseCode,
  relayStatus,
  type Connection
} from './net'
import {createGame, type GameStatus} from './game/game'
import {createHold} from './hold'
import {setUpApp} from './app'

const POLL_MS = 2000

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
const app = setUpApp(() => session === null && !entering)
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

const startSession = (connection: Connection, code: string): Session => {
  const {mesh} = connection
  const {self, nameOf} = mesh
  const errorText = $('room-error')
  const links = new Map<string, string>()

  let gameStatus: GameStatus = 'idle'
  const game = createGame(mesh, code, gameView, {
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
        'The host left. Start a new dive.'
    },
    quit: () => {
      if (confirm('Leave the game and the room?')) leaveRoom()
    }
  })

  const hold = createHold(mesh, startButton, firstLevel, {
    change: () => render(),
    start: game.start
  })

  let retrying = false
  const retry = async () => {
    if (retrying) return
    retrying = true
    lastRetry = performance.now()
    render()
    await connection.reconnect()
    retrying = false
    render()
  }

  type Row = {
    name: string
    link: string
    state: 'here' | 'ready' | 'pending' | 'failed'
  }
  /** Everyone we know of, including those who aren't quite here. */
  const crewRows = (): Row[] => {
    const rows: Row[] = [self, ...mesh.peers()].map(peer => {
      const via = mesh.via(peer)
      return {
        name: nameOf(peer),
        link: peer === self ? 'you' : via ? `via ${nameOf(via)}` : (links.get(peer) ?? 'connected'),
        state: hold.isHolding(peer) ? 'ready' : 'here'
      }
    })
    if (retrying) return [...rows, {name: 'Everyone else', link: 'reconnecting…', state: 'pending'}]
    for (const peer of mesh.unreached()) rows.push({name: nameOf(peer), link: '', state: 'failed'})
    for (const name of [...mesh.mute(), ...connection.failed()]) {
      rows.push({name: name || 'Someone', link: '', state: 'failed'})
    }
    // Trystero also keeps trying for better routes, which isn't worth a mention.
    const settled = mesh.peers().every(peer => mesh.via(peer) === null)
    if (settled && rows.every(({state}) => state !== 'failed') && connection.isConnecting()) {
      rows.push({name: 'Someone', link: 'connecting…', state: 'pending'})
    }
    return rows
  }

  let shown = ''
  const render = () => {
    const peers = mesh.peers()
    const rows = crewRows()
    const pending = rows.filter(({state}) => state === 'pending' || state === 'failed')
    const unreached = mesh.unreached()
    startButton.disabled = gameStatus === 'waiting'
    $('start-label').textContent =
      gameStatus === 'waiting' ? 'Wait' : peers.length ? 'Dive' : 'Practise'
    const missing = hold.missing()
    $('start-hint').textContent =
      gameStatus === 'waiting'
        ? '⏳ You’re in at the next depth'
        : unreached.length
          ? `⚠️ Can’t reach ${unreached.map(nameOf).join(', ')}`
          : pending.length
            ? '⚠️ Someone’s missing'
            : !peers.length
              ? 'Hold to practise'
              : missing.length > peers.length
                ? 'All hold together'
                : missing.length
                  ? `⏳ ${missing.map(peer => (peer === self ? 'you' : nameOf(peer))).join(', ')}`
                  : 'Hold on…'

    $('count').textContent = `(${peers.length + 1}${pending.length ? ` + ${pending.length}?` : ''})`
    const failed = pending.some(({state}) => state === 'failed')
    $('waiting').textContent = failed
      ? 'VPN off? Same Wi-Fi? Then retry. If all else fails, share a hotspot.'
      : peers.length || pending.length
        ? ''
        : 'Nobody else yet.'

    // Replacing a row under someone's finger would swallow their tap.
    const key = JSON.stringify(rows)
    if (key === shown) return
    shown = key
    crewList.replaceChildren(
      ...rows.map(({name, link, state}) => {
        const row = document.createElement('li')
        row.className = state
        row.append(span('lamp', ''), span('name', name), span('link', link))
        if (state === 'failed') {
          const button = document.createElement('button')
          button.type = 'button'
          button.className = 'cap amber retry'
          button.textContent = '↻ Retry'
          button.addEventListener('click', retry)
          row.append(button)
        }
        return row
      })
    )
  }

  const measure = async (peer: string) => {
    const path = connection.connection(peer)
    if (!path) return
    let link: string
    try {
      const [ms, description] = await Promise.all([connection.ping(peer), describePath(path)])
      link = `${Math.round(ms)} ms · ${description}`
    } catch {
      link = 'not responding'
    }
    // They may have left while we were waiting.
    if (mesh.peers().includes(peer)) links.set(peer, link)
  }

  /** How often to try again when this phone loses everyone. They may just have left. */
  const RETRIES = 3
  let retriesLeft = 0
  let lonelySince = performance.now()
  let lastRetry = -Infinity
  const recover = (soon = false) => {
    const now = performance.now()
    if (mesh.peers().length) {
      retriesLeft = RETRIES
      lonelySince = now
      return
    }
    if (!retriesLeft) return
    if (!soon && (now - lonelySince < 5000 || now - lastRetry < 30_000)) return
    retriesLeft--
    void retry()
  }

  const poll = async () => {
    const {open, total} = relayStatus()
    $('relays').textContent = `Matchmaking relays connected: ${open} of ${total}`
    if (connection.relayError() || gameStatus !== 'playing') {
      errorText.textContent = connection.relayError() || errorText.textContent
    }
    await Promise.all(mesh.peers().filter(peer => mesh.via(peer) === null).map(measure))
    if (!stopped) render()
  }

  let stopped = false
  let polling = false
  const timer = setInterval(async () => {
    recover()
    // Pings to a phone that has gone quiet can take a long time to give up.
    if (polling) return
    polling = true
    await poll().finally(() => (polling = false))
  }, POLL_MS)

  // Dropping a VPN or changing Wi-Fi kills connections without a word.
  const networkChanged = () => recover(true)
  const network = (navigator as {connection?: EventTarget}).connection
  addEventListener('online', networkChanged)
  network?.addEventListener('change', networkChanged)

  mesh.onJoin(({peer, again}) => {
    errorText.textContent = ''
    if (!again) void measure(peer).then(() => stopped || render())
  })
  mesh.onLeave(peer => links.delete(peer))
  mesh.onChange(() => stopped || render())

  $('relays').textContent = 'Connecting to matchmaking relays…'
  errorText.textContent = ''
  render()

  $('reconnect').onclick = retry

  return {
    code,
    leave: () => {
      stopped = true
      removeEventListener('online', networkChanged)
      network?.removeEventListener('change', networkChanged)
      hold.destroy()
      game.destroy()
      gameView.hidden = true
      document.body.classList.remove('playing')
      clearInterval(timer)
      return connection.leave()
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
    session = startSession(connect(code, name), code)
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
  void app.refresh()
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
