// Slime on a porthole: how thick it lies at each spot, what wiping it and leaving
// it do to that, and the shader that makes it look wet. Nothing here needs a DOM.

/** Both are row by row from the top left. */
export type Film = {
  width: number
  height: number
  /** How thick the slime is, from 0 for none. Ridges pushed up by wiping pass 1. */
  thick: Float32Array
  /** The greasy trace that a wiper leaves behind, from 0 to 1. */
  smear: Float32Array
}

export const blankFilm = (width: number, height: number): Film => ({
  width, height, thick: new Float32Array(width * height), smear: new Float32Array(width * height)
})

type Point = {x: number; y: number}

/** As thick as a ridge can get. */
const DEEPEST = 1.7

const hash = (x: number, y: number) => {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453
  return value - Math.floor(value)
}

/** Smooth random lumps, from 0 to 1, about one to a unit. */
const noise = (x: number, y: number) => {
  const [left, top] = [Math.floor(x), Math.floor(y)]
  const [u, v] = [x - left, y - top].map(t => t * t * (3 - 2 * t))
  const above = hash(left, top) * (1 - u) + hash(left + 1, top) * u
  const below = hash(left, top + 1) * (1 - u) + hash(left + 1, top + 1) * u
  return above * (1 - v) + below * v
}

/** Throws a fresh splat at a blank film. */
export const paintSlime = (film: Film) => {
  const {width, height, thick} = film

  // A splat of big blobs, thinning towards ragged edges, with little ones flung
  // around it. Everything stays inside the porthole so no edge is ever cut square.
  const between = (low: number, high: number) => low + (high - low) * Math.random()
  const blobs: (Point & {r: number})[] = []
  for (let column = 0; column < 7; column++) {
    for (let row = 0; row < 4; row++) {
      const r = height * between(0.09, 0.15)
      blobs.push({
        x: width * (0.09 + 0.82 * ((column + between(0.1, 0.9)) / 7)),
        y: height * (0.17 + 0.56 * ((row + between(0.1, 0.9)) / 4)),
        r
      })
    }
  }
  for (let i = 0; i < 9; i++) {
    blobs.push({x: width * between(0.05, 0.95), y: height * between(0.06, 0.9), r: height * between(0.02, 0.05)})
  }
  // Drips run down from the bottom of the splat: a thin neck, then a fat drop.
  for (let drip = 0; drip < 6; drip++) {
    let x = width * (0.1 + 0.8 * ((drip + between(0.1, 0.9)) / 6))
    const start = height * 0.62
    const end = height * between(0.74, 0.92)
    for (let y = start; y < end; y += 2) {
      x += between(-0.3, 0.3)
      const along = (y - start) / (end - start)
      blobs.push({x, y, r: height * (0.045 - 0.026 * along)})
    }
    blobs.push({x, y: end, r: height * between(0.045, 0.06)})
  }

  // Blobs melt together where they meet, but keep their own bulges.
  const surface = new Float32Array(width * height).fill(-1)
  const MELT = 0.3
  for (const {x, y, r} of blobs) {
    const reach = r * 2.4
    const [left, right] = [Math.max(0, Math.floor(x - reach)), Math.min(width - 1, x + reach)]
    const [top, bottom] = [Math.max(0, Math.floor(y - reach)), Math.min(height - 1, y + reach)]
    // Small blobs are shallower than big ones.
    const tall = Math.min(1.15, 0.45 + (5 * r) / height)
    for (let py = top; py <= bottom; py++) {
      for (let px = left; px <= right; px++) {
        const i = py * width + px
        const bulge = tall * (1 - ((px - x) ** 2 + (py - y) ** 2) / (r * 1.45) ** 2)
        const blend = Math.max(MELT - Math.abs(surface[i] - bulge), 0) / MELT
        surface[i] = Math.max(surface[i], bulge) + (blend * blend * MELT) / 4
      }
    }
  }
  // Rounded off at the edges, as a thick liquid is, and thinned out short of the
  // canvas's own, so that nothing is ever cut off straight.
  for (let i = 0; i < thick.length; i++) {
    const [x, y] = [i % width, Math.floor(i / width)]
    const room = Math.min(x, y, width - 1 - x, height - 1 - y) / (height * 0.07)
    thick[i] = Math.sqrt(Math.max(0, surface[i])) * Math.min(1, room)
  }
}

/**
 * Wipes a streak through it. Some is left behind as a smear, and much of the
 * rest is shoved up into a ragged ridge on either side and ahead.
 */
