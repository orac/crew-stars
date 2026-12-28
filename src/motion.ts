// The phone's motion sensors, for lighting that stays put as it's turned, and in
// time for controls too. Nothing here touches the DOM until called.

/** Which way is up, as seen by the screen: x to its right, y up it, z out of it. */
type Up = {x: number; y: number; z: number}

export const upFrom = (beta: number, gamma: number): Up => {
  const [b, g] = [(beta * Math.PI) / 180, (gamma * Math.PI) / 180]
  return {x: -Math.cos(b) * Math.sin(g), y: Math.sin(b), z: Math.cos(b) * Math.cos(g)}
}

/** However the player's holding it comes to count as level, over this many seconds. */
const SETTLE_S = 8
/** How much of a turn of gravity it takes to get to full tilt. */
const FULL = 0.5

/**
 * How far it's been tipped from how it's usually held, from -1 to 1 each way,
 * and what now counts as usual.
 */
export const follow = (usual: Up | null, up: Up, seconds: number) => {
  const from = usual ?? up
  const share = 1 - Math.exp(-seconds / SETTLE_S)
  const clamp = (value: number) => Math.max(-1, Math.min(1, value))
  return {
    usual: {
      x: from.x + (up.x - from.x) * share,
      y: from.y + (up.y - from.y) * share,
      z: from.z + (up.z - from.z) * share
    },
    tilt: {x: clamp((up.x - from.x) / FULL), y: clamp((up.y - from.y) / FULL)}
  }
}

/** Where it's tipped to now. Stays at nothing without sensors or permission. */
export const tilt = {x: 0, y: 0}

let listening = false
const listen = () => {
  if (listening) return
  listening = true
  let usual: Up | null = null
  let last = performance.now()
  addEventListener('deviceorientation', ({beta, gamma}) => {
    if (beta === null || gamma === null) return
    const now = performance.now()
    const next = follow(usual, upFrom(beta, gamma), (now - last) / 1000)
    last = now
    usual = next.usual
    Object.assign(tilt, next.tilt)
  })
}

type Permission = 'granted' | 'denied'
type Asker = {requestPermission?: () => Promise<Permission>}

/**
 * Listens straight away where that's allowed. iPhones have to be asked, from a
 * tap, so there `button` is shown until they have been.
 */
export const setUpMotion = (button: HTMLButtonElement, refused: HTMLElement) => {
  const sensors = [globalThis.DeviceOrientationEvent, globalThis.DeviceMotionEvent] as unknown as (Asker | undefined)[]
  const askers = sensors.filter(sensor => sensor?.requestPermission) as Required<Asker>[]
  if (!askers.length) return listen()
  button.hidden = false
  button.addEventListener('click', async () => {
    // Both at once, as the tap only counts for so long.
    const answers = await Promise.all(askers.map(asker => asker.requestPermission().catch(() => null)))
    // No answer at all means it can be tried again.
    if (answers.includes(null)) return
    button.hidden = true
    if (answers.every(answer => answer === 'granted')) listen()
    else refused.hidden = false
  })
}
