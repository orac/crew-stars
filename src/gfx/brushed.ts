// Makes an element look like brushed metal, catching a lamp that stays where it
// is in the room as the phone turns. The shader only adds light and grooves, on a
// canvas behind the element's contents, so its CSS background says what metal
// it is.
import {createSurface} from './surface.ts'

/** How long the light takes to cross, for those who can't tip their screen. */
const GLINT_S = 1.1

const FRAGMENT = `
uniform float uScale;
uniform float uGlintAt;

const vec3 LIGHT = vec3(1.0, 0.97, 0.86);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
    mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
    f.y);
}

vec3 rainbow(float t) {
  return 0.5 + 0.5 * cos(6.2832 * (t + vec3(0.0, 0.67, 0.33)));
}

/** Everything is premultiplied, each layer going over the last. */
void over(inout vec4 under, vec3 colour, float alpha) {
  under = vec4(colour, 1.0) * clamp(alpha, 0.0, 1.0) + under * (1.0 - clamp(alpha, 0.0, 1.0));
}

void main() {
  // In CSS pixels, so that the grain is the same size on every plate.
  vec2 px = vUv * uResolution / uScale;
  // Brushed from side to side: noise drawn out a long way along x.
  float grain = 0.6 * noise(vec2(px.x / 45.0, px.y * 0.9))
    + 0.4 * noise(vec2(px.x / 11.0 + 7.0, px.y * 1.9));
  float ridge = grain - 0.5;

  vec4 colour = vec4(0.0);
  // Dark text has to stay readable, so the whole plate is lifted a little and the
  // grooves are shallow.
  over(colour, LIGHT, 0.08);
  over(colour, vec3(0.16, 0.1, 0.02), -ridge * 0.34);
  over(colour, LIGHT, ridge * 0.6);

  // Grooves running across stretch a reflection into a streak running down,
  // frayed by each one catching it a little differently.
  float fray = (noise(vec2(px.y * 0.8, 3.0)) - 0.5) * 0.16 + ridge * 0.1;
  float x = vUv.x - 0.14 * (vUv.y - 0.5) + fray;
  float at = 0.27 - 0.55 * uTilt.x + 0.3 * uTilt.y;
  float away = x - at;
  float height = exp(-pow((vUv.y - 0.7 + 0.6 * uTilt.y) * 0.9, 2.0));
  float streak = exp(-away * away / 0.012);
  float sheen = exp(-away * away / 0.1);
  // A dimmer one follows, so there's still something to see at full tilt.
  float echo = exp(-pow((away - 0.66) / 0.07, 2.0)) + exp(-pow((away + 0.6) / 0.1, 2.0));

  // Colours split off the edges of the streak, as off any finely scratched thing.
  float fringe = exp(-pow((abs(away) - 0.19) / 0.08, 2.0));
  over(colour, rainbow(away * 2.2 + 0.35 * uTilt.y + 0.1), fringe * (0.2 + 0.5 * grain) * 0.55);
  over(colour, LIGHT, (sheen * 0.3 + streak * 0.6 + echo * 0.3) * (0.55 + 0.45 * height) * (0.55 + 0.9 * grain));

  // Flecks, each facing its own way, so different ones light up as it's tipped.
  vec2 cell = floor(px / 12.0);
  float chance = hash(cell + 17.0);
  if (chance > 0.6) {
    vec2 from = px - (cell + 0.25 + 0.5 * vec2(hash(cell), hash(cell + 5.0))) * 12.0;
    float facing = cos(chance * 190.0 + uTilt.x * 11.0 + uTilt.y * 8.0);
    float lit = pow(max(facing, 0.0), 6.0) * (0.55 + 0.45 * sheen);
    float star = exp(-dot(from, from) / 2.2)
      + 0.8 * exp(-abs(from.x) * 2.2 - abs(from.y) * 0.45)
      + 0.8 * exp(-abs(from.y) * 2.2 - abs(from.x) * 0.45);
    over(colour, mix(vec3(1.0), rainbow(chance * 9.0 + uTilt.x), 0.45), star * lit);
  }

  // One bright pass corner to corner, on arrival.
  float passed = (uTime - uGlintAt) / ${GLINT_S.toFixed(1)};
  if (passed > 0.0 && passed < 1.0) {
    float off = vUv.x + 0.18 * vUv.y + fray * 0.5 - mix(-0.3, 1.5, smoothstep(0.0, 1.0, passed));
    over(colour, rainbow(off * 3.0), exp(-pow((abs(off) - 0.11) / 0.05, 2.0)) * 0.45);
    over(colour, vec3(1.0), exp(-off * off / 0.007) * 0.85);
  }

  gl_FragColor = colour;
}`

/**
 * To be called as `element` is made: it's brushed if it's on the page by the next
 * frame. With `glint`, light runs across it as it arrives.
 */
export const brush = (element: HTMLElement, {glint = false} = {}) => {
  element.classList.add('brushed')
  requestAnimationFrame(() => {
    // It may not have fitted on the screen.
    if (!element.isConnected) return
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    element.prepend(canvas)
    // Those lower down catch it a little later.
    const delay = 0.3 + Math.max(0, element.getBoundingClientRect().top) / 900
    const animate = glint && !matchMedia('(prefers-reduced-motion: reduce)').matches
    const surface = createSurface(canvas, {
      fragment: FRAGMENT,
      uniforms: {
        uScale: {value: Math.min(2, devicePixelRatio)},
        uGlintAt: {value: animate ? performance.now() / 1000 + delay : -GLINT_S}
      },
      animate
    })
    if (!animate) return
    setTimeout(() => {
      surface.animate(false)
      surface.changed()
    }, (delay + GLINT_S + 0.1) * 1000)
  })
}
