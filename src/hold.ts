// The game starts only when everyone in the room holds the button together, so
// nobody is caught putting the kettle on.
import type {Room} from 'trystero'

const HOLD_MS = 3000

type Hold = {
  down: boolean
  /** Sector to start from; anything but 1 is for testing. */
  sector: number
}

export const createHold = (
  room: Room,
  self: string,
  button: HTMLButtonElement,
  sector: number,
  on: {
    /** Someone pressed or let go, or arrived or left. */
    change: () => void
    /** Everyone held on. Called on one phone only. */
    start: (sector: number) => void
  }
) => {
  const action = room.makeAction<Hold>('hold')
  const holds = new Map<string, Hold>()
  let enabled = true
  let since: number | null = null
  let started = false
  let frame = 0

  const crew = () => [self, ...Object.keys(room.getPeers())]
  const isHolding = (peer: string) => holds.get(peer)?.down ?? false

  const run = () => {
    if (since === null) return
    const share = Math.min(1, (performance.now() - since) / HOLD_MS)
    button.style.setProperty('--held', `${share}`)
    if (share < 1) {
      frame = requestAnimationFrame(run)
    } else if (!started && crew().sort()[0] === self) {
      started = true
      on.start(Math.max(...crew().map(peer => holds.get(peer)?.sector ?? 1)))
    }
  }

  const update = () => {
    const all = enabled && crew().every(isHolding)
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
    const hold = {down, sector}
    holds.set(self, hold)
    void action.send(hold).catch(console.warn)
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
    action.onMessage((hold, {peerId}) => {
      holds.set(peerId, {down: hold?.down === true, sector: Number(hold?.sector) || 1})
      update()
    }),
    room.onPeerJoin(({peerId}) => {
      const mine = holds.get(self)
      if (mine) void action.send(mine, {target: peerId}).catch(console.warn)
      update()
    }),
    room.onPeerLeave(({peerId}) => {
      holds.delete(peerId)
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
