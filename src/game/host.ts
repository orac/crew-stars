import {KIND_LIST, KINDS, pick, shuffle, type Kind, type Random} from './kinds.ts'
import type {Control, Down, GaugeInfo, Panel, Up} from './protocol.ts'
import {createStats} from './stats.ts'
import {controlNames, gaugeNames, MAX_GAUGES} from './words.ts'

// ---- Difficulty. These are the numbers to fiddle with after a play test. ----
export const TUNING = {
  introSeconds: 5,
  /** Pause between an order ending and the next one arriving. */
  breather: 1.2,
  /** Extra time after the visible countdown ends, to be kind to slow networks. */
  grace: 0.4,
  /** Multiplies each kind's `seconds`. */
  pace: (level: number) => Math.max(0.5, 1.4 * 0.91 ** (level - 1)),
  /** Completed orders needed to clear a level. */
  goal: (level: number, crew: number) => Math.round(crew * (4 + 0.5 * Math.min(level, 8))),
  /** Rows of controls per player. */
  rows: (level: number) => (level < 3 ? 2 : 3),
  /** Chance of an order being for a control on your own panel. */
  ownPanel: 0.12,
  missDamage: (crew: number) => 100 / (3 + 1.2 * crew),
  doneRepair: 3,
  gauges: (level: number, crew: number) =>
    level < 2 ? 0 : Math.min(crew, MAX_GAUGES, 1 + Math.floor((level - 2) / 3) + (crew >= 5 ? 1 : 0)),
  gaugeWidth: (level: number) => Math.max(0.22, 0.44 - 0.02 * level),
  /** How violently the gauge's drift changes. */
  gaugeWander: (level: number) => 0.028 + 0.006 * level,
  nudge: 0.07,
  /** Seconds out of the safe zone before it starts to hurt, then hull/second. */
  gaugeGrace: 2,
  gaugeDamage: 2.5
}

const STATUS_INTERVAL = 0.2

type Order = {holder: string; control: Control; owner: string; value: string; allowed: number; elapsed: number}
type Gauge = GaugeInfo & {
  watcher: string
  nudger: string
  value: number
  speed: number
  outside: number
}

/**
 * The authoritative game, run on one player's phone. It knows nothing of the
 * network or the clock: feed it messages, who's around, and elapsed time.
 */
