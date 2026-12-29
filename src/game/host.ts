import {clamp} from './geometry.ts'
import {pick, shuffle, type Random} from './random.ts'
import type {Control, Down, Report, Up} from './protocol.ts'
import {createRecord, emptyRecord, giveAwards, giveHonours, type CrewRecord, type Job} from './awards.ts'
import {dealLevel, plan} from './deal.ts'
import {
  countdown, expired, isHolding, learn, msLeft, practise, rest, seatOf,
  type Career, type Dealt, type Game, type Holding, type OrderTask, type PlayerId, type SeatId
} from './state.ts'
import {TUNING} from './tuning.ts'
import {CONTROLS, GAUGES, KIND_LIST} from './widgets/index.ts'
import {ask, follow, secondsFor, stepsFor, unstarted} from './widgets/widget.ts'
import {qualityOf} from './zone.ts'

export {TUNING}

const STATUS_INTERVAL = 0.2

/** How a task ended: `void` is when it was nobody's fault. */
type Outcome = Extract<Down, {t: 'result'}>['outcome']

const newCareer = (): Career => ({
  seats: [], timesDealt: {}, gaugesDealt: {}, hulls: [], lastReport: null, citations: [], record: emptyRecord()
})

/**
 * The authoritative game, run on one player's phone. It knows nothing of the
 * network or the clock: feed it messages, who's around, and elapsed time.
 */
