import {
  GAUGE_TOPICS, KIND_LIST, KINDS, pick, shuffle, type GaugeStyle, type Kind, type Random,
  type Topic
} from './kinds.ts'
import type {Control, Down, GaugeInfo, Panel, Report, Up} from './protocol.ts'
import {createRecord, giveAwards, giveHonours} from './awards.ts'
import {chooseGauges, controlNames, objectNames} from './words.ts'

// ---- Difficulty. These are the numbers to fiddle with after a play test. ----
export const TUNING = {
  introSeconds: 5,
  /** Pause between an order ending and the next one arriving. */
  breather: 1.2,
  /** How long a level waits for any of its crew to come back before it's dealt afresh. */
  abandonedAfter: 5,
  /** The same, when it was done in time and deserves a quick “Nice!” */
  niceBreather: 0.95,
  /** Extra time after the visible countdown ends, to be kind to slow networks. */
  grace: 0.4,
  /** Multiplies each kind's `seconds`. */
  pace: (level: number) => Math.max(0.5, 1.4 * 0.93 ** (level - 1)),
  /** Completed orders needed to clear a level. */
  goal: (level: number, crew: number) => Math.round(crew * (4 + 0.5 * Math.min(level, 8))),
  /** Rows of controls per player. */
  rows: (level: number) => (level < 3 ? 2 : 3),
  /** Chance of a panel with no big controls, given enough small ones. */
  allSmall: 0.35,
  /** Chance of an order being for a control on your own panel. */
  ownPanel: 0.12,
  missDamage: (crew: number) => 100 / (3 + 1.2 * crew),
  doneRepair: 3,
  // None when playing alone, as nobody should have both halves of the job.
  gaugesFrom: 5,
  // Otherwise each takes two people, as two instruments don't fit on a small screen.
  gauges: (level: number, crew: number) =>
    level < TUNING.gaugesFrom ? 0 : Math.min(Math.floor(crew / 2), 1 + Math.floor((level - TUNING.gaugesFrom) / 3) + (crew >= 5 ? 1 : 0)),
  /** The earliest level for each style of gauge. */
  gaugeStyles: {wheel: 5, helm: 5, throttle: 6, valve: 6} as Record<GaugeStyle, number>,
  /** How far a gauge can drift from where its throttle is set. Any more could be out of reach. */
  throttleSlip: 0.28,
  gaugeWidth: (level: number) => Math.max(0.24, 0.5 - 0.02 * level),
  /** How violently the gauge's drift changes. */
  gaugeWander: (level: number) => 0.03 + 0.003 * level,
  /** The most one bit of a turn can move a gauge. */
  maxNudge: 0.07,
  /**
   * Progress per second from all gauges together, if each is dead centre. It
   * falls to zero at the edge of the safe zone and carries on down outside.
   */
  gaugeBoost: (crew: number) => 0.035 * crew,
  /** The worst a gauge can do, as a multiple of the best. */
  worstBoost: -1.5,
  /** Dive keys: first level, and seconds between goes. */
  keysFrom: 9,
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
  let fullRecord = createRecord()
  let timesDealt = new Map<Kind, number>()

  let gaugesDealt = new Map<GaugeStyle, number>()

  /** What each player has practised, and the level they first did. */
  let learnt = new Map<string, Map<Topic, number>>()
  let toLearn = new Map<string, Topic[]>()

  let phase: 'drill' | 'intro' | 'play' | 'over' = 'over'
  let level = 0
  /** Everyone who's around, whether or not they're in this level. */
  let present = new Set<string>()
  /** By player, for those dealt one this level, whether or not they're still around. */
  let panels = new Map<string, Panel>()
  let orders = new Map<string, Order>()
  let nextOrderIn = new Map<string, number>()
  let gauges: Gauge[] = []
  let recent: string[] = []
  let ready = new Set<string>()
  let introLeft = 0
  let statusIn = 0
  /** Seconds with nobody active. Not saved, so a new host starts the wait again. */
  let abandonedFor = 0
  let hull = 100
  /** What was left of it after each level so far. */
  let hulls: number[] = []
  let progress = 0
  let goal = 0
  let boost = 0
  let keys: Keys | null = null
  /** Picked for the next keys, and just finishing what they're doing. */
  let keyPair: [string, string] | null = null
  let keysIn = 0
  /** On the level before this one. */
  let lastReport: Report | null = null

  const dealt = () => [...panels.keys()]
  /** Dealt and present: those actually playing this level. */
  const active = () => dealt().filter(player => present.has(player))
  const broadcast = (message: Down) => active().forEach(player => send(player, message))

  const known = (player: string) => learnt.get(player) ?? new Map<Topic, number>()
  const learn = (player: string, topics: Topic[]) => {
    const all = known(player)
    for (const topic of topics) if (!all.has(topic)) all.set(topic, level)
    learnt.set(player, all)
  }
  const knownKinds = (player: string) => KIND_LIST.filter(kind => known(player).has(kind))
  /** Knows enough to fill a panel, so there's room to learn about something other than controls. */
  const isSeasoned = (player: string) => knownKinds(player).some(kind => KINDS[kind].wide)

  /** Least dealt first, so that everything rotates. */
  const byRarity = (kinds: Kind[]) =>
    shuffle(kinds, random).sort((a, b) => (timesDealt.get(a) ?? 0) - (timesDealt.get(b) ?? 0))

  /** The next kind of control for a player to learn, if there are any left. */
  const chooseNewKind = (player: string, rows: number, taken: Set<Kind>): Kind | undefined => {
    const has = known(player)
    const choices = byRarity(KIND_LIST.filter(kind => {
      const {level: from, after, roomy} = KINDS[kind]
      return kind !== 'actions' && from <= level && !has.has(kind) && (!after || has.has(after)) &&
        (!roomy || rows > 2)
    }))
    // Spread them around, so that not everyone is new to the same thing.
    choices.sort((a, b) => Number(taken.has(a)) - Number(taken.has(b)))
    // Something small to begin with. Then something big, or the panel would need repeats.
    const wide = has.has('actions')
    if (isSeasoned(player)) return choices[0]
    return choices.find(kind => wide ? KINDS[kind].tall : !KINDS[kind].wide)
  }

  const sizeOf = (kind: Kind, rows: number) =>
    KINDS[kind].wide ? (KINDS[kind].tall && rows > 2 ? 4 : 2) : 1

  /** A panel of what they know, with `fresh` if there is one. Null if that would take repeats. */
  const fillPanel = (player: string, rows: number, fresh?: Kind): Kind[] | null => {
    const others = byRarity(knownKinds(player).filter(kind => kind !== 'actions' && (!KINDS[kind].roomy || rows > 2)))
    const small = others.filter(kind => !KINDS[kind].wide)
    // Everyone gets action buttons: they're quick, and the verbs keep them varied.
    const kinds: Kind[] = fresh ? ['actions', fresh] : ['actions']
    const space = kinds.reduce((left, kind) => left - sizeOf(kind, rows), rows * 2)
    if (fresh && KINDS[fresh].wide) {
      return small.length >= space ? [...kinds, ...small.slice(0, space)] : null
    }
    const wides: (Kind | null)[] = others.filter(kind => KINDS[kind].wide)
    if (random() < TUNING.allSmall) wides.unshift(null)
    else wides.push(null)
    for (const wide of wides) {
      const left = space - (wide ? sizeOf(wide, rows) : 0)
      if (left < 0 || left > small.length) continue
      return [...kinds, ...(wide ? [wide] : []), ...small.slice(0, left)]
    }
    return null
  }

  const dealPanel = (player: string, most: number, fresh?: Kind): {rows: number; kinds: Kind[]} => {
    let rows = most
    let kinds = fillPanel(player, rows, fresh)
    if (!kinds && rows > 2) kinds = fillPanel(player, (rows = 2), fresh)
    if (!kinds) {
      // A beginner's panel has two of each thing.
      const pair: Kind[] = ['actions', fresh ?? knownKinds(player).find(kind => !KINDS[kind].wide && kind !== 'actions') ?? 'actions']
      kinds = [...pair, ...pair]
    }
    for (const kind of new Set(kinds)) timesDealt.set(kind, (timesDealt.get(kind) ?? 0) + 1)
    return {rows, kinds: shuffle(kinds, random)}
  }

  /** Decides who does what on this level, with no more than one new thing each after their first. */
  const plan = () => {
    const crew = shuffle([...present], random)
    const seasoned = crew.filter(isSeasoned)
    const styles = shuffle(Object.keys(TUNING.gaugeStyles) as GaugeStyle[], random)
      .filter(style => TUNING.gaugeStyles[style] <= level)
      .sort((a, b) => (gaugesDealt.get(a) ?? 0) - (gaugesDealt.get(b) ?? 0))
    gauges = chooseGauges(TUNING.gauges(level, seasoned.length), styles, random).map(({name, style}, i) => {
      gaugesDealt.set(style, (gaugesDealt.get(style) ?? 0) + 1)
      const width = TUNING.gaugeWidth(level)
      const low = 0.15 + random() * (0.7 - width)
      return {
        id: `g${i}`,
        name,
        style,
        low,
        high: low + width,
        watcher: seasoned[2 * i],
        nudger: seasoned[2 * i + 1],
        value: low + width / 2,
        speed: 0
      }
    })

    // Keys are no use to one person, so at least two must know or be free to learn.
    const dutyOf = (player: string) =>
      gauges.find(({watcher, nudger}) => watcher === player || nudger === player)
    const canTurnKeys = level < TUNING.keysFrom ? [] : seasoned.filter(player => {
      const duty = dutyOf(player)
      return known(player).has('keys') || !duty || known(player).has(GAUGE_TOPICS[duty.style])
    })

    const taken = new Set<Kind>()
    return crew.map(player => {
      const duty = dutyOf(player)
      const has = known(player)
      const lessons: Topic[] = []
      if (duty && !has.has(GAUGE_TOPICS[duty.style])) lessons.push(GAUGE_TOPICS[duty.style])
      else if (!has.has('keys') && canTurnKeys.length > 1 && canTurnKeys.includes(player)) lessons.push('keys')
      // Gauge duty takes up room and attention, so there's less else to do.
      const rows = duty ? 2 : TUNING.rows(level)
      const fresh = lessons.length ? undefined : chooseNewKind(player, rows, taken)
      if (fresh) taken.add(fresh)
      if (!has.has('actions')) lessons.push('actions')
      if (fresh) lessons.push(fresh)
      return {
        player,
        lessons,
        gauge: duty?.watcher === player ? duty : undefined,
        nudger: duty?.nudger === player ? duty : undefined,
        ...dealPanel(player, rows, fresh)
      }
    })
  }

  /** Deals the next level, or the same one again. */
  const startLevel = (next = level + 1) => {
    level = next
    const veterans = new Set(dealt())
    const plans = plan()
    const crew = plans.map(({player}) => player)
    const names = controlNames(plans.reduce((sum, {kinds}) => sum + kinds.length, 0), random)
    const boards = plans.flatMap(({kinds}) => kinds).filter(kind => kind === 'actions')
    const objects = objectNames(boards.length, random)
    let nextId = 0

    panels = new Map(
      plans.map(({player, gauge, nudger, rows, kinds}) => [
        player,
        {
          rows,
          controls: kinds.map(kind => {
            const practice = level - (known(player).get(kind) ?? level)
            const options = KINDS[kind].options(random, practice)
            const name = (kind === 'actions' ? objects : names).pop()!
            return {
              id: `c${nextId++}`,
              kind,
              name,
              options,
              digits: KINDS[kind].digits?.(practice) ?? 0,
              state: KINDS[kind].stateful ? pick(options, random) : ''
            }
          }),
          gauge: gauge ? {id: gauge.id, name: gauge.name, style: gauge.style, low: gauge.low, high: gauge.high} : null,
          nudger: nudger ? {id: nudger.id, name: nudger.name, style: nudger.style, at: nudger.value} : null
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
    abandonedFor = 0
    record = createRecord()
    goal = TUNING.goal(level, crew.length)
    phase = 'drill'

    toLearn = new Map()
    for (const {player, lessons} of plans) {
      const report = veterans.has(player) ? lastReport : null
      // With nothing to learn, there's still the report to read.
      if (!lessons.length && !report) ready.add(player)
      toLearn.set(player, lessons)
      send(player, {
        t: 'level', level, panel: panels.get(player)!, drills: lessons, report, ready: ready.has(player)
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
    nextOrderIn.set(order.holder, outcome === 'done' ? TUNING.niceBreather : TUNING.breather)
    send(order.holder, {t: 'result', outcome})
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
      let [lowest, highest] = [0, 1]
      if (gauge.style === 'throttle') {
        const {at} = panels.get(gauge.nudger)!.nudger!
        lowest = Math.max(0, at - TUNING.throttleSlip)
        highest = Math.min(1, at + TUNING.throttleSlip)
      }
      if (gauge.value < lowest || gauge.value > highest) {
        gauge.value = Math.min(highest, Math.max(lowest, gauge.value))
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
      nextOrderIn.set(player, outcome === 'done' ? TUNING.niceBreather : TUNING.breather)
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

  const keyholders = () => active().filter(player => known(player).has('keys'))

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
    } else if (keyholders().length > 1) {
      keysIn -= dt
      if (keysIn <= 0) keyPair = shuffle(keyholders(), random).slice(0, 2) as [string, string]
    }
  }

  /** Brings someone up to date, whatever they missed. */
  const resync = (player: string) => {
    const panel = panels.get(player)
    if (!panel) return send(player, {t: 'busy'})
    const learning = phase === 'drill' && !ready.has(player)
    send(player, {
      t: 'level', level, panel,
      drills: learning ? toLearn.get(player) ?? [] : [],
      report: phase === 'drill' ? lastReport : null,
      ready: !learning
    })
    if (phase !== 'drill') {
      send(player, {t: 'dive', introMs: phase === 'intro' ? Math.max(0, introLeft * 1000) : 0})
    }
  }

  /** Everything another phone would need to carry on, as plain data. */
  const save = () => ({
    phase, level, introLeft, hull, hulls, progress, goal, boost, keysIn, gauges, recent, lastReport,
    orders: [...orders.values()],
    keys, keyPair,
    present: [...present],
    panels: [...panels],
    nextOrderIn: [...nextOrderIn],
    ready: [...ready],
    timesDealt: [...timesDealt],
    gaugesDealt: [...gaugesDealt],
    learnt: [...learnt].map(([player, topics]) => [player, [...topics]] as const),
    toLearn: [...toLearn],
    record: record.save(),
    fullRecord: fullRecord.save()
  })

  const load = (saved: ReturnType<typeof save>) => {
    // A copy, as this would otherwise share objects with whoever saved it.
    const state: typeof saved = structuredClone(saved)
    ;({phase, level, introLeft, hull, hulls, progress, goal, boost, keysIn, gauges, recent, lastReport, keys, keyPair} = state)
    present = new Set(state.present)
    panels = new Map(state.panels)
    nextOrderIn = new Map(state.nextOrderIn)
    ready = new Set(state.ready)
    timesDealt = new Map(state.timesDealt)
    gaugesDealt = new Map(state.gaugesDealt)
    learnt = new Map(state.learnt.map(([player, topics]) => [player, new Map(topics)]))
    toLearn = new Map(state.toLearn)
    record = createRecord(state.record)
    fullRecord = createRecord(state.fullRecord)
    // An order's control must be the very one on the panel, as its state changes.
    orders = new Map(
      state.orders.map(order => {
        const control = panels.get(order.owner)!.controls.find(({id}) => id === order.control.id)!
        return [order.holder, {...order, control}]
      })
    )
  }

  const waitingFor = () => active().filter(player => !ready.has(player))

  return {
    /** Starts a new game with whoever is present, skipping ahead if asked. */
    start(first = 1) {
      // Whoever skips levels is taken to have learnt what they might have on the way.
      for (level = 1; level < first; level++) {
        for (const {player, lessons} of plan()) learn(player, lessons)
      }
      level = first - 1
      startLevel()
    },

    save,

    /** Carries on a game that another phone was running. */
    takeOver(saved: ReturnType<typeof save>, players: Iterable<string>) {
      load(saved)
      present = new Set(players)
      // The copy may be a moment old, so call off anything in progress and send
      // everyone a fresh start on the same panels.
      orders = new Map()
      keys = keyPair = null
      keysIn = Math.max(keysIn, 6)
      nextOrderIn = new Map(dealt().map((player, i) => [player, 1.5 + i * 0.7]))
      for (const player of present) {
        resync(player)
        send(player, {t: 'host'})
      }
    },

    /** Sends someone everything again, as they may have missed some of it. */
    refresh(player: string) {
      if (phase === 'over' || !present.has(player)) return
      resync(player)
      const order = orders.get(player)
      if (order) {
        send(player, {
          t: 'order',
          text: KINDS[order.control.kind].order(order.control.name, order.value),
          ms: Math.max(0, order.allowed - order.elapsed) * 1000
        })
      }
      const partner = keys?.players.includes(player) && keys.players.find(other => other !== player)
      if (keys && partner) {
        send(player, {t: 'key', partner: nameOf(partner), ms: Math.max(0, keys.allowed - keys.elapsed) * 1000})
      }
    },

    /** Gives someone who reloaded the page their old place back. */
    rejoin(before: string, now: string) {
      // Their place may have been dealt away, but what they've learnt is still theirs.
      const remembered = panels.has(before) || learnt.has(before)
      if (phase === 'over' || !remembered || panels.has(now) || present.has(before)) return
      load(
        JSON.parse(JSON.stringify(save()), (_, value) => (value === before ? now : value))
      )
      // The next setPresent() will see them as a new arrival, and bring them up to date.
      present.delete(now)
    },

    /** Changes when there's something it would be a pity to lose. */
    stage: () => `${level} ${phase}`,

    /** Says who is around. Anyone new joins in from the next level. */
    setPresent(players: Iterable<string>) {
      const before = present
      present = new Set(players)
      if (phase !== 'over') {
        for (const player of present) {
          if (before.has(player)) continue
          resync(player)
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
      if (message.t === 'drilled' && phase === 'drill' && message.level === level) {
        if (!panels.has(player)) return
        learn(player, toLearn.get(player) ?? [])
        ready.add(player)
      } else if (message.t === 'nudge' && phase === 'play') {
        const gauge = gauges.find(({id}) => id === message.gauge)
        if (gauge?.nudger !== player) return
        if (!Number.isFinite(message.amount)) return
        let amount = Math.min(TUNING.maxNudge, Math.max(-TUNING.maxNudge, message.amount))
        if (gauge.style === 'throttle') {
          // It can only move the gauge as far as the lever goes.
          const lever = panels.get(player)!.nudger!
          const before = lever.at
          lever.at = Math.min(1, Math.max(0, before + amount))
          amount = lever.at - before
        }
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

      // With none of its crew here, the level stands still. If they stay away,
      // it's dealt again to whoever is waiting, without the last level's report,
      // which wasn't theirs.
      if (!active().length) {
        abandonedFor = present.size ? abandonedFor + dt : 0
        if (abandonedFor >= TUNING.abandonedAfter) {
          lastReport = null
          startLevel(level)
        }
        return
      }
      abandonedFor = 0

      if (phase === 'drill') {
        if (!waitingFor().length) {
          phase = 'intro'
          introLeft = TUNING.introSeconds
          ready = new Set()
          broadcast({t: 'dive', introMs: introLeft * 1000})
        }
      } else if (phase === 'intro') {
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
      }

      statusIn -= dt
      if (statusIn <= 0) {
        statusIn = STATUS_INTERVAL
        const waiting = phase === 'drill' ? waitingFor().length : 0
        for (const player of active()) {
          send(player, {
            t: 'status',
            hull: Math.max(0, hull),
            progress,
            goal,
            gauge: gauges.find(({watcher}) => watcher === player)?.value ?? null,
            boost,
            waiting
          })
        }
      }

      if (phase === 'play') {
        if (hull <= 0) {
          phase = 'over'
          const awards = giveHonours(fullRecord, nameOf, random)
          for (const player of present) {
            const award = awards.find(({ids}) => ids.includes(player))
            send(player, {
              t: 'over',
              report: {level, awards},
              voyage: {
                crew: panels.size, level, hulls, ...fullRecord.totals(player),
                award: award ? {title: award.title, why: award.why} : null
              }
            })
          }
        } else if (progress >= goal) {
          hulls.push(Math.round(hull))
          lastReport = {level, awards: giveAwards(record, nameOf, random)}
          startLevel()
        }
      }
    },

    isOver: () => phase === 'over'
  }
}

export type Host = ReturnType<typeof createHost>
export type SavedGame = ReturnType<Host['save']>