export const createHost = (
  send: (player: string, message: Down) => void,
  random: Random = Math.random
) => {
  const stats = createStats()
  const timesDealt = new Map<Kind, number>()

  let phase: 'intro' | 'play' | 'report' | 'over' = 'over'
  let level = 0
  let present = new Set<string>()
  /** Those dealt a panel this level, whether or not they're still around. */
  let panels = new Map<string, Panel>()
  let orders = new Map<string, Order>()
  let nextOrderIn = new Map<string, number>()
  let gauges: Gauge[] = []
  let recent: string[] = []
  let ready = new Set<string>()
  let introLeft = 0
  let statusIn = 0
  let hull = 100
  let progress = 0
  let goal = 0
  let gaugeTime = 0
  let gaugeSafeTime = 0
  let lastReport: Down | null = null

  const active = () => [...panels.keys()].filter(player => present.has(player))
  const broadcast = (message: Down) => active().forEach(player => send(player, message))

  const deal = (wide: boolean, not: Kind[] = []): Kind => {
    // Least-dealt first, so new kinds show up at once and everything rotates.
    const choices = shuffle(
      KIND_LIST.filter(
        kind =>
          KINDS[kind].level <= level && !!KINDS[kind].wide === wide && !not.includes(kind)
      ),
      random
    ).sort((a, b) => (timesDealt.get(a) ?? 0) - (timesDealt.get(b) ?? 0))
    const kind = choices[0]
    timesDealt.set(kind, (timesDealt.get(kind) ?? 0) + 1)
    return kind
  }

  const dealPanel = (rows: number): Kind[] => {
    const kinds: Kind[] = [deal(true)]
    // Tracing gets two of three rows, as fingers need the room.
    const rowsLeft = rows - (kinds[0] === 'trace' && rows > 2 ? 2 : 1)
    for (let singles = rowsLeft * 2; singles > 0; singles--) kinds.push(deal(false, kinds))
    return shuffle(kinds, random)
  }

  const startLevel = () => {
    level++
    const crew = shuffle([...present], random)

    gauges = gaugeNames(TUNING.gauges(level, crew.length), random).map((name, i) => {
      const width = TUNING.gaugeWidth(level)
      const low = 0.15 + random() * (0.7 - width)
      return {
        id: `g${i}`,
        name,
        low,
        high: low + width,
        // With a crew of one, you do both jobs yourself.
        watcher: crew[i],
        nudger: crew[(i + 1) % crew.length],
        value: low + width / 2,
        speed: 0,
        outside: 0
      }
    })

    const seenKinds = new Set(timesDealt.keys())
    const plans = crew.map(player => {
      const gauge = gauges.find(({watcher}) => watcher === player)
      const nudger = gauges.find(({nudger}) => nudger === player)
      // Someone with both gauge jobs has less room, and enough on their plate.
      const rows = gauge && nudger ? 2 : TUNING.rows(level)
      return {player, gauge, nudger, rows, kinds: dealPanel(rows)}
    })
    const names = controlNames(plans.reduce((sum, {kinds}) => sum + kinds.length, 0), random)

    panels = new Map(
      plans.map(({player, gauge, nudger, rows, kinds}) => [
        player,
        {
          rows,
          controls: kinds.map(kind => {
            const options = KINDS[kind].options(random)
            const name = names.pop()!
            return {
              id: `c${names.length}`,
              kind,
              name,
              options,
              state: KINDS[kind].stateful ? pick(options, random) : ''
            }
          }),
          gauge: gauge ? {id: gauge.id, name: gauge.name, low: gauge.low, high: gauge.high} : null,
          nudger: nudger ? {id: nudger.id, name: nudger.name} : null
        }
      ])
    )

    orders = new Map()
    // Stagger the first orders so that not everyone shouts at once.
    nextOrderIn = new Map(crew.map((player, i) => [player, i * 0.7]))
    recent = []
    ready = new Set()
    hull = 100
    progress = 0
    goal = TUNING.goal(level, crew.length)
    introLeft = TUNING.introSeconds
    phase = 'intro'

    const dealt = new Set(plans.flatMap(({kinds}) => kinds))
    const fresh = [...dealt].filter(kind => !seenKinds.has(kind))
    for (const [player, panel] of panels) {
      send(player, {
        t: 'level',
        level,
        panel,
        fresh,
        firstGauge: gauges.length > 0 && TUNING.gauges(level - 1, crew.length) === 0,
        introMs: introLeft * 1000
      })
    }
  }

  const issueOrder = (holder: string) => {
    const busy = new Set([...orders.values()].map(({control}) => control.id))
    const everyone = active()
    const load = (owner: string) =>
      [...orders.values()].filter(order => order.owner === owner).length

    const others = everyone.filter(player => player !== holder)
    const own = !others.length || random() < TUNING.ownPanel
    // Whoever has least to do comes first, so nobody is swamped or bored.
    const owners = own
      ? [holder, ...others]
      : shuffle(others, random).sort((a, b) => load(a) - load(b)).concat(holder)

    for (const allowRecent of [false, true]) {
      for (const owner of owners) {
        const choices = panels
          .get(owner)!
          .controls.filter(({id}) => !busy.has(id) && (allowRecent || !recent.includes(id)))
        if (!choices.length) continue

        const control = pick(choices, random)
        const {seconds, stateful, target, order} = KINDS[control.kind]
        const value = target
          ? target(random)
          : pick(control.options.filter(option => !stateful || option !== control.state), random)
        const allowed = seconds * TUNING.pace(level)

        recent = [control.id, ...recent].slice(0, Math.max(2, everyone.length))
        orders.set(holder, {holder, control, owner, value, allowed, elapsed: 0})
        send(holder, {t: 'order', text: order(control.name, value), ms: allowed * 1000})
        return
      }
    }
    nextOrderIn.set(holder, 0.5)
  }

  const endOrder = (order: Order, outcome: 'done' | 'missed' | 'void') => {
    orders.delete(order.holder)
    nextOrderIn.set(order.holder, TUNING.breather)
    send(order.holder, {t: 'result', outcome})
  }

  const endLevel = (cleared: boolean) => {
    phase = cleared ? 'report' : 'over'
    lastReport = {
      t: 'report',
      report: {
        cleared,
        level,
        stats: stats.list(),
        gaugeSafe: gaugeTime ? gaugeSafeTime / gaugeTime : null
      }
    }
    broadcast(lastReport)
  }

  const moveGauges = (dt: number) => {
    for (const gauge of gauges) {
      // It's only fair while both halves of the partnership are here.
      if (!present.has(gauge.watcher) || !present.has(gauge.nudger)) continue
      const gaussian =
        Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
      gauge.speed += TUNING.gaugeWander(level) * Math.sqrt(dt) * gaussian - 0.6 * gauge.speed * dt
      gauge.value += gauge.speed * dt
      if (gauge.value < 0 || gauge.value > 1) {
        gauge.value = Math.min(1, Math.max(0, gauge.value))
        gauge.speed = 0
      }

      gaugeTime += dt
      if (gauge.value >= gauge.low && gauge.value <= gauge.high) {
        gauge.outside = 0
        gaugeSafeTime += dt
      } else {
        gauge.outside += dt
        if (gauge.outside > TUNING.gaugeGrace) hull -= TUNING.gaugeDamage * dt
      }
    }
  }

  const waitingFor = () => active().filter(player => !ready.has(player))

  return {
    /** Starts a new game with whoever is present. */
    start: startLevel,

    /** Says who is around. Anyone new joins in from the next level. */
    setPresent(players: Iterable<string>) {
      const before = present
      present = new Set(players)
      if (phase !== 'over') {
        for (const player of present) {
          if (before.has(player)) continue
          if (!panels.has(player)) send(player, {t: 'busy'})
          // Their phone may have dozed off and missed the end of the level.
          else if (phase === 'report' && lastReport) send(player, lastReport)
        }
      }
      for (const order of [...orders.values()]) {
        if (!present.has(order.holder)) {
          orders.delete(order.holder)
          nextOrderIn.set(order.holder, TUNING.breather)
        } else if (!present.has(order.owner)) {
          endOrder(order, 'void')
        }
      }
    },

    receive(player: string, message: Up) {
      if (message.t === 'ready' && phase === 'report') {
        ready.add(player)
        broadcast({t: 'waiting', count: waitingFor().length})
      } else if (message.t === 'nudge' && phase === 'play') {
        const gauge = gauges.find(({id}) => id === message.gauge)
        if (gauge?.nudger !== player) return
        gauge.value = Math.min(1, Math.max(0, gauge.value + (message.up ? 1 : -1) * TUNING.nudge))
        gauge.speed *= 0.5
      } else if (message.t === 'act' && (phase === 'play' || phase === 'intro')) {
        const control = panels.get(player)?.controls.find(({id}) => id === message.control)
        if (!control) return
        if (KINDS[control.kind].stateful) {
          if (!control.options.includes(message.value)) return
          control.state = message.value
        }
        const order = [...orders.values()].find(
          ({control: {id}, value}) => id === control.id && value === message.value
        )
        if (!order) return
        stats.done(control.kind, order.elapsed, order.allowed)
        progress++
        hull = Math.min(100, hull + TUNING.doneRepair)
        endOrder(order, 'done')
        send(player, {t: 'nice', control: control.id})
      }
    },

    tick(dt: number) {
      if (phase === 'over') return

      if (phase === 'intro') {
        introLeft -= dt
        if (introLeft <= 0) phase = 'play'
      } else if (phase === 'play') {
        for (const order of [...orders.values()]) {
          order.elapsed += dt
          if (order.elapsed > order.allowed + TUNING.grace) {
            stats.missed(order.control.kind)
            hull -= TUNING.missDamage(panels.size)
            endOrder(order, 'missed')
          }
        }
        for (const player of active()) {
          if (orders.has(player)) continue
          const wait = (nextOrderIn.get(player) ?? 0) - dt
          nextOrderIn.set(player, wait)
          if (wait <= 0) issueOrder(player)
        }
        moveGauges(dt)
      } else if (!waitingFor().length && present.size) {
        startLevel()
        return
      }

      statusIn -= dt
      if (statusIn <= 0) {
        statusIn = STATUS_INTERVAL
        for (const player of active()) {
          send(player, {
            t: 'status',
            hull: Math.max(0, hull),
            progress,
            goal,
            gauge: gauges.find(({watcher}) => watcher === player)?.value ?? null
          })
        }
      }

      if (phase === 'play') {
        if (hull <= 0) endLevel(false)
        else if (progress >= goal) endLevel(true)
      }
    },

    isOver: () => phase === 'over'
  }
}

export type Host = ReturnType<typeof createHost>