export const createHost = (
  send: (player: PlayerId, message: Down) => void,
  nameOf: (player: PlayerId) => string,
  random: Random = Math.random
) => {
  /**
   * Null until it's started or taken over. The helpers below are only for when
   * there is one.
   */
  let game: Game | null = null
  /** Everyone who's around, seated or not. Known before there's a game, so kept beside it. */
  let present = new Set<PlayerId>()
  // These two aren't saved, so a new host starts its waits afresh.
  let statusIn = 0
  /** Seconds stalled with enough people present to deal the level again. */
  let abandonedFor = 0

  // The game deals in seats, and the network in phones. These cross between them.
  const phoneAt = (seat: SeatId) => game!.seats[seat].occupant
  const nameAt = (seat: SeatId) => nameOf(phoneAt(seat))
  const tell = (seat: SeatId, message: Down) => send(phoneAt(seat), message)
  const isHere = (seat: SeatId) => present.has(phoneAt(seat))
  const dealtIn = (seat: SeatId) => game!.level.crew.find(dealt => dealt.seat === seat)!
  const dealtTo = (player: PlayerId) => {
    const seat = game && seatOf(game, player)
    return seat ? game!.level.crew.find(dealt => dealt.seat === seat.id) : undefined
  }
  const toReport = (report: Career['lastReport']): Report | null =>
    report && {level: report.level, awards: report.awards.map(award => ({...award, ids: award.ids.map(phoneAt)}))}

  /** Dealt and present: those actually playing this level. */
  const active = () => game!.level.crew.filter(({seat}) => isHere(seat))
  /** It takes two: with fewer of its crew here, the level stands still. */
  const stalled = () => active().length < 2
  const waitingFor = () => active().filter(({ready}) => !ready)
  /** Those with an order to shout, in the order they were given it. */
  const holding = () => game!.level.crew.filter(isHolding).sort((a, b) => a.task.nth - b.task.nth)

  /** Writes something down for both this level and the whole game. */
  const note = (write: (record: CrewRecord<SeatId>) => void) => {
    for (const data of [game!.level.record, game!.record]) write(createRecord(data))
  }

  const controlOf = ({owner, control}: OrderTask) =>
    dealtIn(owner).panel.controls.find(({id}) => id === control)!
  const jobOf = ({seat, task}: Holding): Job<SeatId> => ({
    holder: seat, owner: task.owner, control: controlOf(task), allowed: task.allowed, elapsed: task.elapsed
  })

  const keyOf = (seat: SeatId) => dealtIn(seat).panel.controls.find(({kind}) => kind === 'key')!
  /** Whoever has the other dive key, if this one has one. */
  const partnerOf = (seat: SeatId) => {
    const players = game!.level.keys?.players
    return players?.includes(seat) ? players.find(other => other !== seat) : undefined
  }
  /** Whoever has the order for the dive keys, if they're wanted. */
  const keyHolder = () => holding().find(({task}) => controlOf(task).kind === 'key')

  /** Tells someone what they're to do, if anything. Also for when they may have missed it. */
  const tellTask = ({seat, task}: Dealt) => {
    if (task.t !== 'order') return
    const {kind, name} = controlOf(task)
    const text = CONTROLS[kind].order(kind === 'key' ? nameAt(task.owner) : name, task.value)
    tell(seat, {t: 'order', text, ms: msLeft(task)})
  }

  /** Ends a task: what that does for the crew, then a rest for those who had it. */
  const finish = (those: Dealt[], outcome: Outcome) => {
    const {level} = game!
    if (outcome === 'done') {
      level.progress++
      level.hull = Math.min(100, level.hull + TUNING.doneRepair)
    } else if (outcome === 'missed') {
      level.hull -= TUNING.missDamage(level.crew.length)
    }
    for (const dealt of those) {
      dealt.task = rest(outcome === 'done' ? TUNING.niceBreather : TUNING.breather)
      tell(dealt.seat, {t: 'result', outcome})
    }
  }

  /** Ends an order that was somebody's doing, and writes it down. The dive keys have a tally of their own. */
  const conclude = (holder: Holding, outcome: 'done' | 'missed') => {
    const {keys} = game!.level
    const job = jobOf(holder)
    const {owner, control, value, progress} = holder.task
    const isKey = controlOf(holder.task).kind === 'key'
    note(record => isKey ? record.keys(keys!.players, outcome) : record[outcome](job))
    for (const seat of isKey ? keys!.players : [owner]) {
      const dealt = dealtIn(seat)
      if (outcome === 'done') dealt.overdue = []
      else dealt.overdue.push({control: isKey ? keyOf(seat).id : control, value, progress: {...progress}})
    }
    finish([holder], outcome)
  }

  /** Whether doing this is some or all of an order that they were too late for. If it's the last of it, that's forgotten. */
  const catchUp = (dealt: Dealt, {id, kind}: Control, value: string) => {
    let isLate = false
    dealt.overdue = dealt.overdue.filter(order => {
      if (order.control !== id) return true
      const steps = stepsFor(CONTROLS[kind], order.value)
      order.progress = follow(steps, order.progress, value)
      if (!order.progress.slipped) isLate = true
      return order.progress.reached < steps.length
    })
    return isLate
  }

  /** Calls off a task without a word. */
  const drop = (dealt: Dealt) => (dealt.task = rest(TUNING.breather))

  /** Carries a level on from where it stood, now that there are two again. */
  const resume = (stayers: Set<PlayerId>) => {
    const {level} = game!
    for (const dealt of active()) {
      if (dealt.task.t === 'rest') dealt.task = rest(Math.max(dealt.task.wait, TUNING.breather))
    }
    // The introduction was on hold, but not on the screens of those who stayed.
    if (level.phase !== 'intro') return
    for (const {seat} of active()) {
      if (stayers.has(phoneAt(seat))) tell(seat, {t: 'dive', introMs: level.introLeft * 1000})
    }
  }

  /** Shows someone their part in the level, and what they have to do before it. */
  const tellLevel = ({seat, panel, lessons}: Dealt, report: Report | null, ready: boolean) => {
    const partner = partnerOf(seat)
    tell(seat, {
      t: 'level', level: game!.level.number, panel, partner: partner === undefined ? null : nameAt(partner),
      drills: ready ? [] : lessons, report, ready
    })
  }

  /** Deals a level, the next or the same again, and tells its crew. */
  const startLevel = (career: Career, number: number, veterans: Dealt[] = []) => {
    const level = dealLevel(career, present, number, random)
    game = {...career, level}
    abandonedFor = 0

    const lastReport = toReport(game.lastReport)
    for (const dealt of level.crew) {
      const report = veterans.some(({seat}) => seat === dealt.seat) ? lastReport : null
      // With nothing to learn, there's still the report to read.
      if (!dealt.lessons.length && !report) dealt.ready = true
      tellLevel(dealt, report, dealt.ready)
    }
  }

  const giveOrder = (holder: Dealt, owner: Dealt, control: Control) => {
    const {level} = game!
    const rules = CONTROLS[control.kind]
    const value = ask(rules, control, random)
    const allowed = secondsFor(rules, control.digits) * TUNING.pace(level.number, level.crew.length)
    holder.task = {
      t: 'order', owner: owner.seat, control: control.id, value, progress: {...unstarted}, nth: level.given++,
      ...countdown(allowed)
    }
    tellTask(holder)
  }

  /** Asks for the dive keys, if they're due and this is one of the two who have them. */
  const issueKeys = (holder: Dealt) => {
    const {keys} = game!.level
    const partner = partnerOf(holder.seat)
    if (!keys || keys.dueIn > 0 || partner === undefined || !isHere(partner)) return false
    keys.dueIn = TUNING.keysEvery
    giveOrder(holder, dealtIn(partner), keyOf(partner))
    return true
  }

  const issueOrder = (holder: Dealt) => {
    if (issueKeys(holder)) return
    const {level} = game!
    const orders = holding().map(({task}) => task)
    const busy = new Set(orders.map(({control}) => control))
    const everyone = active()
    const load = ({seat}: Dealt) => orders.filter(({owner}) => owner === seat).length

    const others = everyone.filter(dealt => dealt !== holder)
    const own = random() < TUNING.ownPanel
    // Whoever has least to do comes first, so nobody is swamped or bored.
    const owners = own
      ? [holder, ...others]
      : shuffle(others, random).sort((a, b) => load(a) - load(b)).concat(holder)

    for (const allowRecent of [false, true]) {
      for (const owner of owners) {
        const choices = owner.panel.controls.filter(({id, kind}) =>
          kind !== 'key' && !busy.has(id) && !level.recovering[id] && (allowRecent || !level.recent.includes(id)))
        if (!choices.length) continue

        const control = pick(choices, random)
        level.recent = [control.id, ...level.recent].slice(0, everyone.length)
        return giveOrder(holder, owner, control)
      }
    }
    holder.task = rest(0.5)
  }

  const moveGauges = (dt: number) => {
    const {level} = game!
    let total = 0
    for (const gauge of level.gauges) {
      // It's only fair while both halves of the partnership are here.
      if (!isHere(gauge.watcher) || !isHere(gauge.nudger)) continue
      const gaussian =
        Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(2 * Math.PI * random())
      gauge.speed += TUNING.gaugeWander(level.number) * Math.sqrt(dt) * gaussian - 0.6 * gauge.speed * dt
      gauge.value += gauge.speed * dt
      let [lowest, highest] = [0, 1]
      if (GAUGES[gauge.style].stays) {
        const {at} = dealtIn(gauge.nudger).panel.nudger!
        lowest = Math.max(0, at - TUNING.throttleSlip)
        highest = Math.min(1, at + TUNING.throttleSlip)
      }
      if (gauge.value < lowest || gauge.value > highest) {
        gauge.value = Math.min(highest, Math.max(lowest, gauge.value))
        gauge.speed = 0
      }

      const share = Math.max(TUNING.worstBoost, qualityOf(gauge, gauge.value))
      gauge.outFor = share < 0 ? gauge.outFor + dt : 0
      // For a moment, being outside does no good but no harm either.
      total += gauge.outFor > TUNING.gaugeGrace ? share : Math.max(0, share)
      note(record => record.gauge(gauge.style, gauge.watcher, gauge.nudger, share, dt))
    }
    level.boost = level.gauges.length ? total / level.gauges.length : 0
    level.progress = Math.max(0, level.progress + level.boost * TUNING.gaugeBoost(level.crew.length) * dt)
  }

  const desync = () => {
    const {phase, keys} = game!.level
    const {players} = keys!
    keys!.first = null
    // Drills are for getting it wrong in.
    if (phase === 'play') note(record => record.keys(players, 'failed'))
    players.forEach(seat => tell(seat, {t: 'desync'}))
  }

  /** Someone operated a control of theirs in a way that no order asked for. */
  const stray = (seat: SeatId, {id}: Control) => {
    note(record => record.stray(seat))
    tell(seat, {t: 'stray', control: id})
  }

  /** Someone turned their dive key, on their panel or in its drill. */
  const turnKey = (dealt: Dealt) => {
    const {seat, ready} = dealt
    const {phase, keys} = game!.level
    const partner = partnerOf(seat)
    if (stalled() || !keys || partner === undefined) return
    const drilling = phase === 'drill'
    if (drilling && ready) return
    const holder = keyHolder()
    if (!drilling && !holder) {
      const key = keyOf(seat)
      // The only thing that a key can be asked to do is what's just been done to it.
      if (!catchUp(dealt, key, key.options[0])) stray(seat, key)
      return
    }

    // Nobody should be stuck in a drill because the other has gone, or done it before a reload.
    const alone = drilling && (!isHere(partner) || dealtIn(partner).ready)
    if (!alone) {
      keys.first ??= {seat, ago: 0}
      if (keys.first.seat === seat) return
      // A late second turn can arrive just before the tick that would catch it.
      if (keys.first.ago > TUNING.keyWindow) return desync()
    }
    keys.first = null
    if (holder) conclude(holder, 'done')
    for (const player of alone ? [seat] : keys.players) tell(player, {t: 'nice', control: keyOf(player).id})
  }

  const runKeys = (dt: number) => {
    const {phase, keys} = game!.level
    if (!keys) return
    const wanted = phase === 'drill' || keyHolder()
    if (!wanted) keys.first = null
    if (keys.first) {
      keys.first.ago += dt
      if (keys.first.ago > TUNING.keyWindow) desync()
    }
    if (phase === 'play' && !wanted) keys.dueIn = Math.max(0, keys.dueIn - dt)
  }

  /** Brings someone up to date on the level, whatever they missed. Their task is another matter. */
  const resync = (player: PlayerId) => {
    const dealt = dealtTo(player)
    if (!dealt) return send(player, {t: 'busy'})
    const {level, lastReport} = game!
    const drilling = level.phase === 'drill'
    tellLevel(dealt, drilling ? toReport(lastReport) : null, !drilling || dealt.ready)
    if (!drilling) {
      send(player, {t: 'dive', introMs: level.phase === 'intro' ? Math.max(0, level.introLeft * 1000) : 0})
    }
  }

  /** A snapshot of everything another phone would need to carry on. Only once there's a game. */
  const save = () => structuredClone({...game!, present: [...present]})

  return {
    /** Starts a new game with whoever is present, skipping ahead if asked. */
    start(first = 1) {
      const career = newCareer()
      // Whoever skips levels is taken to have learnt what they might have on the way.
      for (let number = 1; number < first; number++) {
        for (const {seat, lessons, kinds} of plan(career, present, number, random).panels) {
          learn(seat, lessons, number)
          practise(seat, kinds)
        }
      }
      startLevel(career, first)
    },

    save,

    /** Carries on a game that another phone was running. */
    takeOver(saved: ReturnType<typeof save>, players: Iterable<PlayerId>) {
      // A copy, as this would otherwise share objects with whoever saved it.
      const {present: _, ...copy} = structuredClone(saved)
      game = copy
      present = new Set(players)
      const {level} = game
      // The copy may be a moment old, so call off anything in progress and send
      // everyone a fresh start on the same panels.
      level.crew.forEach((dealt, i) => (dealt.task = rest(1.5 + i * 0.7)))
      if (level.keys) level.keys = {...level.keys, first: null, dueIn: Math.max(level.keys.dueIn, TUNING.firstKeys)}
      for (const player of present) {
        resync(player)
        send(player, {t: 'host'})
      }
    },

    /** Sends someone everything again, as they may have missed some of it. */
    refresh(player: PlayerId) {
      if (!game || game.level.phase === 'over' || !present.has(player)) return
      resync(player)
      const dealt = dealtTo(player)
      if (dealt) tellTask(dealt)
    },

    /** Gives someone who reloaded the page their old seat back. */
    rejoin(before: PlayerId, now: PlayerId) {
      // Nobody can take the place of someone present, or have two in one level.
      if (!game || game.level.phase === 'over' || before === now || present.has(before) || dealtTo(now)) return
      const seat = seatOf(game, before)
      // Their part in the level may have been dealt away, but what they've learnt is still theirs.
      if (!seat || !(dealtTo(before) || Object.keys(seat.learnt).length)) return
      const other = seatOf(game, now)
      if (other) {
        other.spare = true
        // It was the same person in both, so they've done the lessons of each.
        seat.learnt = {...other.learnt, ...seat.learnt}
        for (const kind of KIND_LIST) {
          const levels = (seat.practice[kind] ?? 0) + (other.practice[kind] ?? 0)
          if (levels) seat.practice[kind] = levels
        }
        // Nor should they get the same award again.
        for (const past of game.citations) past.ids = past.ids.map(id => (id === other.id ? seat.id : id))
      }
      seat.occupant = now
      // The next setPresent() will see them as a new arrival, and bring them up to date.
      present.delete(now)
    },

    /** Changes when there's something it would be a pity to lose. */
    stage: () => (game ? `${game.level.number} ${game.level.phase}` : '0 over'),

    /** Says who is around. Anyone new joins in from the next level. */
    setPresent(players: Iterable<PlayerId>) {
      const before = present
      const wasStalled = game !== null && stalled()
      present = new Set(players)
      if (!game) return
      const {level} = game
      if (level.phase !== 'over') {
        for (const player of present) {
          if (!before.has(player)) resync(player)
        }
      }
      for (const holder of holding()) {
        // Nobody is told of an order dropped because they've gone.
        if (!isHere(holder.seat)) drop(holder)
        else if (!isHere(holder.task.owner)) finish([holder], 'void')
      }
      if (level.keys?.players.some(seat => !isHere(seat))) level.keys.first = null
      // Anything left is one person's own, and mustn't run down while they wait.
      if (stalled()) finish(holding(), 'void')
      else if (wasStalled) resume(before)
    },

    receive(player: PlayerId, message: Up) {
      const dealt = dealtTo(player)
      if (!game || !dealt) return
      const {level} = game
      const {seat, panel} = dealt
      if (message.t === 'drilled' && level.phase === 'drill' && message.level === level.number) {
        learn(game.seats[seat], dealt.lessons, level.number)
        dealt.ready = true
      } else if (message.t === 'nudge' && level.phase === 'play') {
        const gauge = level.gauges.find(({id}) => id === message.gauge)
        if (gauge?.nudger !== seat) return
        // A lever that stays put says where it is; anything else, how far it went.
        if (('to' in message) !== !!GAUGES[gauge.style].stays) return
        if (!Number.isFinite('to' in message ? message.to : message.by)) return
        let amount: number
        if ('to' in message) {
          // The gauge moves as far as the lever did.
          const lever = panel.nudger!
          const before = lever.at
          lever.at = clamp(message.to, 0, 1)
          amount = lever.at - before
        } else {
          amount = clamp(message.by, -TUNING.maxNudge, TUNING.maxNudge)
        }
        // A lever stays where it's put all the same, but nothing else moves.
        if (stalled()) return
        gauge.value = clamp(gauge.value + amount, 0, 1)
        // A firm push also takes the wind out of the drift, but no more than half of it.
        gauge.speed *= 1 - 0.5 * Math.min(1, Math.abs(amount / TUNING.maxNudge))
      } else if (message.t === 'act' && level.phase !== 'over') {
        const control = panel.controls.find(({id}) => id === message.control)
        if (!control) return
        if (control.kind === 'key') return turnKey(dealt)
        if (level.phase === 'drill') return
        const rules = CONTROLS[control.kind]
        const {stateful, change, recovery, gradual} = rules
        if (recovery) level.recovering[control.id] = recovery
        if (stateful || change) {
          if (!control.options.includes(message.value)) return
          const state = change ? change(control.state, message.value) : message.value
          if (state === null) return
          // Let go of where it was, it's done nothing.
          if (stateful && state === control.state) return
          control.state = state
        }
        const isLate = catchUp(dealt, control, message.value)
        const holder = holding().find(({task}) => task.control === control.id)
        if (holder) {
          const {task} = holder
          const steps = stepsFor(rules, task.value)
          task.progress = follow(steps, task.progress, message.value)
          if (task.progress.reached === steps.length) {
            conclude(holder, 'done')
            return send(player, {t: 'nice', control: control.id})
          }
          if (!task.progress.slipped) return
        }
        // Fiddling while waiting for the others is nobody's business.
        if (!gradual && !isLate && !stalled()) stray(seat, control)
      }
    },

    tick(dt: number) {
      if (!game || game.level.phase === 'over') return
      const {level} = game

      // While stalled, only the status goes out. If enough people are here all
      // the same, the level is dealt again to them, without the last level's
      // report, which wasn't theirs. Otherwise it waits for as long as it takes.
      const stopped = stalled()
      if (stopped) {
        abandonedFor = present.size > 1 ? abandonedFor + dt : 0
        if (abandonedFor >= TUNING.abandonedAfter) return startLevel({...game, lastReport: null}, level.number)
      } else {
        abandonedFor = 0
        for (const [id, left] of Object.entries(level.recovering)) {
          level.recovering[id] = Math.max(0, left - dt)
        }
        runKeys(dt)

        if (level.phase === 'drill') {
          if (!waitingFor().length) {
            level.phase = 'intro'
            level.introLeft = TUNING.introSeconds
            for (const {seat} of active()) tell(seat, {t: 'dive', introMs: level.introLeft * 1000})
          }
        } else if (level.phase === 'intro') {
          level.introLeft -= dt
          if (level.introLeft <= 0) level.phase = 'play'
        } else if (level.phase === 'play') {
          for (const holder of holding()) {
            holder.task.elapsed += dt
            if (expired(holder.task)) conclude(holder, 'missed')
          }
          for (const dealt of active()) {
            if (dealt.task.t !== 'rest') continue
            dealt.task.wait -= dt
            if (dealt.task.wait <= 0) issueOrder(dealt)
          }
          moveGauges(dt)
        }
      }

      statusIn -= dt
      if (statusIn <= 0) {
        statusIn = STATUS_INTERVAL
        const waiting = level.phase === 'drill' ? waitingFor().length : 0
        // Anyone else who's here will be dealt in shortly, so there's nobody to wait for.
        const away = stopped && present.size < 2
          ? level.crew.filter(({seat}) => !isHere(seat)).map(({seat}) => nameAt(seat))
          : []
        for (const {seat} of active()) {
          tell(seat, {
            t: 'status',
            hull: Math.max(0, level.hull),
            progress: level.progress,
            goal: level.goal,
            gauge: level.gauges.find(({watcher}) => watcher === seat)?.value ?? null,
            boost: level.boost,
            waiting,
            away
          })
        }
      }

      // Nor does it end meanwhile, or the next might be dealt to one person.
      if (!stopped && level.phase === 'play') {
        if (level.hull <= 0) {
          level.phase = 'over'
          const record = createRecord(game.record)
          const awards = giveHonours(record, nameAt, random)
          const report = toReport({level: level.number, awards})!
          for (const player of present) {
            const seat = seatOf(game, player)?.id
            const award = awards.find(({ids}) => seat !== undefined && ids.includes(seat))
            send(player, {
              t: 'over',
              report,
              voyage: {
                crew: level.crew.length, level: level.number, hulls: game.hulls,
                ...(seat === undefined ? {shouted: 0, handled: 0} : record.totals(seat)),
                award: award ? {title: award.title, why: award.why} : null
              }
            })
          }
        } else if (level.progress >= level.goal) {
          for (const {seat, panel} of active()) practise(game.seats[seat], panel.controls.map(({kind}) => kind))
          game.hulls.push(Math.round(level.hull))
          game.lastReport = {level: level.number, awards: giveAwards(createRecord(level.record), nameAt, random, game.citations)}
          startLevel(game, level.number + 1, level.crew)
        }
      }
    },

    isOver: () => !game || game.level.phase === 'over'
  }
}

export type Host = ReturnType<typeof createHost>
export type SavedGame = ReturnType<Host['save']>
