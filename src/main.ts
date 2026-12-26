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
import {pick} from './game/random'
import {createHold} from './hold'
import {isOutdated, setUpApp} from './app'
import {announce, isStuck, listNames} from './readiness'
import {read, write} from './storage'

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

const randomName = () =>
  `${pick(['Captain', 'Ensign', 'Doctor', 'Bosun', 'Engineer', 'Admiral'], Math.random)} ` +
  pick(['Wobble', 'Sprocket', 'Barnacle', 'Biscuit', 'Halibut', 'Fader', 'Kelp'], Math.random)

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

/** Leaving alone what hasn't changed, so that screen readers don't repeat it. */
const setText = (element: HTMLElement, text: string) => {
  if (element.textContent !== text) element.textContent = text
}

/** How often to try again when this phone loses everyone. They may just have left. */
const RETRIES = 3

/** Reconnecting: when asked to, and by itself if this phone loses everyone. */
const createReconnector = (connection: Connection, changed: () => void) => {
  let busy = false
  let retriesLeft = 0
  let lonelySince = performance.now()
  let lastRetry = -Infinity

  const retry = async () => {
    if (busy) return
    busy = true
    lastRetry = performance.now()
    changed()
    await connection.reconnect()
    busy = false
    changed()
  }

  /** To be called every so often, and with `soon` when the network changes. */
  const check = (soon = false) => {
    const now = performance.now()
    if (connection.mesh.peers().length) {
      retriesLeft = RETRIES
      lonelySince = now
      return
    }
    if (!retriesLeft) return
    if (!soon && (now - lonelySince < 5000 || now - lastRetry < 30_000)) return
    retriesLeft--
    void retry()
  }

  return {retry, check, busy: () => busy}
}

/** Says who is on another version of the game, and finds out whether it's this phone that's behind. */
const createVersionCheck = (changed: () => void) => {
  let outdated: boolean | null | undefined
  let checkedFor = ''
  let stopped = false

  const check = (strangers: {id: string}[]) => {
    const key = strangers.map(({id}) => id).sort().join()
    if (key === checkedFor) return
    checkedFor = key
    if (!key) return void (outdated = undefined)
    void isOutdated().then(result => {
      if (stopped || key !== checkedFor) return
      outdated = result
      changed()
    })
  }

  const show = (names: string[]) => {
    const notice = $('versions')
    notice.hidden = !names.length
    if (!names.length) return
    const who = listNames(names)
    const has = names.length > 1 ? 'have' : 'has'
    setText(
      $('versions-text'),
      outdated
        ? 'This phone has an old version of the game.'
        : outdated === false
          ? `${who} ${has} an old version of the game. Ask them to reload the page.`
          : `${who} ${has} a different version of the game. You should all reload the page.`
    )
    // Only ever by hand: reloading leaves the room.
    $('reload').hidden = outdated !== true && outdated !== null
  }

  return {
    update: (strangers: {id: string; name: string}[]) => {
      check(strangers)
      show(strangers.map(({name}) => name))
    },
    /** Whether it's this phone that's behind, if we know. */
    outdated: () => outdated,
    stop: () => {
      stopped = true
      $('versions').hidden = true
    }
  }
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

  const failedNames = () => [...mesh.mute(), ...connection.failed()]

  const reconnector = createReconnector(connection, () => render())
  const versions = createVersionCheck(() => render())

  const hold = createHold(mesh, startButton, firstLevel, {
    facts: () => ({
      waiting: gameStatus === 'waiting',
      // Trystero also keeps trying for better routes, which isn't worth a mention.
      connecting:
        reconnector.busy() ||
        (mesh.peers().every(peer => mesh.via(peer) === null) &&
          !mesh.unreached().length &&
          !failedNames().length &&
          connection.isConnecting()),
      failed: reconnector.busy() ? [] : failedNames()
    }),
    change: () => render(),
    start: game.start
  })

  type Row = {
    name: string
    link: string
    state: 'here' | 'ready' | 'pending' | 'failed' | 'stranger'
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
    for (const {name} of mesh.mismatched()) {
      rows.push({name, link: versions.outdated() === false ? 'old version' : 'other version', state: 'stranger'})
    }
    if (reconnector.busy()) return [...rows, {name: 'Everyone else', link: 'reconnecting…', state: 'pending'}]
    for (const peer of mesh.unreached()) rows.push({name: nameOf(peer), link: '', state: 'failed'})
    for (const name of failedNames()) rows.push({name: name || 'Someone', link: '', state: 'failed'})
    if (hold.readiness().warnings.some(({kind}) => kind === 'connecting')) {
      rows.push({name: 'Someone', link: 'connecting…', state: 'pending'})
    }
    return rows
  }

  let shown = ''
  const render = () => {
    const peers = mesh.peers()
    const strangers = mesh.mismatched()
    versions.update(strangers)
    const rows = crewRows()
    const pending = rows.filter(({state}) => state === 'pending' || state === 'failed')
    startButton.disabled = gameStatus === 'waiting'
    setText($('start-label'), gameStatus === 'waiting' ? 'Wait' : 'Dive')
    const readiness = hold.readiness()
    const {text, detail} = announce(readiness, {
      self,
      nameOf,
      crew: peers.length + 1,
      holding: hold.isHolding(self),
      countdown: hold.countdown(),
      outdated: versions.outdated()
    })
    setText($('start-hint'), text)
    setText($('start-detail'), detail)
    // Only trouble is worth covering the crew list for, or they couldn't see who's holding.
    $('start-message').classList.toggle('raised', hold.isHolding(self) && isStuck(readiness))

    $('count').textContent = `(${peers.length + 1}${pending.length ? ` + ${pending.length}?` : ''})`
    const failed = pending.some(({state}) => state === 'failed')
    $('waiting').textContent = failed
      ? 'VPN off? Same Wi-Fi? Then retry. If all else fails, share a hotspot.'
      : peers.length || pending.length || strangers.length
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
          button.addEventListener('click', reconnector.retry)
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
    reconnector.check()
    // Pings to a phone that has gone quiet can take a long time to give up.
    if (polling) return
    polling = true
    await poll().finally(() => (polling = false))
  }, POLL_MS)

  // Dropping a VPN or changing Wi-Fi kills connections without a word.
  const networkChanged = () => reconnector.check(true)
  const network = (navigator as {connection?: EventTarget}).connection
  addEventListener('online', networkChanged)
  network?.addEventListener('change', networkChanged)

  mesh.onJoin(({peer, again}) => {
    errorText.textContent = ''
    if (!again) void measure(peer).then(() => stopped || render())
  })
  mesh.onLeave(peer => links.delete(peer))

  $('relays').textContent = 'Connecting to matchmaking relays…'
  errorText.textContent = ''
  render()

  $('reconnect').onclick = reconnector.retry
  $('reload').onclick = () => location.reload()

  return {
    code,
    leave: () => {
      stopped = true
      removeEventListener('online', networkChanged)
      network?.removeEventListener('change', networkChanged)
      hold.destroy()
      versions.stop()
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
  write('localStorage', 'name', name)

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

nameInput.value = read('localStorage', 'name') || randomName()
readLink()