export const wipe = (film: Film, from: Point, to: Point, radius: number) => {
  const {width, height, thick, smear} = film
  const [dx, dy] = [to.x - from.x, to.y - from.y]
  const length = Math.hypot(dx, dy)
  // Which way is across the streak.
  const [ax, ay] = length ? [-dy / length, dx / length] : [0, 1]
  const reach = radius * 1.1
  const left = Math.max(0, Math.floor(Math.min(from.x, to.x) - reach))
  const right = Math.min(width - 1, Math.ceil(Math.max(from.x, to.x) + reach))
  const top = Math.max(0, Math.floor(Math.min(from.y, to.y) - reach))
  const bottom = Math.min(height - 1, Math.ceil(Math.max(from.y, to.y) + reach))

  /** What's been scraped up, and where to. It goes down once the streak is clear. */
  const piles: [number, number, number][] = []
  for (let y = top; y <= bottom; y++) {
    for (let x = left; x <= right; x++) {
      const along = length ? Math.min(1, Math.max(0, ((x - from.x) * dx + (y - from.y) * dy) / length ** 2)) : 0
      const [cx, cy] = [from.x + dx * along, from.y + dy * along]
      const away = Math.hypot(x - cx, y - cy)
      const edge = radius * (0.86 + 0.24 * noise(x / 4, y / 4))
      if (away > edge) continue
      const i = y * width + x
      const had = thick[i]
      if (!had && !smear[i]) continue
      // Lines along the way it went, as a worn blade leaves.
      const across = (x - cx) * ax + (y - cy) * ay
      const line = noise(across / 2 + 40, (x + y) / 70)
      const streak = Math.max(0, line - 0.45)
      smear[i] = Math.max(smear[i] * 0.4, Math.min(1, had * 2) * (0.25 + 2.2 * streak))
      smear[i] = Math.min(1, smear[i])
      thick[i] = had * 0.35 * Math.max(0, line - 0.7)
      const side = across < 0 ? -1 : 1
      const [nx, ny] = away > 0.5 ? [(x - cx) / away, (y - cy) / away] : [ax * side, ay * side]
      const beyond = edge + 1 + radius * 0.28 * noise(x / 3 + 9, y / 3)
      if (had > 0.02) piles.push([cx + nx * beyond, cy + ny * beyond, (had - thick[i]) * 0.3])
    }
  }
  for (const [x, y, amount] of piles) {
    const [px, py] = [Math.floor(x), Math.floor(y)]
    if (px < 0 || py < 0 || px >= width - 1 || py >= height - 1) continue
    const [u, v] = [x - px, y - py]
    for (const [i, share] of [
      [py * width + px, (1 - u) * (1 - v)], [py * width + px + 1, u * (1 - v)],
      [(py + 1) * width + px, (1 - u) * v], [(py + 1) * width + px + 1, u * v]
    ]) {
      thick[i] = Math.min(DEEPEST, thick[i] + amount * share)
    }
  }
}

/** Lets the slime in `source` back in around one point, `full` from 0 to 1 of its old depth. */
export const creep = (film: Film, source: Film, {x, y}: Point, radius: number, full: number) => {
  const {width, height, thick, smear} = film
  const reach = radius * 1.2
  for (let py = Math.max(0, Math.floor(y - reach)); py <= Math.min(height - 1, y + reach); py++) {
    for (let px = Math.max(0, Math.floor(x - reach)); px <= Math.min(width - 1, x + reach); px++) {
      // A lumpy outline, the same each time for any one point.
      const angle = Math.atan2(py - y, px - x)
      const edge = radius * (0.88 + 0.12 * Math.sin(3 * angle + x) + 0.06 * Math.sin(5 * angle + y))
      const inside = Math.min(1, (edge - Math.hypot(px - x, py - y)) / (radius * 0.35 + 1))
      if (inside <= 0) continue
      const i = py * width + px
      thick[i] = Math.max(thick[i], source.thick[i] * full * Math.sqrt(inside))
      smear[i] *= 1 - inside * full
    }
  }
}

/**
 * The slime, and the shadow it casts. `uFilm` holds `thick` and `smear`, and
 * `uBubbles` what's drawn behind the glass, which the slime bends. All in the
 * porthole's own coordinates, 120 by 72 with y down, unless it says otherwise.
 */
