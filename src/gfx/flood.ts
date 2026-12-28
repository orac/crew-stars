// The sea getting in, when the submarine is lost. It's all one shader, painted
// small and stretched over the screen, as water is soft-edged anyway and phones
// have a lot of pixels.
import {createSurface} from './surface.ts'

// Lengths are in screen widths (or heights, on its side), from the bottom left.
const FRAGMENT = `
uniform float uStart;
uniform float uDelay;
uniform float uDuration;
uniform float uCalm;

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

void main() {
  float unit = min(uResolution.x, uResolution.y);
  vec2 p = vUv * uResolution / unit;
  vec2 screen = uResolution / unit;
  float px = 1.0 / unit;

  float since = uTime - uStart;
  float progress = clamp((since - uDelay) / uDuration, 0.0, 1.0);
  if (progress <= 0.0) { gl_FragColor = vec4(0.0); return; }
  // Nothing but the rising moves, for those who'd rather it didn't.
  float t = since * (1.0 - uCalm);

  // Level with the world, however the phone's held. Turning things by \`lean\`
  // puts gravity straight down.
  float angle = asin(clamp(uTilt.x * 0.5, -0.5, 0.5));
  mat2 lean = mat2(cos(angle), sin(angle), -sin(angle), cos(angle));
  float x = p.x - screen.x * 0.5;

  // It sloshes hard as it bursts in, and settles as it fills.
  float rough = (1.0 - uCalm) * (1.0 - 0.55 * progress);
  float wave =
    0.075 * rough * sin(t * 2.7) * (x / screen.x) * 2.0 +
    0.03 * rough * sin(x * 6.0 - t * 4.1) +
    0.014 * sin(x * 13.0 + t * 5.3) +
    0.008 * sin(x * 29.0 - t * 7.0) +
    0.035 * (noise(vec2(x * 7.0, t * 1.8)) - 0.5);
  // Eases in, from just out of sight to just over the top.
  float level = mix(-0.1, screen.y + 0.04, pow(progress, 1.6));
  float depth = level - x * tan(angle) + wave - p.y;
  float wet = smoothstep(-px, px, depth);
  float down = max(depth, 0.0);

  // The body of it: clear and green near the top, murk further down.
  float murk = smoothstep(0.0, 1.25, down);
  float silt = fbm(p * vec2(2.2, 3.0) + vec2(t * 0.12, -t * 0.2));
  vec3 water = mix(vec3(0.09, 0.56, 0.6), vec3(0.015, 0.2, 0.3), smoothstep(0.0, 0.55, down));
  water = mix(water, vec3(0.004, 0.045, 0.075), smoothstep(0.3, 1.5, down));
  water *= 0.75 + 0.5 * silt;
  float alpha = clamp(mix(0.4, 0.88, murk) + (silt - 0.5) * 0.18 * murk, 0.0, 0.9);
  vec4 colour = vec4(water * alpha, alpha) * wet;

  // Shafts of light, fanning out from somewhere above.
  float fan = (x + uTilt.x * 0.15 - 0.2) / (down + screen.y * 0.45);
  float rays = smoothstep(0.42, 0.85, noise(vec2(fan * 11.0 + t * 0.35, 1.5))) *
    (0.4 + 0.6 * noise(vec2(fan * 29.0 - t * 0.6, 8.5)));
  float shine = rays * exp(-down * 1.5) * smoothstep(0.0, 0.12, down) * 0.42;
  vec2 q = lean * p;
  // Rippled more than it's stretched, so the net doesn't look like a grid.
  q += 0.06 * vec2(noise(q * 5.0 + t * 0.5), noise(q * 5.0 - t * 0.5));
  shine += caustics(q * vec2(7.0, 11.0), t) * exp(-down * 3.2) * 0.45;
  colour.rgb += vec3(0.5, 0.95, 0.85) * shine * wet;

  // Bubbles, thickest just under the surface.
  vec2 b = lean * p;
  float fizz =
    bubbles(b, t, 0.19, 0.3, 1.0) * 0.8 +
    bubbles(b + 0.37, t, 0.095, 0.2, 31.0) * 0.6 +
    bubbles(b + 0.11, t, 0.05, 0.13, 67.0) * 0.45 * exp(-down * 2.5);
  fizz = clamp(fizz, 0.0, 1.0) * smoothstep(0.015, 0.09, depth);
  colour = colour * (1.0 - fizz * 0.75) + vec4(vec3(0.72, 0.95, 0.96), 1.0) * fizz * 0.75;

  // Froth along the surface, ragged underneath, with a bright lip.
  float churn = fbm(vec2(x * 16.0 + t * 0.7, depth * 30.0 - t * 2.0));
  float thick = 0.02 + 0.09 * noise(vec2(x * 5.0 - t * 0.9, t * 0.6)) * (0.5 + rough);
  float froth = smoothstep(0.38, 0.62, churn + 0.3 * (1.0 - down / thick) - 0.12) *
    (1.0 - smoothstep(thick * 0.6, thick * 1.6, down));
  float lip = 1.0 - smoothstep(0.004, 0.012, down);
  float foam = max(froth * 0.92, lip) * wet;
  // And spray flung clear of it.
  float spray = step(0.86, noise(vec2(x * 55.0, (depth + p.x * 0.3) * 55.0 - t * 6.0))) *
    smoothstep(-0.09, -0.01, depth) * (1.0 - wet) * rough;
  foam = max(foam, spray * 0.8);
  vec3 white = mix(vec3(0.62, 0.86, 0.87), vec3(0.95, 1.0, 1.0), smoothstep(0.35, 0.75, churn));
  colour = colour * (1.0 - foam) + vec4(white, 1.0) * foam;

  gl_FragColor = colour;
}`

/**
 * A canvas of seawater to lay over the screen, which starts to rise after
 * `delayMs` and has filled it \`durationMs\` later. It's finished with once it's
 * taken off the page.
 */
export const createFlood = (delayMs: number, durationMs: number, calm: boolean) => {
  const canvas = document.createElement('canvas')
  canvas.className = 'flood'
  canvas.setAttribute('aria-hidden', 'true')
  createSurface(canvas, {
    fragment: FRAGMENT,
    uniforms: {
      uStart: {value: performance.now() / 1000},
      uDelay: {value: delayMs / 1000},
      uDuration: {value: durationMs / 1000},
      uCalm: {value: calm ? 1 : 0}
    },
    animate: true
  })
  return canvas
}
