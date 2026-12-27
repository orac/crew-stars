import {CanvasTexture, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGFormat} from 'three'
import {createSurface} from '../../gfx/surface.ts'
import {distance, walk, type Point} from '../geometry.ts'
import {blankFilm, creep, paintSlime, SLIME_SHADER, wipe} from '../slime.ts'
import {tone} from '../sound.ts'
import {canvas, drag, draw, idler} from './parts.ts'
import {control, fixed} from './widget.ts'

/** Once clean, how long it stays so, and then the longest any of it takes to start growing back, and to finish. */
const [CLEAN_MS, WAIT_MS, REGROWTH_MS] = [1500, 5000, 3500]

export const scrub = control({
  label: 'Porthole', level: 3, size: 'half', seconds: 16,
  recovery: (CLEAN_MS + WAIT_MS + REGROWTH_MS) / 1000,
  hint: 'Rub away all the slime. It grows back!',
  options: fixed('CLEAN'),
  order: name => `Wipe the ${name}`,

  mount(root, _, emit, signal) {
    const [WIDTH, HEIGHT] = [120, 72]
    /** How far across the glass the slime is kept track of. */
    const [LEFT, RIGHT] = [10, 110]
    root.classList.add('scrub')
    const frame = document.createElement('div')
    root.append(frame)
    const svg = canvas(frame, WIDTH, HEIGHT)
    // A porthole onto clear water, with bubbles.
    draw(svg, 'rect', {x: 1, y: 1, width: 118, height: 70, rx: 16, fill: 'url(#brass)', class: 'edge'})
    draw(svg, 'rect', {x: 7, y: 7, width: 106, height: 58, rx: 11, fill: 'url(#sea)', class: 'edge'})
    // Drawn again in white on black, for the slime to bend.
    const behind = document.createElement('canvas')
    Object.assign(behind, {width: WIDTH * 2, height: HEIGHT * 2})
    const brush = behind.getContext('2d')!
    brush.scale(2, 2)
    brush.fillStyle = brush.strokeStyle = 'rgb(255 255 255 / 0.3)'
    brush.lineWidth = 0.4
    for (let i = 0; i < 24; i++) {
      const [cx, cy, r] = [12 + 96 * Math.random(), 12 + 48 * Math.random(), 0.5 + 1.8 * Math.random() ** 2]
      draw(svg, 'circle', {
        cx, cy, r, fill: '#dff8ff', 'fill-opacity': 0.3, stroke: '#dff8ff', 'stroke-width': 0.4
      })
      brush.beginPath()
      brush.arc(cx, cy, r, 0, 7)
      brush.fill()
      brush.stroke()
    }
    const bubbles = new CanvasTexture(behind)
    // The same way up as the film.
    bubbles.flipY = false
    const slime = document.createElement('canvas')
    /** How finely the slime is kept track of, for looks. */
    const SCALE = 2
    const WIPER = 9
    frame.append(slime)

    const film = blankFilm(WIDTH * SCALE, HEIGHT * SCALE)
    /** The whole splat, to grow back from. */
    const splat = blankFilm(film.width, film.height)
    paintSlime(splat)

    const texels = new Uint16Array(film.thick.length * 2)
    const texture = new DataTexture(texels, film.width, film.height, RGFormat, HalfFloatType)
    texture.magFilter = texture.minFilter = LinearFilter
    /** Whether the film has changed since it was last copied to the texture. */
    let stale = true
    const upload = () => {
      if (!stale) return
      stale = false
      for (let i = 0; i < film.thick.length; i++) {
        texels[2 * i] = DataUtils.toHalfFloat(film.thick[i])
        texels[2 * i + 1] = DataUtils.toHalfFloat(film.smear[i])
      }
      texture.needsUpdate = true
    }
    const surface = createSurface(slime, {
      fragment: SLIME_SHADER,
      uniforms: {uFilm: {value: texture}, uBubbles: {value: bubbles}},
      // Slime has no fine detail to lose.
      sharpness: 1.25,
      prepare: upload
    })
    /** To be called after changing the film. */
    const repaint = () => {
      stale = true
      surface.changed()
    }
    const clear = () => {
      film.thick.fill(0)
      film.smear.fill(0)
    }
    const restore = () => {
      clear()
      film.thick.set(splat.thick)
      repaint()
    }
    restore()
    // The canvas keeps its last picture, so it can still be seen as the sub sinks.
    signal.addEventListener('abort', () => {
      surface.dispose()
      texture.dispose()
      bubbles.dispose()
    })

    /** How far the slime has grown back at each spot, from 0 to 1, and how soon it starts. */
    type Spot = Point & {grown: number; wait: number}
    const spots: Spot[] = []
    for (let x = LEFT; x <= RIGHT; x += 10) {
      for (let y = 10; y <= 62; y += 10.4) spots.push({x, y, grown: 1, wait: 0})
    }
    const isDirty = ({grown}: Spot) => grown > 0.5
    // Nobody should lose over one missed speck.
    const ENOUGH = spots.length * 0.08
    /** Spots wiped since it was last clean, so that polishing clean glass doesn't count. */
    let wiped = 0

    const isClean = () => spots.filter(isDirty).length <= ENOUGH

    /** Creeps back in patches, a little at a time. */
    const GROW_MS = 80
    let growth = 0
    const grow = () => {
      if (slime.classList.contains('clean')) {
        clear()
        repaint()
        slime.classList.remove('clean')
      }
      for (const spot of spots) {
        if (spot.grown === 1) continue
        spot.wait -= GROW_MS
        if (spot.wait > 0) continue
        spot.grown = Math.min(1, spot.grown + GROW_MS / REGROWTH_MS)
        creep(film, splat, {x: spot.x * SCALE, y: spot.y * SCALE}, 13 * SCALE * spot.grown, 0.4 + 0.6 * spot.grown)
      }
      if (spots.every(({grown}) => grown === 1)) {
        restore()
        clearInterval(growth)
      } else repaint()
    }
    signal.addEventListener('abort', () => clearInterval(growth))
    const regrow = idler(CLEAN_MS, signal, () => {
      clearInterval(growth)
      growth = window.setInterval(grow, GROW_MS)
    })

    let last: Point | null = null
    /** Whether to start it growing again once they let go. */
    let resume = false
    drag(svg, {
      down: at => {
        last = at
        // It holds off while it's being wiped, but touching clean glass won't stop it.
        if (isClean()) return
        clearInterval(growth)
        regrow.stop()
        resume = true
      },
      move: at => {
        const from = last ?? at
        last = at
        if (slime.classList.contains('clean')) return
        wipe(
          film,
          {x: from.x * SCALE, y: from.y * SCALE},
          {x: at.x * SCALE, y: at.y * SCALE},
          WIPER * SCALE
        )
        repaint()
        for (const hand of [from, ...walk(from, at, 4)]) {
          for (const spot of spots) {
            if (!spot.grown || distance(spot, hand) > WIPER + 2) continue
            if (isDirty(spot)) wiped++
            resume = true
            spot.grown = 0
            spot.wait = WAIT_MS * Math.random()
          }
        }
        if (wiped > ENOUGH && isClean()) {
          wiped = 0
          for (const spot of spots) if (spot.grown) Object.assign(spot, {grown: 0, wait: WAIT_MS * Math.random()})
          slime.classList.add('clean')
          tone(1200, 0.2)
          resume = false
          clearInterval(growth)
          regrow.restart()
          emit('CLEAN')
        }
      },
      up: () => {
        if (resume) regrow.restart()
        resume = false
      }
    })
    return {
      *demo() {
        // To and fro, in rows close enough together to miss nothing.
        const rows = [12, 24, 36, 48, 60]
        yield {
          on: svg,
          path: rows.flatMap((y, i) =>
            i % 2 ? [{x: RIGHT, y}, {x: LEFT, y}] : [{x: LEFT, y}, {x: RIGHT, y}])
        }
      }
    }
  }
})
