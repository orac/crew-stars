// Paints a dripping, glossy film of slime, lit as if it were a real surface.
type Blob = {x: number; y: number; r: number}

const smooth = (low: number, high: number, value: number) => {
  const t = Math.min(1, Math.max(0, (value - low) / (high - low)))
  return t * t * (3 - 2 * t)
}

export const paintSlime = (canvas: HTMLCanvasElement) => {
  const {width, height} = canvas
  const context = canvas.getContext('2d')!
  context.globalCompositeOperation = 'source-over'

  // A splat of big blobs, thinning towards ragged edges, with little ones flung
  // around it. Everything stays inside the canvas so no edge is ever cut square.
  const between = (low: number, high: number) => low + (high - low) * Math.random()
  const blobs: Blob[] = []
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
    for (let y = start; y < end; y += 3) {
      x += between(-0.4, 0.4)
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
  const EDGE = 0
  const depth = (x: number, y: number) => {
    const value = surface[Math.min(height - 1, Math.max(0, y)) * width + Math.min(width - 1, Math.max(0, x))]
    return Math.sqrt(Math.max(0, value - EDGE)) * height * 0.13
  }

  const image = context.createImageData(width, height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = y * width + x
      const alpha = smooth(EDGE, EDGE + 0.09, surface[i])
      if (!alpha) continue
      // The surface's slope, as a unit normal, lit from the top left.
      const nx = depth(x - 1, y) - depth(x + 1, y)
      const ny = depth(x, y - 1) - depth(x, y + 1)
      const length = Math.hypot(nx, ny, 2)
      const light = (-0.5 * nx - 0.62 * ny + 0.6 * 2) / length
      // Wet highlights sit where the surface mirrors the lamp towards the viewer.
      const shine = Math.max(0, (-0.28 * nx - 0.35 * ny + 0.89 * 2) / length)
      const gloss = 0.95 * shine ** 90 + 0.12 * shine ** 12
      // Thick slime is darker; thin edges glow as light gets through.
      const thick = smooth(EDGE, EDGE + 1.1, surface[i])
      const shade = 0.42 + 0.68 * Math.max(0, light)
      image.data.set(
        [
          Math.min(255, (168 - 92 * thick) * shade + 235 * gloss),
          Math.min(255, (214 - 74 * thick) * shade + 245 * gloss),
          Math.min(255, (46 - 26 * thick) * shade + 200 * gloss),
          alpha * (215 + 38 * thick)
        ],
        i * 4
      )
    }
  }
  context.putImageData(image, 0, 0)

  // Trapped bubbles.
  context.globalCompositeOperation = 'source-atop'
  for (let i = 0; i < 16; i++) {
    const [x, y] = [width * Math.random(), height * 0.75 * Math.random()]
    const r = 2 + 5 * Math.random()
    context.beginPath()
    context.arc(x, y, r, 0, 7)
    context.fillStyle = 'rgb(225 255 130 / 0.22)'
    context.fill()
    context.strokeStyle = 'rgb(40 60 5 / 0.45)'
    context.stroke()
    context.beginPath()
    context.arc(x - r * 0.35, y - r * 0.35, r * 0.25, 0, 7)
    context.fillStyle = 'rgb(255 255 255 / 0.85)'
    context.fill()
  }
}

/** Wipes a streak clean, leaving a smeared edge. */
export const wipe = (
  canvas: HTMLCanvasElement,
  from: {x: number; y: number},
  to: {x: number; y: number},
  radius: number
) => {
  const context = canvas.getContext('2d')!
  // Whatever's drawn next mustn't rub out as well.
  context.save()
  context.lineCap = 'round'
  const streak = (width: number) => {
    context.lineWidth = width
    context.beginPath()
    context.moveTo(from.x, from.y)
    context.lineTo(to.x, to.y)
    context.stroke()
  }
  context.globalCompositeOperation = 'source-atop'
  context.strokeStyle = 'rgb(46 62 8 / 0.3)'
  streak(radius * 2 + 9)
  context.globalCompositeOperation = 'destination-out'
  context.strokeStyle = '#000'
  streak(radius * 2)
  context.restore()
}

/** Lets the slime in `source` back in around one point. */
export const creep = (
  canvas: HTMLCanvasElement,
  source: HTMLCanvasElement,
  {x, y}: {x: number; y: number},
  radius: number
) => {
  const context = canvas.getContext('2d')!
  context.save()
  context.globalCompositeOperation = 'source-over'
  context.beginPath()
  // A lumpy outline, the same each time for any one point.
  for (let i = 0; i <= 14; i++) {
    const angle = (i / 14) * 2 * Math.PI
    const reach = radius * (0.88 + 0.12 * Math.sin(3 * angle + x) + 0.06 * Math.sin(5 * angle + y))
    context.lineTo(x + reach * Math.cos(angle), y + reach * Math.sin(angle))
  }
  context.clip()
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.drawImage(source, 0, 0)
  context.restore()
}
