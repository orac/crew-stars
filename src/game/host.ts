import {clamp} from './geometry.ts'
import {pick, shuffle, type Random} from './random.ts'
import type {Down, Report, Up} from './protocol.ts'
import {createRecord, emptyRecord, giveAwards, giveHonours, type CrewRecord, type Job} from './awards.ts'
import {dealLevel, plan} from './deal.ts'
import {
  countdown, expired, has, isHolding, learn, msLeft, rest, seatOf,
  type Career, type Dealt, type Game, type Holding, type OrderTask, type PlayerId, type SeatId
} from './state.ts'
import {TUNING} from './tuning.ts'
import {CONTROLS, GAUGES} from './widgets/index.ts'
import {ask, secondsFor} from './widgets/widget.ts'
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

  /** Tells someone what they're to do, if anything. Also for when they may have missed it. */
  const tellTask = ({seat, task}: Dealt) => {
    if (task.t === 'order') {
      const control = controlOf(task)
      tell(seat, {t: 'order', text: CONTROLS[control.kind].order(control.name, task.value), ms: msLeft(task)})
    } else if (task.t === 'key') {
      const {players, turning} = game!.level.keys!
      const partner = players.find(other => other !== seat)!
      tell(seat, {t: 'key', partner: nameAt(partner), ms: msLeft(turning!)})
    }
  }

  /** Ends a task: what that does for the crew, then a rest for those who had it. */
  const finish = (those: Dealt[], outcome: Outcome, worth = 1) => {
    const {level} = game!
    if (outcome === 'done') {
      level.progress += worth
      level.hull = Math.min(100, level.hull + TUNING.doneRepair)
    } else if (outcome === 'missed') {
      level.hull -= TUNING.missDamage(level.crew.length)
    }
    for (const dealt of those) {
      dealt.task = rest(outcome === 'done' ? TUNING.niceBreather : TUNING.breather)
      tell(dealt.seat, {t: 'result', outcome})
    }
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
      tell(dealt.seat, {t: 'level', level: number, panel: dealt.panel, drills: dealt.lessons, report, ready: dealt.ready})
    }
  }

  const issueOrder = (holder: Dealt) => {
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
        const choices = owner.panel.controls
          .filter(({id}) => !busy.has(id) && !level.recovering[id] && (allowRecent || !level.recent.includes(id)))
        if (!choices.length) continue

        const control = pick(choices, random)
        const value = ask(CONTROLS[control.kind], control, random)
        const allowed = secondsFor(CONTROLS[control.kind], control.digits) * TUNING.pace(level.number)

        level.recent = [control.id, ...level.recent].slice(0, everyone.length)
        holder.task = {
          t: 'order', owner: owner.seat, control: control.id, value, nth: level.given++, ...countdown(allowed)
        }
        tellTask(holder)
        return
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

  const endKeys = (outcome: Outcome) => {
    const {level} = game!
    finish(level.keys!.players.map(dealtIn), outcome, TUNING.keyProgress)
    level.keys = null
    level.keysIn = TUNING.keysEvery
  }

  const desync = () => {
    const {players, turning} = game!.level.keys!
    turning!.first = null
    note(record => record.keys(players, 'failed'))
    players.forEach(seat => tell(seat, {t: 'desync'}))
  }

  const runKeys = (dt: number) => {
    const {level} = game!
    const {keys} = level
    if (!keys) {
      const holders = active().filter(({seat}) => has(game!.seats[seat], 'keys')).map(({seat}) => seat)
      if (holders.length < 2) return
      level.keysIn -= dt
      if (level.keysIn > 0) return
      level.keys = {players: shuffle(holders, random).slice(0, 2) as [SeatId, SeatId], turning: null}
    } else if (!keys.turning) {
      const pair = keys.players.map(dealtIn)
      // Let both finish their current orders first.
      if (pair.some(isHolding)) return
      keys.turning = {...countdown(TUNING.keySeconds * TUNING.pace(level.number)), first: null}
      for (const dealt of pair) {
        dealt.task = {t: 'key'}
        tellTask(dealt)
      }
    } else {
      const {turning} = keys
      turning.elapsed += dt
      if (turning.first && turning.elapsed - turning.first.at > TUNING.keyWindow) desync()
      if (expired(turning)) {
        note(record => record.keys(keys.players, 'missed'))
        endKeys('missed')
      }
    }
  }

  /** Brings someone up to date on the level, whatever they missed. Their task is another matter. */
  const resync = (player: PlayerId) => {
    const dealt = dealtTo(player)
    if (!dealt) return send(player, {t: 'busy'})
    const {level, lastReport} = game!
    const drilling = level.phase === 'drill'
    const learning = drilling && !dealt.ready
    send(player, {
      t: 'level', level: level.number, panel: dealt.panel,
      drills: learning ? dealt.lessons : [],
      report: drilling ? toReport(lastReport) : null,
      ready: !learning
    })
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
        for (const {seat, lessons} of plan(career, present, number, random).panels) learn(seat, lessons, number)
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
      level.keys = null
      level.keysIn = Math.max(level.keysIn, 6)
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
      if (level.keys?.players.some(seat => !isHere(seat))) {
        if (level.keys.turning) endKeys('void')
        else level.keys = null
      }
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
      } else if (message.t === 'key' && dealt.task.t === 'key' && level.phase === 'play') {
        const keys = level.keys!
        const turning = keys.turning!
        if (!turning.first) {
          turning.first = {seat, at: turning.elapsed}
        } else if (turning.first.seat !== seat) {
          // A late second turn can arrive just before the tick that would catch it.
          if (turning.elapsed - turning.first.at > TUNING.keyWindow) return desync()
          note(record => record.keys(keys.players, 'done'))
          endKeys('done')
        }
      } else if (message.t === 'act' && (level.phase === 'play' || level.phase === 'intro')) {
        const control = panel.controls.find(({id}) => id === message.control)
        if (!control) return
        const {stateful, change, recovery} = CONTROLS[control.kind]
        if (recovery) level.recovering[control.id] = recovery
        if (stateful || change) {
          if (!control.options.includes(message.value)) return
          const state = change ? change(control.state, message.value) : message.value
          if (state === null) return
          control.state = state
        }
        const holder = holding().find(({task}) => task.control === control.id && task.value === message.value)
        if (!holder) {
          // Fiddling while waiting for the others is nobody's business.
          if (!CONTROLS[control.kind].gradual && !stalled()) note(record => record.stray(seat))
          return
        }
        const job = jobOf(holder)
        note(record => record.done(job))
        finish([holder], 'done')
        send(player, {t: 'nice', control: control.id})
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
            if (!expired(holder.task)) continue
            const job = jobOf(holder)
            note(record => record.missed(job))
            finish([holder], 'missed')
          }
          for (const dealt of active()) {
            // Those picked for the keys get nothing new.
            if (dealt.task.t !== 'rest' || level.keys?.players.includes(dealt.seat)) continue
            dealt.task.wait -= dt
            if (dealt.task.wait <= 0) issueOrder(dealt)
          }
          runKeys(dt)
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
