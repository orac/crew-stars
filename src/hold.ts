// The game starts only when everyone in the room holds the button together, so
// nobody is caught putting the kettle on. Each phone also tells the others what's
// stopping it, so that no phone starts a dive that another knows better than to.
import type {Mesh} from './mesh.ts'
import {assess, ownTroubles, readTroubles, type Facts, type Trouble} from './readiness.ts'
import {isFirst} from './turns.ts'

const HOLD_MS = 3000

type Hold = {
  down: boolean
  /** Level to start from; anything but 1 is for testing. */
  level: number
  troubles: Trouble[]
}

export const createHold = (
  mesh: Mesh,
  button: HTMLButtonElement,
  level: number,
  on: {
    /** What there is to know beyond the mesh. */
    facts: () => Pick<Facts, 'waiting' | 'connecting' | 'failed'>
    /** Something that bears on the dive may have changed. */
    change: () => void
    /** Everyone held on. Called on one phone only. */
    start: (level: number) => void
  }
) => {
  const {self, nameOf} = mesh
  const channel = mesh.channel<Hold>('hold')
  let mine: Hold = {down: false, level, troubles: []}
  const holds = new Map<string, Hold>([[self, mine]])
  let sent = JSON.stringify(mine)
  let enabled = true
  let since: number | null = null
  let started = false
  let frame = 0
  let counted: number | null = null

  const crew = () => [self, ...mesh.peers()]
  const isHolding = (peer: string) => holds.get(peer)?.down ?? false

  const facts = (): Facts => ({
    ...on.facts(),
    self,
    crew: crew(),
    isHolding,
    unreached: mesh.unreached().map(id => ({id, name: nameOf(id)})),
    mismatched: mesh.mismatched(),
    reports: new Map([...holds].map(([peer, {troubles}]) => [peer, troubles]))
  })
  const readiness = () => assess(facts())

  const set = (changes: Partial<Hold>) => {
    mine = {...mine, ...changes}
    holds.set(self, mine)
  }

  /** Seconds left, while it's under way. */
  const countdown = () =>
    since === null ? null : Math.max(0, Math.ceil((since + HOLD_MS - performance.now()) / 1000))

  const run = () => {
    if (since === null) return
    const share = Math.min(1, (performance.now() - since) / HOLD_MS)
    button.style.setProperty('--held', `${share}`)
    if (countdown() !== counted) {
      counted = countdown()
      on.change()
    }
    if (share < 1) {
      frame = requestAnimationFrame(run)
    } else if (!started && crew().length > 1 && isFirst(self, crew())) {
      started = true
      on.start(Math.max(...crew().map(peer => holds.get(peer)?.level ?? 1)))
    }
  }

  const update = () => {
    set({troubles: ownTroubles(facts())})
    const message = JSON.stringify(mine)
    if (message !== sent) {
      sent = message
      channel.send(mine)
    }
    const go = enabled && !readiness().blockers.length
    if (go && since === null) {
      since = performance.now()
      started = false
      run()
    } else if (!go) {
      since = counted = null
      cancelAnimationFrame(frame)
      button.style.setProperty('--held', '0')
    }
    button.classList.toggle('held', isHolding(self))
    on.change()
  }

  const setMine = (down: boolean) => {
    if (isHolding(self) === down) return
    set({down})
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
      holds.set(peer, {
        down: hold?.down === true,
        level: Number(hold?.level) || 1,
        troubles: readTroubles(hold?.troubles)
      })
      update()
    }),
    mesh.onJoin(({peer}) => {
      update()
      channel.send(mine, peer)
    }),
    mesh.onLeave(peer => {
      holds.delete(peer)
      update()
    }),
    // Who can be reached, and who's on what version, change without either.
    mesh.onChange(update)
  ]

  return {
    isHolding,
    readiness,
    countdown,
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