export const SLIME_SHADER = `
uniform sampler2D uFilm;
uniform vec3 uBubbles[24];

const vec2 SIZE = vec2(120.0, 72.0);

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

/* It's never quite still: it heaves a little, and sags. */
vec2 ooze(vec2 q) {
  return q + 1.5 * vec2(noise(q * 0.21 + vec2(0.0, uTime * 0.13)), noise(q * 0.21 + vec2(7.3, -uTime * 0.17))) - 0.75
    + 0.8 * (vec2(noise(q * 0.7), noise(q * 0.7 + 3.1)) - 0.5);
}

/* Blurred, so that the light doesn't pick out the texels. */
float depth(vec2 q) {
  vec2 at = q / SIZE;
  vec2 d = 0.65 / SIZE;
  return 0.25 * texture2D(uFilm, at).r
    + 0.1875 * (texture2D(uFilm, at + vec2(d.x, d.y * 0.4)).r + texture2D(uFilm, at - vec2(d.x, d.y * 0.4)).r
      + texture2D(uFilm, at + vec2(-d.x * 0.4, d.y)).r + texture2D(uFilm, at - vec2(-d.x * 0.4, d.y)).r);
}

/* How high it stands: the depth, with lumps in wherever there's enough of it. */
float relief(vec2 q) {
  float h = depth(q);
  float lumps = noise(q * 0.17 + vec2(0.0, -uTime * 0.09)) * 0.3 + noise(q * 0.45 + 11.0) * 0.06;
  return min(h, 1.0) + 0.3 * max(h - 1.0, 0.0) + lumps * smoothstep(0.1, 0.7, h);
}

/* Air trapped in it: the slope of the nearest bubble, and how much it covers. */
vec3 trapped(vec2 q) {
  vec2 cell = floor(q / 9.0);
  if (hash(cell) < 0.5) return vec3(0.0);
  vec2 centre = (cell + 0.25 + 0.5 * vec2(hash(cell + 1.7), hash(cell + 5.1))) * 9.0;
  float r = 0.6 + 1.5 * hash(cell + 9.2) * hash(cell + 2.4);
  vec2 from = (q - centre) / r;
  float out2 = dot(from, from);
  return out2 < 1.0 ? vec3(from, 1.0 - smoothstep(0.7, 1.0, out2)) : vec3(0.0);
}

/* What's behind: the sea through the glass, or the brass around it. */
vec3 behind(vec2 q) {
  vec2 corner = abs(q - vec2(60.0, 36.0)) - (vec2(53.0, 29.0) - 11.0);
  float outside = length(max(corner, 0.0)) + min(max(corner.x, corner.y), 0.0) - 11.0;
  vec3 sea = mix(vec3(0.106, 0.498, 0.627), vec3(0.024, 0.125, 0.247), clamp((q.y - 7.0) / 58.0, 0.0, 1.0));
  for (int i = 0; i < 24; i++) {
    float away = distance(q, uBubbles[i].xy) - uBubbles[i].z;
    float mark = 0.3 * (1.0 - smoothstep(-0.2, 0.2, away)) + 0.3 * (1.0 - smoothstep(0.1, 0.4, abs(away)));
    sea = mix(sea, vec3(0.875, 0.973, 1.0), mark);
  }
  float along = (q.x / SIZE.x + q.y / SIZE.y) * 0.5;
  vec3 brass = mix(vec3(0.97, 0.89, 0.63), vec3(0.73, 0.54, 0.21), clamp(along / 0.45, 0.0, 1.0));
  brass = mix(brass, vec3(0.54, 0.38, 0.13), clamp((along - 0.45) / 0.15, 0.0, 1.0));
  brass = mix(brass, vec3(0.86, 0.72, 0.4), clamp((along - 0.6) / 0.4, 0.0, 1.0));
  return mix(sea, brass, smoothstep(-0.3, 0.3, outside));
}

void main() {
  vec2 q = vec2(vUv.x, 1.0 - vUv.y) * SIZE;
  vec2 at = ooze(q);
  float thick = depth(at);
  float cover = smoothstep(0.09, 0.17, thick);

  // The lamp stays put as the phone turns. Without one to turn, it drifts a bit.
  vec2 sway = 0.07 * vec2(sin(uTime * 0.7), cos(uTime * 0.53));
  vec3 lamp = normalize(vec3(-0.5 - 1.1 * uTilt.x + sway.x, 0.6 - 1.1 * uTilt.y + sway.y, 0.65));

  vec4 under = vec4(0.0);
  if (cover < 1.0) {
    // Its shadow falls away from the lamp.
    float shadow = 0.45 * smoothstep(0.1, 0.6, depth(at + vec2(lamp.x, -lamp.y) * 3.5));
    under = vec4(0.0, 0.02, 0.01, shadow);
    float smear = texture2D(uFilm, at / SIZE).g;
    if (smear > 0.01) {
      float beads = smoothstep(0.66, 0.9, noise(q * 0.9)) * smear;
      // The smear's own ridges catch the lamp too.
      vec2 rise = vec2(
        texture2D(uFilm, (at - vec2(0.8, 0.0)) / SIZE).g - texture2D(uFilm, (at + vec2(0.8, 0.0)) / SIZE).g,
        texture2D(uFilm, (at + vec2(0.0, 0.8)) / SIZE).g - texture2D(uFilm, (at - vec2(0.0, 0.8)) / SIZE).g
      );
      float glint = pow(max(0.0, dot(normalize(vec3(rise * 2.0, 1.0)), normalize(lamp + vec3(0.0, 0.0, 1.0)))), 30.0);
      vec3 grease = min(vec3(1.0), vec3(0.4, 0.62, 0.08) + 0.55 * glint + 0.4 * beads);
      float alpha = clamp(smear * (0.5 + 0.4 * noise(q * 0.35)) + 0.3 * beads, 0.0, 0.75);
      under = vec4(grease * alpha, alpha) + under * (1.0 - alpha);
    }
  }
  if (cover <= 0.0) {
    gl_FragColor = under;
    return;
  }

  const float STEP = 1.0;
  float high = relief(at);
  vec2 slope = vec2(
    relief(at + vec2(STEP, 0.0)) - relief(at - vec2(STEP, 0.0)),
    relief(at - vec2(0.0, STEP)) - relief(at + vec2(0.0, STEP))
  ) / (2.0 * STEP);
  vec3 bubble = trapped(at + vec2(0.0, -uTime * 0.25));
  float inBubble = bubble.z * smoothstep(0.35, 0.8, thick);
  vec3 normal = normalize(vec3(-slope * 4.6 + vec2(bubble.x, -bubble.y) * inBubble * 0.8, 1.0));

  // Light through it is bent and tinted, the more so the thicker it is.
  vec3 through = behind(q + vec2(normal.x, -normal.y) * (3.0 + 7.0 * min(high, 1.0)));
  vec3 murk = exp(-vec3(1.0, 0.35, 2.5) * (0.2 + 0.9 * high));
  float diffuse = max(0.0, dot(normal, lamp) * 0.75 + 0.25);
  vec3 body = mix(vec3(0.46, 0.67, 0.04), vec3(0.11, 0.31, 0.015), smoothstep(0.25, 1.25, high));
  // Streaks of darker and yellower stuff suspended in it.
  float swirl = noise(at * 0.11 + 3.0 * noise(at * 0.07 + 20.0));
  body *= mix(vec3(0.72, 0.82, 0.8), vec3(1.25, 1.12, 0.9), swirl);
  vec3 colour = body * (0.3 + 1.0 * diffuse) * (0.65 + 0.3 * smoothstep(0.2, 1.0, high))
    // What's pale in the sea behind, such as a bubble, shows through best.
    + (through + 1.2 * max(through - 0.45, 0.0) * step(through.r, through.b)) * murk * 0.55;
  // Where it's thin, light scatters out of the side away from the lamp.
  colour += vec3(0.25, 0.34, 0.0) * pow(max(0.0, -dot(normal.xy, normalize(lamp.xy))), 1.5);
  colour = mix(colour, colour * 1.35 + 0.08, inBubble * 0.5);

  // Wet: a sharp glint of the lamp, a window reflected, and a sheen at grazing angles.
  vec3 halfway = normalize(lamp + vec3(0.0, 0.0, 1.0));
  float facing = max(0.0, dot(normal, halfway));
  float gloss = 0.95 * pow(facing, 140.0) + 0.16 * pow(facing, 18.0);
  vec3 mirrored = reflect(vec3(0.0, 0.0, -1.0), normal);
  vec2 sky = mirrored.xy + 0.6 * uTilt + sway * 0.5;
  float window = smoothstep(0.2, 0.0, abs(sky.x + 0.42)) * smoothstep(0.4, 0.15, abs(sky.y - 0.4))
    + 0.6 * smoothstep(0.14, 0.0, abs(sky.x - 0.55)) * smoothstep(0.35, 0.1, abs(sky.y + 0.45));
  float fresnel = pow(1.0 - normal.z, 2.0);
  colour += vec3(0.95, 1.0, 0.82) * (gloss + 0.35 * window) + vec3(0.45, 0.75, 0.7) * fresnel * 0.55;
  // A dark lip where it meets the glass.
  colour *= 0.55 + 0.45 * smoothstep(0.12, 0.35, thick);

  float alpha = cover * (0.9 + 0.1 * smoothstep(0.2, 0.6, thick));
  gl_FragColor = vec4(min(colour, 1.0) * alpha, alpha) + under * (1.0 - alpha);
}`
