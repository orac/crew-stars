// The game starts only when everyone in the room holds the button together, so
// nobody is caught putting the kettle on.
import type {Mesh} from './mesh.ts'
import {isFirst} from './turns.ts'

const HOLD_MS = 3000

type Hold = {
  down: boolean
  /** Level to start from; anything but 1 is for testing. */
  level: number
}

export const createHold = (
  mesh: Mesh,
  button: HTMLButtonElement,
  level: number,
  on: {
    /** Someone pressed or let go, or arrived or left. */
    change: () => void
    /** Everyone held on. Called on one phone only. */
    start: (level: number) => void
  }
) => {
  const {self} = mesh
  const channel = mesh.channel<Hold>('hold')
  const holds = new Map<string, Hold>()
  let enabled = true
  let since: number | null = null
  let started = false
  let frame = 0

  const crew = () => [self, ...mesh.peers()]
  const isHolding = (peer: string) => holds.get(peer)?.down ?? false

  const run = () => {
    if (since === null) return
    const share = Math.min(1, (performance.now() - since) / HOLD_MS)
    button.style.setProperty('--held', `${share}`)
    if (share < 1) {
      frame = requestAnimationFrame(run)
    } else if (!started && isFirst(self, crew())) {
      started = true
      on.start(Math.max(...crew().map(peer => holds.get(peer)?.level ?? 1)))
    }
  }

  const update = () => {
    // If someone can be seen but not reached, starting would leave them behind.
    const all = enabled && crew().every(isHolding) && !mesh.unreached().length
    if (all && since === null) {
      since = performance.now()
      started = false
      run()
    } else if (!all) {
      since = null
      cancelAnimationFrame(frame)
      button.style.setProperty('--held', '0')
    }
    button.classList.toggle('held', isHolding(self))
    on.change()
  }

  const setMine = (down: boolean) => {
    if (isHolding(self) === down) return
    const hold = {down, level}
    holds.set(self, hold)
    channel.send(hold)
    update()
  }
  const release = () => setMine(false)

  button.onpointerdown = event => {
    if (!enabled) return
    button.setPointerCapture(event.pointerId)
    setMine(true)
  }
  button.onpointerup = button.onpointercancel = button.onblur = release
  // A long press would otherwise open a menu and steal the finger.
  button.oncontextmenu = event => event.preventDefault()
  button.onkeydown = ({key, repeat}) => {
    if (enabled && !repeat && (key === ' ' || key === 'Enter')) setMine(true)
  }
  button.onkeyup = release

  const subscriptions = [
    channel.listen((hold, peer) => {
      holds.set(peer, {down: hold?.down === true, level: Number(hold?.level) || 1})
      update()
    }),
    mesh.onJoin(({peer}) => {
      const mine = holds.get(self)
      if (mine) channel.send(mine, peer)
      update()
    }),
    mesh.onLeave(peer => {
      holds.delete(peer)
      update()
    })
  ]

  return {
    isHolding,
    /** Everyone still to press, including us. */
    missing: () => crew().filter(peer => !isHolding(peer)),
    setEnabled(value: boolean) {
      enabled = value
      if (!enabled) release()
      update()
    },
    destroy() {
      release()
      since = null
      cancelAnimationFrame(frame)
      subscriptions.forEach(unsubscribe => unsubscribe())
    }
  }
}
