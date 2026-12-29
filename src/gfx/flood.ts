// The sea getting in: a splash at a time when somebody's made a mistake, and all of it when the submarine is lost. It's one shader, painted with fewer pixels than the screen has, as water is soft-edged anyway and phones have a lot of pixels. What moves it about is in slosh.ts.
import {Vector4} from 'three'
import {gravity} from '../motion.ts'
import {createSlosh, surfaceAt} from './slosh.ts'
import {createSurface} from './surface.ts'

/** Seconds for a splash to fall the height of the screen, and for all of it to do so. */
const [FALL, POUR] = [0.5, 0.45]
/** How many splashes can be seen falling at once. */
const FALLING = 3
/** Mistakes only ever get it this far up the screen, however many there are. Each splash is this share of what's left to go, so the first ones matter most. */
const [FULLEST, SPLASH] = [0.55, 0.22]
/** How much of the screen drains away in a second: usually, and between levels. */
const [SEEP, EMPTY] = [0.006, 0.4]

// Lengths are in screen widths (or heights, on its side), from the middle.
const FRAGMENT = `
#define FALL ${FALL.toFixed(3)}
#define POUR ${POUR.toFixed(3)}

/** Seconds that it's been moving. It stands still for those who'd rather it did. */
uniform float uClock;
/** How far round it hangs, and how far up from the middle its surface is. */
uniform float uAngle;
uniform float uSurface;
/** Which way round splashes fall, and how far up the highest corner of the screen is, seen that way. */
uniform float uPlumb;
uniform float uTop;
uniform float uChop;
/** How hard it is to see through: 0 when there's a panel under it to be used, or 1. */
uniform float uGloom;
/** For each splash: how far along it falls, how long ago it began (or less than 0), a seed, and how far up it falls from. */
uniform vec4 uSplashes[${FALLING}];
/** What each comes out from behind: its middle, then half its size, which is nothing for one from the top of the screen. */
uniform vec4 uSources[${FALLING}];

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y);
}

float fbm(vec2 p) {
  return 0.55 * noise(p) + 0.3 * noise(p * 2.1 + 7.3) + 0.15 * noise(p * 4.3 + 3.1);
}

/** Where \`p\` is to something at this angle. */
vec2 turned(vec2 p, float angle) {
  vec2 along = vec2(cos(angle), sin(angle));
  return vec2(dot(p, along), dot(p, vec2(-along.y, along.x)));
}

// The bright net that waves throw: the creases where two drifting noises agree.
float caustics(vec2 p, float t) {
  float a = noise(p + vec2(t * 0.6, t * 0.35));
  float b = noise(p * 1.3 + vec2(5.2 - t * 0.5, t * 0.45));
  return pow(1.0 - abs(a - b), 9.0);
}

// One bubble at most to a cell, in columns that each rise at their own speed.
float bubbles(vec2 p, float t, float size, float speed, float seed) {
  float column = floor(p.x / size);
  p.y -= t * speed * (0.7 + 0.6 * hash(vec2(column, seed)));
  vec2 cell = vec2(column, floor(p.y / size));
  float chance = hash(cell + seed);
  if (chance < 0.72) return 0.0;
  float radius = 0.08 + 0.22 * hash(cell + seed + 17.0);
  vec2 q = vec2(fract(p.x / size), fract(p.y / size)) - 0.5;
  q.x += (0.5 - radius) * 0.7 * sin(t * (2.0 + 3.0 * chance) + chance * 40.0);
  float from = length(q) / radius;
  float rim = smoothstep(0.55, 0.92, from) * (1.0 - smoothstep(0.92, 1.12, from));
  float glint = 1.0 - smoothstep(0.1, 0.38, length(q / radius - vec2(-0.35, 0.38)));
  return rim * 0.8 + glint;
}

float timeToFall(float height) {
  return FALL * sqrt(height / (2.0 * uTop));
}

// Water on its way down. Every part of it falls alike, so whatever has got this far set off at a time that can be worked out, and its pattern goes by that: it stretches as it speeds up, as real water does.
vec4 falling(vec2 q, vec4 splash) {
  float since = splash.y;
  if (since < 0.0 || since > FALL + POUR * 2.0 || q.y > splash.w) return vec4(0.0);
  float x = q.x - splash.x;
  float released = since - timeToFall(splash.w - q.y);
  // The middle of it leads, and it's ragged.
  float ragged = fbm(vec2(x * 9.0 + splash.z, released * 5.0));
  float late = 0.5 * x * x + 0.16 * ragged;
  float part = (released - late) / POUR;
  if (part <= 0.0 || part >= 1.3) return vec4(0.0);
  // It breaks into strands, then drops, as it runs out.
  float strands = fbm(vec2(x * 17.0 + splash.z, released * 13.0));
  float drops = noise(vec2(x * 42.0 + splash.z, released * 60.0));
  float thick = 1.05 - abs(x) / 0.42 - 0.75 * part * part + (strands - 0.5) * 1.5 + (drops - 0.5) * 0.5 * part;
  float body = smoothstep(0.18, 0.4, thick) * smoothstep(0.0, 0.1, part);
  // Bright where it's folded over, and at its edges.
  float folds = smoothstep(0.5, 0.75, noise(vec2(x * 30.0 - splash.z, released * 9.0)));
  float rim = 1.0 - smoothstep(0.3, 0.75, thick);
  float light = clamp(0.75 * folds + 0.6 * rim + 0.5 * (1.0 - smoothstep(0.0, 0.25, part)), 0.0, 1.0);
  float alpha = body * mix(0.6, 0.95, light);
  return vec4(mix(vec3(0.1, 0.47, 0.54), vec3(0.88, 0.99, 1.0), light) * alpha, alpha);
}

void main() {
  float unit = min(uResolution.x, uResolution.y);
  vec2 screen = uResolution / unit;
  vec2 p = (vUv - 0.5) * screen;
  float px = 1.0 / unit;
  float t = uClock;

  // Turned to be level with the water: x along its surface, and y up from it.
  vec2 q = turned(p, uAngle);
  float x = q.x;
  // What's falling doesn't swing about with it.
  vec2 upright = turned(p, uPlumb);

  vec4 colour = vec4(0.0);
  float rough = uChop;
  float wave =
    0.03 * rough * sin(x * 6.0 - t * 4.1) +
    (0.004 + 0.012 * rough) * sin(x * 13.0 + t * 5.3) +
    (0.002 + 0.007 * rough) * sin(x * 29.0 - t * 7.0) +
    (0.012 + 0.03 * rough) * (noise(vec2(x * 7.0, t * 1.8)) - 0.5);
  for (int i = 0; i < ${FALLING}; i++) {
    vec4 fall = falling(upright, uSplashes[i]);
    vec2 clear = abs(p - uSources[i].xy) - uSources[i].zw;
    if (max(clear.x, clear.y) < 0.0) fall = vec4(0.0);
    colour = colour * (1.0 - fall.a) + fall;
    // Where it lands it makes a hole, which throws up a hump, and rings that spread.
    float landed = uSplashes[i].y - timeToFall(uSplashes[i].w + uTop);
    if (landed < 0.0) continue;
    float off = abs(x - uSplashes[i].x);
    float hit = smoothstep(0.0, 0.12, landed) * exp(-2.6 * landed);
    wave += hit * (0.09 * exp(-off * off * 28.0) * -cos(landed * 11.0) + 0.028 * exp(-off * 1.5) * sin(off * 24.0 - landed * 17.0));
    rough += 1.6 * hit * exp(-off * off * 14.0);
  }
  float depth = uSurface + wave - q.y;
  // Most of the screen is dry, most of the time.
  if (depth < -0.25) { gl_FragColor = colour; return; }
  float wet = smoothstep(-px, px, depth);
  float down = max(depth, 0.0);

  // The body of it: clear and green near the top, murk further down.
  float murk = smoothstep(0.0, 1.25, down);
  float silt = fbm(q * vec2(2.2, 3.0) + vec2(t * 0.12, -t * 0.2));
  vec3 water = mix(vec3(0.09, 0.56, 0.6), vec3(0.015, 0.2, 0.3), smoothstep(0.0, 0.55, down));
  water = mix(water, vec3(0.004, 0.045, 0.075), smoothstep(0.3, 1.5, down));
  water *= 0.75 + 0.5 * silt;
  float alpha = mix(0.4, mix(0.46, 0.88, uGloom), murk) + (silt - 0.5) * 0.18 * murk;
  alpha = clamp(alpha, 0.0, 0.9) * wet;
  colour = colour * (1.0 - alpha) + vec4(water * alpha, alpha);

  // Shafts of light, fanning out from somewhere above.
  float fan = (x - 0.2) / (down + screen.y * 0.45);
  float rays = smoothstep(0.42, 0.85, noise(vec2(fan * 11.0 + t * 0.35, 1.5))) *
    (0.4 + 0.6 * noise(vec2(fan * 29.0 - t * 0.6, 8.5)));
  float shine = rays * exp(-down * 1.5) * smoothstep(0.0, 0.12, down) * 0.42;
  // Rippled more than it's stretched, so the net doesn't look like a grid.
  vec2 r = q + 0.06 * vec2(noise(q * 5.0 + t * 0.5), noise(q * 5.0 - t * 0.5));
  shine += caustics(r * vec2(7.0, 11.0), t) * exp(-down * 3.2) * 0.45;
  // Pretty, but there may be labels to read under there.
  shine *= mix(0.55, 1.0, uGloom);
  colour.rgb += vec3(0.5, 0.95, 0.85) * shine * wet;

  // Bubbles, thickest just under the surface.
  float fizz =
    bubbles(q, t, 0.19, 0.3, 1.0) * 0.8 +
    bubbles(q + 0.37, t, 0.095, 0.2, 31.0) * 0.6 +
    bubbles(q + 0.11, t, 0.05, 0.13, 67.0) * 0.45 * exp(-down * 2.5);
  fizz = clamp(fizz, 0.0, 1.0) * smoothstep(0.015, 0.09, depth);
  colour = colour * (1.0 - fizz * 0.75) + vec4(vec3(0.72, 0.95, 0.96), 1.0) * fizz * 0.75;

  // Froth along the surface, ragged underneath, with a bright lip.
  float churn = fbm(vec2(x * 16.0 + t * 0.7, depth * 30.0 - t * 2.0));
  float thick = 0.012 + 0.1 * noise(vec2(x * 5.0 - t * 0.9, t * 0.6)) * (0.15 + min(rough, 1.6));
  float froth = smoothstep(0.38, 0.62, churn + 0.3 * (1.0 - down / thick) - 0.12) *
    (1.0 - smoothstep(thick * 0.6, thick * 1.6, down));
  float lip = 1.0 - smoothstep(0.004, 0.012, down);
  float foam = max(froth * 0.92, lip) * wet;
  // And spray flung clear of it.
  float spray = step(0.86, noise(vec2(x * 55.0, (depth + x * 0.3) * 55.0 - t * 6.0))) *
    smoothstep(-0.05 - 0.09 * rough, -0.01, depth) * (1.0 - wet) * min(rough, 1.0);
  foam = max(foam, spray * 0.8);
  vec3 white = mix(vec3(0.62, 0.86, 0.87), vec3(0.95, 1.0, 1.0), smoothstep(0.35, 0.75, churn));
  colour = colour * (1.0 - foam) + vec4(white, 1.0) * foam;

  gl_FragColor = colour;
}`

