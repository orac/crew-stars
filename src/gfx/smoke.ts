// A puff of smoke, out of whatever's just gone wrong. It's a dozen soft balls that swell and thin as they go, with noise eating into their edges.
import {Vector2} from 'three'
import {gravity} from '../motion.ts'
import {createSurface} from './surface.ts'

/** It's gone by the time there's another order to read, or very nearly. */
const SECONDS = 1.6
/** How far past the edges of a thing its smoke can get, in pixels. */
const MARGIN = 110
/** A big panel smokes from the middle, as it would be thin stuff spread over all of it. */
const WIDEST = 110

// Lengths are in CSS pixels, from the middle of whatever's smoking, with y up.
const FRAGMENT = `
uniform vec2 uSize;
uniform vec2 uAt;
uniform vec2 uSpread;
uniform vec2 uRise;
uniform float uStart;
uniform float uSeed;
uniform float uCalm;

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y);
}

float fbm(vec2 p) {
  return 0.5 * noise(p) + 0.3 * noise(p * 2.2 + 7.3) + 0.2 * noise(p * 4.7 + 3.1);
}

float thickness(vec2 p, float since) {
  float total = 0.0;
  for (int i = 0; i < 12; i++) {
    float n = float(i) + uSeed;
    float chance = hash(vec2(n, 1.7));
    // They come out one after another, but all in a rush.
    float age = (since - 0.22 * chance) / (0.85 + 0.45 * hash(vec2(n, 5.1)));
    if (age <= 0.0 || age >= 1.0) continue;
    vec2 from = vec2(hash(vec2(n, 9.2)), hash(vec2(n, 3.4))) * 2.0 - 1.0;
    // Shot out fast, then only drifting.
    float gone = (1.0 - exp(-4.0 * age)) * (1.0 - uCalm);
    vec2 at = from * uSpread * 0.55 + (from * 40.0 + uRise * (35.0 + 60.0 * chance)) * gone;
    float radius = mix(16.0, 46.0 + 24.0 * chance, sqrt(age));
    // Round, rather than a smudge that's only thick in the middle.
    float ball = sqrt(max(0.0, 1.0 - dot(p - at, p - at) / (radius * radius)));
    total += ball * pow(1.0 - age, 1.4);
  }
  return total;
}

void main() {
  float since = uTime - uStart;
  vec2 p = vUv * uSize - uAt;
  // It curls as it goes.
  float churn = since * (1.0 - uCalm);
  vec2 curl = p / 24.0 - uRise * churn * 0.9 + uSeed;
  p += (vec2(fbm(curl), fbm(curl + 31.4)) - 0.5) * 30.0;

  float body = thickness(p, since);
  if (body <= 0.003) { gl_FragColor = vec4(0.0); return; }
  float wisps = fbm(p / 17.0 - uRise * churn * 1.6 + uSeed);
  // Noise eats at the thin parts, and leaves the thick alone.
  float alpha = 1.0 - exp(-3.2 * max(0.0, body - 0.55 * (1.0 - wisps) * smoothstep(1.6, 0.0, body)));

  // Lit from above, so where there's less of it on that side is brighter.
  float lit = clamp(0.4 + 0.5 * (body - thickness(p + vec2(-7.0, 15.0), since)) + 0.7 * (wisps - 0.5), 0.0, 1.0);
  vec3 colour = mix(vec3(0.1, 0.095, 0.09), vec3(0.8, 0.78, 0.74), lit);
  // Whatever set it off is still glowing through it to begin with.
  colour += vec3(1.0, 0.36, 0.06) * exp(-7.0 * since) * smoothstep(0.3, 1.6, body);

  // Not cut off square where the canvas ends.
  vec2 edge = min(vUv, 1.0 - vUv) * uSize;
  alpha *= smoothstep(0.0, 24.0, min(edge.x, edge.y)) * 0.96;
  gl_FragColor = vec4(colour * alpha, alpha);
}`

/** Has smoke come out of `source`, which is somewhere in `root`. */
export const puff = (root: HTMLElement, source: HTMLElement) => {
  const [frame, box] = [root.getBoundingClientRect(), source.getBoundingClientRect()]
  // Clear of the sides of the screen, or there'd be something there to scroll to.
  const left = Math.max(0, box.left - frame.left - MARGIN)
  const right = Math.min(frame.width, box.right - frame.left + MARGIN)
  const top = Math.max(0, box.top - frame.top - MARGIN)
  const bottom = Math.min(frame.height, box.bottom - frame.top + MARGIN)
  const middle = {x: box.left - frame.left + box.width / 2, y: box.top - frame.top + box.height / 2}

  const canvas = document.createElement('canvas')
  canvas.className = 'smoke'
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, {
    left: `${left}px`, top: `${top}px`, width: `${right - left}px`, height: `${bottom - top}px`
  })
  // Hot smoke goes up, whichever way that is.
  const rise = new Vector2(-gravity.x, 0.3 - gravity.y)
  if (rise.length() > 1) rise.normalize()
  createSurface(canvas, {
    fragment: FRAGMENT,
    uniforms: {
      uSize: {value: new Vector2(right - left, bottom - top)},
      uAt: {value: new Vector2(middle.x - left, bottom - middle.y)},
      uSpread: {value: new Vector2(Math.min(WIDEST, box.width / 2), Math.min(WIDEST, box.height / 2))},
      uRise: {value: rise},
      uStart: {value: performance.now() / 1000},
      uSeed: {value: Math.floor(Math.random() * 500)},
      uCalm: {value: matchMedia('(prefers-reduced-motion: reduce)').matches ? 1 : 0}
    },
    animate: true,
    // Smoke has no edges to be sharp.
    sharpness: 0.6
  })
  root.append(canvas)
  setTimeout(() => canvas.remove(), SECONDS * 1000)
}
