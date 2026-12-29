// The red warning light for a gauge out of its safe zone, and for a hull breach:
// a glow round the edges with a beacon sweeping round it, the middle left clear.
//
// It mustn't flash three times a second or more (for photosensitive players).
// - The sweep is two beams, opposite each other, turning SLOWEST to FASTEST times
//   a second, so any point is lit at most 2 × FASTEST = 2.4 times a second. A
//   point only gets brighter as a beam nears it, and nothing else pulses.
// - The turn is added up frame by frame, so a change of urgency changes its
//   speed without ever making it jump.
// - A needle jittering at the edge of the zone can't blink it: it stays lit for
//   HOLD seconds after the last danger, and fades rather than switching.
// - The haze only drifts slowly, and is too faint to count.
// With reduced motion, there's no sweep or drift: just a glow that fades.
import {createSurface} from './surface.ts'

/** Turns of the beacon a second, at no urgency and at the most. */
const [SLOWEST, FASTEST] = [0.6, 1.2]
/** Seconds to stay lit once all's well, to fade in, and to fade out. */
const [HOLD, IN, OUT] = [0.6, 0.45, 0.9]
/** A glow is soft, so half a pixel to each CSS one is plenty. */
const SHARPNESS = 0.5

const fragment = `
uniform float uStrength;
uniform float uUrgency;
uniform float uTurn;
uniform float uDrift;
uniform float uSweep;
uniform float uUnit;

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}

void main() {
  // In CSS pixels.
  vec2 size = uResolution * uUnit;
  vec2 at = vUv * size;
  vec2 p = vUv * 2.0 - 1.0;

  // Two beams, going round clockwise.
  float beam = pow(0.5 + 0.5 * cos(2.0 * (atan(p.y, p.x) + 6.28318 * uTurn)), 3.0);
  beam = mix(0.35, beam, uSweep);

  // How far in it reaches, which is further where a beam is.
  float reach = mix(36.0, 58.0, uUrgency) * (0.8 + 0.55 * beam);

  // Distance from the edge, round the corners.
  vec2 edge = min(at, size - at);
  float d = max(0.0, reach - length(max(reach - edge, 0.0)));

  // Heat haze: slowly rising ripples that make the inner side waver.
  float haze = noise(at / vec2(24.0, 44.0) - vec2(0.0, uDrift * 0.9)) * 0.7
    + noise(at / vec2(11.0, 18.0) - vec2(uDrift * 0.3, uDrift * 1.7)) * 0.3;
  d = max(0.0, d + (haze - 0.5) * 20.0 * smoothstep(0.0, 26.0, d));

  float glow = pow(1.0 - smoothstep(0.0, reach, d), 2.0);
  float rim = 1.0 - smoothstep(1.0, 9.0, min(edge.x, edge.y));

  float alpha = glow * mix(0.58, 0.76, uUrgency) * (0.6 + 0.55 * beam) + rim * (0.3 + 0.6 * beam);
  alpha = clamp(alpha, 0.0, 0.94) * uStrength;
  // Deep red, hotter where the light falls on the edge itself.
  vec3 colour = mix(vec3(0.82, 0.02, 0.01), vec3(1.0, 0.17, 0.05), beam * glow);
  colour = mix(colour, vec3(1.0, 0.55, 0.3), rim * beam * mix(0.5, 1.0, uUrgency));
  // A little grain, or so soft a slope shows bands.
  alpha = max(0.0, alpha + (hash(gl_FragCoord.xy) - 0.5) / 100.0 * step(0.01, alpha));
  gl_FragColor = vec4(colour * alpha, alpha);
}`

export const createBeacon = () => {
  const element = document.createElement('canvas')
  element.className = 'beacon'
  element.setAttribute('aria-hidden', 'true')
  element.hidden = true
  const surface = createSurface(element, {
    fragment,
    sharpness: SHARPNESS,
    uniforms: {
      uStrength: {value: 0},
      uUrgency: {value: 0},
      uTurn: {value: 0},
      uDrift: {value: 0},
      uSweep: {value: 1},
      uUnit: {value: 1 / SHARPNESS}
    }
  })
  const {uStrength, uUrgency, uTurn, uDrift, uSweep, uUnit} = surface.uniforms
  const stillness = matchMedia('(prefers-reduced-motion: reduce)')

  let danger = false
  let urgency = 0
  /** Seconds of HOLD left. */
  let held = 0
  /** How far faded in, from 0 to 1. */
  let lit = 0
  let last = 0
  let frame = 0

  const tick = (time: number) => {
    // A long gap is a page that was in the background.
    const dt = Math.min(0.05, Math.max(0, time - last) / 1000)
    last = time
    held = danger ? HOLD : held - dt
    lit = held > 0 ? Math.min(1, lit + dt / IN) : Math.max(0, lit - dt / OUT)
    const calm = stillness.matches
    const before = `${uStrength.value} ${uUrgency.value}`
    uStrength.value = lit * lit * (3 - 2 * lit)
    uUrgency.value += (urgency - uUrgency.value) * Math.min(1, dt * 4)
    uSweep.value = calm ? 0 : 1
    uUnit.value = 1 / Math.min(SHARPNESS, devicePixelRatio)
    if (!calm) {
      uTurn.value = (uTurn.value + dt * (SLOWEST + (FASTEST - SLOWEST) * uUrgency.value)) % 1
      uDrift.value += dt
    }
    surface.animate(!calm)
    // Holding still, it only needs painting when it's fading or growing.
    if (calm && before !== `${uStrength.value} ${uUrgency.value}`) surface.changed()
    // Faded right out, or taken off the page: stop, until it's wanted again.
    const done = (!lit && held <= 0) || !element.isConnected
    if (done) {
      element.hidden = true
      surface.animate(false)
    }
    frame = done ? 0 : requestAnimationFrame(tick)
  }

  return {
    element,
    /** Lights it, the more urgently the nearer to 1. `null` lets it die away. */
    show(next: number | null) {
      danger = next !== null
      if (next === null) return
      urgency = next
      if (frame) return
      uUrgency.value = next
      element.hidden = false
      surface.changed()
      last = performance.now()
      frame = requestAnimationFrame(tick)
    }
  }
}
