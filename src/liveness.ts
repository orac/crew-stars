// Who has been heard from lately, allowing for this phone having been asleep,
// when it's no wonder that it has heard nothing. The clock is handed in.

export const createHeard = <Who>(now: () => number) => {
  const times = new Map<Who, number>()
  const when = (who: Who) => times.get(who) ?? -Infinity
  const quietFor = (who: Who) => now() - when(who)
  return {
    /** `ago` backdates it, to say they've already been quiet that long. */
    hear: (who: Who, ago = 0) => void times.set(who, now() - ago),
    forget: (who: Who) => void times.delete(who),
    /** When they were last heard: -Infinity if never. */
    when,
    quietFor,
    lately: (who: Who, within: number) => quietFor(who) < within
  }
}

/**
 * Timers stall while a phone sleeps, so a long gap between calls to `stir`
 * means we have. `slept` says so once.
 */
export const createNapCheck = (now: () => number, longest: number) => {
  let stirred = now()
  return {
    stir: () => void (stirred = now()),
    slept() {
      if (now() - stirred <= longest) return false
      stirred = now()
      return true
    }
  }
}
