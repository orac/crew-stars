// How water moves about in a phone, without drawing any. The slowest way that water rocks in a tank is just as a pendulum would swing, so its surface is square to one, hanging from the phone. The smaller waves are only a matter of how choppy it is, and the shader makes them up. Nothing here touches the DOM.

type Pull = {x: number; y: number}

/** Swings a second in one g, if nothing slowed it, and how much something does (1 would stop it swinging at all). */
const [SWINGS, DAMPING] = [1.15, 0.13]
const STIFFNESS = (2 * Math.PI * SWINGS) ** 2
/** Lying flat, a phone has no down, so water would go anywhere. This much of a g always pulls it to the bottom of the screen, which hardly shows otherwise. */
const HOMING = 0.2
/** The longest step that's still accurate, in seconds. */
const STEP = 1 / 120
/** How much chop a change of pull makes, for each g, and how fast it dies away. */
const [STIR, CALMING] = [0.35, 1.3]
const CHOPPIEST = 1.4

/** `angle` is how far round from the bottom of the screen the water hangs, anticlockwise, in radians. */
export const createSlosh = (calm = false) => {
  let angle = 0
  let spin = 0
  let chop = 0
  let last: Pull | null = null
  const damping = 2 * Math.sqrt(STIFFNESS) * (calm ? 1 : DAMPING)

  const stir = (amount: number) => {
    if (!calm) chop = Math.min(CHOPPIEST, chop + amount)
  }
  return {
    angle: () => angle,
    /** From 0, like glass, to rather more than 1. */
    chop: () => chop,
    stir,
    /** Sets it swinging. */
    shove(speed: number) {
      if (!calm) spin += speed
    },
    /** Has it be where it would end up, at once. */
    settle(pull: Pull) {
      angle = Math.atan2(pull.x, HOMING - pull.y)
      spin = chop = 0
      last = null
    },
    advance(seconds: number, pull: Pull) {
      if (last) stir(STIR * Math.hypot(pull.x - last.x, pull.y - last.y))
      last = {x: pull.x, y: pull.y}
      chop *= Math.exp(-CALMING * seconds)
      const steps = Math.ceil(seconds / STEP)
      const dt = seconds / steps
      for (let i = 0; i < steps; i++) {
        const torque = pull.x * Math.cos(angle) + (pull.y - HOMING) * Math.sin(angle)
        spin += (STIFFNESS * torque - damping * spin) * dt
        angle += spin * dt
      }
    }
  }
}

/** How far above the middle of a screen the surface is, measured square to it, when water covers `share` of the screen and hangs at `angle`. That's the same amount of water however it's turned. */
export const surfaceAt = (share: number, angle: number, width: number, height: number) => {
  // How far the screen's sides reach along the way up. The width of the screen at each height is a trapezium, so there's a corner, a stretch, and a corner.
  const sides = [Math.abs(width * Math.sin(angle)), Math.abs(height * Math.cos(angle))]
  const [short, long] = [Math.min(...sides), Math.max(...sides)]
  const reach = short + long
  const corner = short / (2 * long)
  const depth =
    share < corner ? Math.sqrt(2 * short * long * share)
    : share <= 1 - corner ? share * long + short / 2
    : reach - Math.sqrt(2 * short * long * (1 - share))
  return depth - reach / 2
}
