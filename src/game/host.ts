import {KIND_LIST, KINDS, pick, shuffle, type Kind, type Random} from './kinds.ts'
import type {Control, Down, GaugeInfo, News, Panel, Up} from './protocol.ts'
import {createRecord, giveAwards} from './awards.ts'
import {controlNames, gaugeNames, MAX_GAUGES, objectNames} from './words.ts'

// ---- Difficulty. These are the numbers to fiddle with after a play test. ----
export const TUNING = {
  introSeconds: 5,
  /** Pause between an order ending and the next one arriving. */
  breather: 1.2,
  /** Extra time after the visible countdown ends, to be kind to slow networks. */
  grace: 0.4,
  /** Multiplies each kind's `seconds`. */
  pace: (level: number) => Math.max(0.5, 1.4 * 0.93 ** (level - 1)),
  /** Completed orders needed to clear a level. */
  goal: (level: number, crew: number) => Math.round(crew * (4 + 0.5 * Math.min(level, 8))),
  /** Rows of controls per player. */
  rows: (level: number) => (level < 3 ? 2 : 3),
  /** Chance of an order being for a control on your own panel. */
  ownPanel: 0.12,
  missDamage: (crew: number) => 100 / (3 + 1.2 * crew),
  doneRepair: 3,
  // None when playing alone, as nobody should have both halves of the job.
  gauges: (level: number, crew: number) =>
    level < 5 || crew < 2 ? 0 : Math.min(crew, MAX_GAUGES, 1 + Math.floor((level - 5) / 3) + (crew >= 5 ? 1 : 0)),
  /** First level where some gauges are worked by a valve instead of buttons. */
  valvesFrom: 6,
  gaugeWidth: (level: number) => Math.max(0.24, 0.5 - 0.02 * level),
  /** How violently the gauge's drift changes. */
  gaugeWander: (level: number) => 0.03 + 0.003 * level,
  /** The most one press or bit of a turn can move a gauge. */
  maxNudge: 0.07,
  /**
   * Progress per second from all gauges together, if each is dead centre. It
   * falls to zero at the edge of the safe zone and carries on down outside.
   */
  gaugeBoost: (crew: number) => 0.035 * crew,
  /** The worst a gauge can do, as a multiple of the best. */
  worstBoost: -1.5,
  /** Launch keys: first level, and seconds between goes. */
  keysFrom: 7,
  keysEvery: 18,
  keySeconds: 22,
  /** How far apart, in seconds, two turns can be and still count as together. */
  keyWindow: 0.8,
  /** Worth two ordinary orders, as it occupies two people. */
  keyProgress: 2
}

const STATUS_INTERVAL = 0.2

export type Order = {holder: string; control: Control; owner: string; value: string; allowed: number; elapsed: number}
type Gauge = GaugeInfo & {
  watcher: string
  nudger: string
  value: number
  speed: number
  valve: boolean
}
type Keys = {players: [string, string]; allowed: number; elapsed: number; first: {player: string; at: number} | null}

/**
 * The authoritative game, run on one player's phone. It knows nothing of the
 * network or the clock: feed it messages, who's around, and elapsed time.
 */