/** Something on the screen: its middle, and half its size, in the shader's units. */
type Source = {x: number; y: number; halfWidth: number; halfHeight: number}

/** `amount` is how much of the screen it has yet to fill. `x` is how far to one side of its source it falls, or of the middle if it's from the top of the screen. */
type Splash = {age: number; amount: number; x: number; seed: number; source: Source | null}

/** The water on one player's screen: `element` goes over everything that can get wet, and costs nothing while it's dry. */
export const createFlood = () => {
  const element = document.createElement('canvas')
  element.className = 'flood'
  element.setAttribute('aria-hidden', 'true')
  element.hidden = true

  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const slosh = createSlosh(calm)
  /** Hangs the same way, but without swinging. */
  const plumb = createSlosh(true)
  /** How much of the screen is under water, from 0 to 1. */
  let share = 0
  let splashes: Splash[] = []
  let draining = SEEP
  /** Once it's all coming in, how it's to go: from when, for how long, and how much there was. */
  let sinking: {start: number; seconds: number; from: number} | null = null
  let last = 0

  const surface = createSurface(element, {
    fragment: FRAGMENT,
    uniforms: {
      uClock: {value: 0},
      uAngle: {value: 0},
      uSurface: {value: 0},
      uPlumb: {value: 0},
      uTop: {value: 1},
      uChop: {value: 0},
      uGloom: {value: 0},
      uSplashes: {value: Array.from({length: FALLING}, () => new Vector4(0, -1, 0, 0))},
      uSources: {value: Array.from({length: FALLING}, () => new Vector4())}
    },
    sharpness: 0.8,
    prepare: () => advance()
  })
  const {uClock, uAngle, uSurface, uPlumb, uTop, uChop, uGloom, uSplashes, uSources} = surface.uniforms

  const wake = () => {
    if (!element.hidden) return
    element.hidden = false
    last = performance.now() / 1000
    // However the phone's been turned since it was last wet, it needn't be seen to catch up.
    for (const water of [slosh, plumb]) water.settle(gravity)
    surface.animate(true)
  }
  const dry = () => {
    share = 0
    splashes = []
    sinking = null
    uGloom.value = 0
    element.hidden = true
    surface.animate(false)
  }

  /** Moves everything on by a frame. */
  const advance = () => {
    const now = performance.now() / 1000
    // A long gap is a page that was in the background.
    const dt = Math.min(0.05, now - last)
    last = now

    const unit = Math.min(element.width, element.height)
    const [width, height] = [element.width / unit, element.height / unit]
    plumb.advance(dt, gravity)
    uPlumb.value = plumb.angle()
    const top = (uTop.value = surfaceAt(1, plumb.angle(), width, height))

    for (const splash of splashes) {
      const before = splash.age
      splash.age += dt
      const falls = FALL * Math.sqrt((placeOf(splash).y + top) / (2 * top))
      if (splash.age < falls) continue
      if (before < falls) {
        slosh.stir(0.7)
        // It pushes the water away from where it lands.
        slosh.shove(splash.x < 0 ? 1.6 : -1.6)
      }
      // It may have been given more late on, which still shouldn't arrive all at once.
      const poured = splash.amount * Math.min(1, dt / Math.max(0.1, falls + POUR - before))
      splash.amount -= poured
      share += poured
    }
    splashes = splashes.filter(({age}) => age < FALL + POUR * 2)

    if (sinking) {
      const progress = Math.min(1, Math.max(0, (now - sinking.start) / sinking.seconds))
      share = sinking.from + (1 - sinking.from) * progress ** 1.6
      uGloom.value = progress
      // It thrashes about as it bursts in, and settles as it fills.
      if (progress) slosh.stir(dt * 1.6 * (1 - 0.55 * progress))
    } else share = Math.max(0, share - draining * dt)
    if (!share && !splashes.length && !sinking) return dry()

    slosh.advance(dt, gravity)
    if (!calm) uClock.value += dt
    const angle = slosh.angle()
    uAngle.value = angle
    // The waves are out of sight below when there's hardly any, and above when there's nothing else.
    uSurface.value = surfaceAt(share, angle, width, height) + 0.07 * share - 0.06 * Math.exp(-25 * share)
    uChop.value = slosh.chop()
    uSplashes.value.forEach((at: Vector4, i: number) => {
      const splash = splashes[i]
      // It rises all the same, but nobody who'd rather not has it thrown at them.
      if (!splash || calm) return at.set(0, -1, 0, 0)
      const {age, seed, source} = splash
      const {x, y} = placeOf(splash)
      at.set(x, age, seed, y)
      if (source) uSources.value[i].set(source.x, source.y, source.halfWidth, source.halfHeight)
      else uSources.value[i].set(0, 0, 0, 0)
    })
  }

  /** Where a splash falls from, as seen by someone upright however the phone is. */
  const placeOf = ({x, source}: Splash) => {
    if (!source) return {x, y: uTop.value as number}
    const [across, up] = [Math.cos(plumb.angle()), Math.sin(plumb.angle())]
    return {x: x + source.x * across + source.y * up, y: source.y * across - source.x * up}
  }

  const locate = (thing: HTMLElement): Source => {
    const [frame, box] = [element.getBoundingClientRect(), thing.getBoundingClientRect()]
    const unit = Math.min(frame.width, frame.height)
    return {
      x: (box.left + box.width / 2 - frame.left - frame.width / 2) / unit,
      y: (frame.top + frame.height / 2 - box.top - box.height / 2) / unit,
      halfWidth: box.width / 2 / unit,
      halfHeight: box.height / 2 / unit
    }
  }

  return {
    element,
    /** Tips some in, which stays for a while. It comes out from behind `from`, or else from the top of the screen. */
    splash(from?: HTMLElement) {
      if (sinking) return
      const coming = splashes.reduce((sum, {amount}) => sum + amount, share)
      const amount = Math.max(0, FULLEST - coming) * SPLASH
      // Mistakes can come faster than there's room to show, but they all count.
      if (splashes.length === FALLING) splashes[FALLING - 1].amount += amount
      else {
        // It has nowhere to be until it's on the page.
        wake()
        // Most of the width of the screen comes in at once, so it can't be far to one side of what it's behind.
        const x = (Math.random() - 0.5) * (from ? 0.1 : 0.5)
        splashes.push({age: 0, amount, x, seed: Math.random() * 100, source: from ? locate(from) : null})
      }
      draining = SEEP
    },
    /** Lets it all out. */
    drain: () => void (draining = EMPTY),
    /** The end: after `delayMs` it starts to rise, and has filled the screen `durationMs` later. */
    sink(delayMs: number, durationMs: number) {
      sinking = {start: (performance.now() + delayMs) / 1000, seconds: durationMs / 1000, from: share}
      wake()
      slosh.shove(3)
    },
    /** Has it gone, at once. */
    dry
  }
}
