// Fragment shaders painted onto canvases in the page, so that each effect is
// stacked and scrolled like anything else. One hidden WebGL context draws them
// all in turn, as phones only allow a few.
import {
  Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector2, WebGLRenderer,
  type IUniform
} from 'three'
import {tilt} from '../motion.ts'

export type SurfaceOptions = {
  /**
   * GLSL. It has `vUv`, from (0, 0) at bottom left to (1, 1), and the uniforms
   * below besides any of its own. Its colour must be premultiplied by its alpha.
   */
  fragment: string
  uniforms?: Record<string, IUniform>
  /** Redraw every frame. Otherwise only on `changed`, resizing, or tilting. */
  animate?: boolean
  /** The most device pixels to each CSS one, for what's soft enough to do with fewer. */
  sharpness?: number
  /** Called before a redraw, to do what's only worth doing once a frame. */
  prepare?: () => void
}

export type Surface = {
  /** `uResolution` is in device pixels, `uTime` in seconds, `uTilt` as in motion.ts. */
  uniforms: Record<string, IUniform>
  changed: () => void
  animate: (on: boolean) => void
  dispose: () => void
}

type Painting = {
  canvas: HTMLCanvasElement
  material: ShaderMaterial
  animate: boolean
  dirty: boolean
  sharpness: number
  prepare?: () => void
  /** How it was tilted, and when, last time it was drawn. */
  drawn: {x: number; y: number; time: number}
}

const VERTEX = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

/** Beyond this, the extra pixels cost more than they show. */
const SHARPEST = 2
/**
 * A hand is never quite still, so a redraw for tilting alone waits for a change
 * that would show, and then no more than 30 times a second.
 */
const [TILT_STEP, TILT_MS] = [0.025, 1000 / 30]

const paintings = new Set<Painting>()
const scene = new Scene()
const camera = new OrthographicCamera()
const quad = new Mesh(new PlaneGeometry(2, 2))
quad.frustumCulled = false
scene.add(quad)
let renderer: WebGLRenderer | null = null
let frame = 0

const paint = (painting: Painting, time: number) => {
  const {canvas, material} = painting
  const scale = Math.min(painting.sharpness, devicePixelRatio)
  const [width, height] = [Math.round(canvas.clientWidth * scale), Math.round(canvas.clientHeight * scale)]
  if (!width || !height) return
  const {drawn} = painting
  const tilted = time - drawn.time >= TILT_MS && Math.hypot(tilt.x - drawn.x, tilt.y - drawn.y) >= TILT_STEP
  const resized = canvas.width !== width || canvas.height !== height
  if (!painting.animate && !painting.dirty && !resized && !tilted) return
  if (resized) Object.assign(canvas, {width, height})
  painting.dirty = false
  painting.drawn = {x: tilt.x, y: tilt.y, time}
  painting.prepare?.()

  renderer ??= new WebGLRenderer({alpha: true, premultipliedAlpha: true})
  const gl = renderer.domElement
  if (gl.width < width || gl.height < height) {
    renderer.setSize(Math.max(gl.width, width), Math.max(gl.height, height), false)
  }
  material.uniforms.uResolution.value.set(width, height)
  material.uniforms.uTilt.value.set(tilt.x, tilt.y)
  material.uniforms.uTime.value = time / 1000
  quad.material = material
  renderer.setViewport(0, 0, width, height)
  renderer.render(scene, camera)
  const context = canvas.getContext('2d')!
  context.clearRect(0, 0, width, height)
  // WebGL counts up from the bottom.
  context.drawImage(gl, 0, gl.height - height, width, height, 0, 0, width, height)
}

const drop = (painting: Painting) => {
  if (paintings.delete(painting)) painting.material.dispose()
}

const tick = (time: number) => {
  for (const painting of paintings) {
    // Taken off the page, or never put on it, it's finished with.
    if (painting.canvas.isConnected) paint(painting, time)
    else drop(painting)
  }
  frame = paintings.size ? requestAnimationFrame(tick) : 0
}

/**
 * Has `canvas` painted by a shader for as long as it's on the page, which it has
 * to be by the next frame.
 */
export const createSurface = (canvas: HTMLCanvasElement, options: SurfaceOptions): Surface => {
  const uniforms: Record<string, IUniform> = {
    uResolution: {value: new Vector2()},
    uTilt: {value: new Vector2()},
    uTime: {value: 0},
    ...options.uniforms
  }
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: VERTEX,
    fragmentShader: `uniform vec2 uResolution;\nuniform vec2 uTilt;\nuniform float uTime;\nvarying vec2 vUv;\n${options.fragment}`,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    premultipliedAlpha: true
  })
  const painting: Painting = {
    canvas, material, animate: !!options.animate, dirty: true,
    sharpness: options.sharpness ?? SHARPEST, prepare: options.prepare, drawn: {x: 0, y: 0, time: 0}
  }
  paintings.add(painting)
  frame ||= requestAnimationFrame(tick)
  return {
    uniforms,
    changed: () => void (painting.dirty = true),
    animate: on => void (painting.animate = on),
    dispose: () => drop(painting)
  }
}