export const createHost = (
  send: (player: string, message: Down) => void,
  nameOf: (player: string) => string,
  random: Random = Math.random
) => {
  /** Who did what: this level, and over the whole game. */
  let record = createRecord()
  const fullRecord = createRecord()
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
  let boost = 0
  let keys: Keys | null = null
  /** Picked for the next keys, and just finishing what they're doing. */
  let keyPair: [string, string] | null = null
  let keysIn = 0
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
    // Everyone gets action buttons: they're quick, and the verbs keep them varied.
    const kinds: Kind[] = [deal(true), 'actions']
    timesDealt.set('actions', 1)
    let singles = rows * 2 - 3 - (KINDS[kinds[0]].tall && rows > 2 ? 2 : 0)
    while (singles-- > 0) kinds.push(deal(false, kinds))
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
        watcher: crew[i],
        nudger: crew[(i + 1) % crew.length],
        value: low + width / 2,
        speed: 0,
        valve: level === TUNING.valvesFrom || (level > TUNING.valvesFrom && random() < 0.5)
      }
    })

    const seenKinds = new Set(timesDealt.keys())
    const plans = crew.map(player => {
      const gauge = gauges.find(({watcher}) => watcher === player)
      const nudger = gauges.find(({nudger}) => nudger === player)
      // Gauge duty takes up room and attention, so there's less else to do.
      const rows = gauge || nudger ? 2 : TUNING.rows(level)
      return {player, gauge, nudger, rows, kinds: dealPanel(rows)}
    })
    const names = controlNames(plans.reduce((sum, {kinds}) => sum + kinds.length, 0), random)
    const objects = objectNames(crew.length, random)
    let nextId = 0

    panels = new Map(
      plans.map(({player, gauge, nudger, rows, kinds}) => [
        player,
        {
          rows,
          controls: kinds.map(kind => {
            const options = KINDS[kind].options(random)
            const name = (kind === 'actions' ? objects : names).pop()!
            return {
              id: `c${nextId++}`,
              kind,
              name,
              options,
              digits: KINDS[kind].digits?.(level) ?? 0,
              state: KINDS[kind].stateful ? pick(options, random) : ''
            }
          }),
          gauge: gauge ? {id: gauge.id, name: gauge.name, low: gauge.low, high: gauge.high} : null,
          nudger: nudger ? {id: nudger.id, name: nudger.name, valve: nudger.valve} : null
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
    boost = 0
    keys = keyPair = null
    keysIn = 6
    record = createRecord()
    goal = TUNING.goal(level, crew.length)
    introLeft = TUNING.introSeconds
    phase = 'intro'

    const dealt = new Set(plans.flatMap(({kinds}) => kinds))
    const fresh = [...dealt].filter(kind => !seenKinds.has(kind))
    const news: News[] = []
    if (gauges.length && !TUNING.gauges(level - 1, crew.length)) news.push('gauges')
    if (gauges.length && level === TUNING.valvesFrom) news.push('valves')
    if (crew.length > 1 && level === TUNING.keysFrom) news.push('keys')
    for (const [player, panel] of panels) {
      send(player, {
        t: 'level',
        level,
        panel,
        fresh,
        news,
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
        const {seconds, secondsPerDigit = 0, stateful, target, order} = KINDS[control.kind]
        const value = target
          ? target(random, control.digits)
          : pick(control.options.filter(option => !stateful || option !== control.state), random)
        const extra = secondsPerDigit * Math.max(0, control.digits - 3)
        const allowed = (seconds + extra) * TUNING.pace(level)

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
        awards: giveAwards(cleared ? record : fullRecord, nameOf, random)
      }
    }
    broadcast(lastReport)
  }

  /** 1 in the middle of the safe zone, 0 at its edges, negative outside. */
  const gaugeQuality = ({value, low, high}: Gauge) =>
    Math.max(TUNING.worstBoost, 1 - Math.abs(value - (low + high) / 2) / ((high - low) / 2))

  const moveGauges = (dt: number) => {
    let total = 0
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

      const share = gaugeQuality(gauge)
      total += share
      for (const r of [record, fullRecord]) r.gauge(gauge.watcher, gauge.nudger, share, dt)
    }
    boost = gauges.length ? total / gauges.length : 0
    progress = Math.max(0, progress + boost * TUNING.gaugeBoost(panels.size) * dt)
  }

  const endKeys = (outcome: 'done' | 'missed' | 'void') => {
    if (!keys) return
    for (const player of keys.players) {
      nextOrderIn.set(player, TUNING.breather)
      send(player, {t: 'result', outcome})
    }
    keys = null
    keysIn = TUNING.keysEvery
  }

  const desync = () => {
    if (!keys) return
    keys.first = null
    for (const r of [record, fullRecord]) r.keys(keys.players, false)
    keys.players.forEach(player => send(player, {t: 'desync'}))
  }

  const runKeys = (dt: number) => {
    if (keys) {
      keys.elapsed += dt
      if (keys.first && keys.elapsed - keys.first.at > TUNING.keyWindow) desync()
      if (keys.elapsed > keys.allowed + TUNING.grace) {
        hull -= TUNING.missDamage(panels.size)
        endKeys('missed')
      }
    } else if (keyPair) {
      // Let both finish their current orders first.
      if (keyPair.some(player => orders.has(player))) return
      const allowed = TUNING.keySeconds * TUNING.pace(level)
      keys = {players: keyPair, allowed, elapsed: 0, first: null}
      const [a, b] = keyPair
      send(a, {t: 'key', partner: nameOf(b), ms: allowed * 1000})
      send(b, {t: 'key', partner: nameOf(a), ms: allowed * 1000})
      keyPair = null
    } else if (level >= TUNING.keysFrom && active().length > 1) {
      keysIn -= dt
      if (keysIn <= 0) keyPair = shuffle(active(), random).slice(0, 2) as [string, string]
    }
  }

  const waitingFor = () => active().filter(player => !ready.has(player))

  return {
    /** Starts a new game with whoever is present, skipping ahead if asked. */
    start(first = 1) {
      level = first - 1
      // Skipped levels' controls aren't news; just this level's.
      for (const kind of KIND_LIST) if (KINDS[kind].level < first) timesDealt.set(kind, 1)
      startLevel()
    },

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
      if (keys?.players.some(player => !present.has(player))) endKeys('void')
      if (keyPair?.some(player => !present.has(player))) keyPair = null
    },

    receive(player: string, message: Up) {
      if (message.t === 'ready' && phase === 'report') {
        ready.add(player)
        broadcast({t: 'waiting', count: waitingFor().length})
      } else if (message.t === 'nudge' && phase === 'play') {
        const gauge = gauges.find(({id}) => id === message.gauge)
        if (gauge?.nudger !== player) return
        if (!Number.isFinite(message.amount)) return
        const amount = Math.min(TUNING.maxNudge, Math.max(-TUNING.maxNudge, message.amount))
        gauge.value = Math.min(1, Math.max(0, gauge.value + amount))
        // A firm push also takes the wind out of the drift.
        gauge.speed *= 1 - 0.5 * Math.abs(amount / TUNING.maxNudge)
      } else if (message.t === 'key' && phase === 'play') {
        if (!keys?.players.includes(player)) return
        if (!keys.first) {
          keys.first = {player, at: keys.elapsed}
        } else if (keys.first.player !== player) {
          // A late second turn can arrive just before the tick that would catch it.
          if (keys.elapsed - keys.first.at > TUNING.keyWindow) return desync()
          for (const r of [record, fullRecord]) r.keys(keys.players, true)
          progress += TUNING.keyProgress
          hull = Math.min(100, hull + TUNING.doneRepair)
          endKeys('done')
        }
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
        if (!order) {
          if (!KINDS[control.kind].gradual) {
            for (const r of [record, fullRecord]) r.stray(player)
          }
          return
        }
        for (const r of [record, fullRecord]) r.done(order)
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
            for (const r of [record, fullRecord]) r.missed(order)
            hull -= TUNING.missDamage(panels.size)
            endOrder(order, 'missed')
          }
        }
        for (const player of active()) {
          if (orders.has(player) || keyPair?.includes(player) || keys?.players.includes(player)) continue
          const wait = (nextOrderIn.get(player) ?? 0) - dt
          nextOrderIn.set(player, wait)
          if (wait <= 0) issueOrder(player)
        }
        runKeys(dt)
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
            gauge: gauges.find(({watcher}) => watcher === player)?.value ?? null,
            boost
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
