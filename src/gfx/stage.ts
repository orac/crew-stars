// Where controls put their 3D parts. There's one scene, seen by one camera
// facing the whole screen, so that everything shares a point of view. Each part
// follows the drawing it was placed over, wherever that goes.
import {
  DirectionalLight, Group, HemisphereLight, Mesh, PerspectiveCamera, PMREMGenerator, Scene,
  Vector3, WebGLRenderer, type Material, type Object3D
} from 'three'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {tilt} from '../motion.ts'
import {copyNode, type Model} from './models.ts'

export type Placement = {
  /**
   * For the control's meshes. Its origin is the middle of the drawing, and its
   * units are the drawing's, but with y up and z towards the player.
   */
  group: Group
  /**
   * Adds the named part of a model, to `group` unless it goes on another part.
   * It can be moved straight away, though there's nothing to see until the model
   * has loaded. It's made of `material`, if it's given one, or else what it was
   * in Blender.
   */
  part: (model: Model, name: string, parent?: Object3D, material?: Material) => Object3D
  /** Where a point of the drawing is in `group`. */
  at: (x: number, y: number, z?: number) => Vector3
  /** To be called after changing anything in `group`, or it won't be redrawn. */
  changed: () => void
}

export type Stage = {
  /**
   * Puts parts over `svg`, which needs a viewBox, until it's taken off the page.
   * It has to be on the page by the next frame.
   */
  place: (svg: SVGSVGElement) => Placement
}

type Part = {svg: SVGSVGElement; group: Group; size: {width: number; height: number}}

/** The camera's distance, in screen heights: far enough that nothing looks bent. */
const DISTANCE = 2.5

/** How far round CSS has turned something, clockwise, in radians. */
const turnOf = (element: Element | null, root: Element) => {
  let turn = 0
  for (; element && element !== root; element = element.parentElement) {
    const {transform} = getComputedStyle(element)
    if (transform === 'none') continue
    const {a, b} = new DOMMatrix(transform)
    turn += Math.atan2(b, a)
  }
  return turn
}

const dispose = (group: Group) =>
  group.traverse(object => {
    if (!(object instanceof Mesh)) return
    object.geometry.dispose()
    for (const material of [object.material].flat() as Material[]) material.dispose()
  })

/** `root` is the game's view, whose canvas goes over its controls. */
export const createStage = (root: HTMLElement) => {
  const canvas = document.createElement('canvas')
  canvas.className = 'stage'
  canvas.setAttribute('aria-hidden', 'true')
  const scene = new Scene()
  const camera = new PerspectiveCamera()
  const sky = new HemisphereLight(0xdfeeff, 0x2a2418, 0.2)
  const lamp = new DirectionalLight(0xfff2d8, 1.2)
  scene.add(sky, lamp)

  const parts = new Set<Part>()
  /** Only once there's something to show. */
  let renderer: WebGLRenderer | null = null
  let frame = 0
  let dirty = true
  let shown = ''

  const start = () => {
    const made = new WebGLRenderer({canvas, alpha: true, antialias: true})
    made.setPixelRatio(Math.min(2, devicePixelRatio))
    // For metal to have something to reflect.
    const generator = new PMREMGenerator(made)
    scene.environment = generator.fromScene(new RoomEnvironment(), 0.04).texture
    scene.environmentIntensity = 0.55
    generator.dispose()
    return made
  }

  /** Puts a part where its drawing now is, and says where that was. */
  const follow = ({svg, group, size}: Part, origin: DOMRect, overlay: HTMLElement | null) => {
    const covered = overlay && !overlay.hidden && !overlay.contains(svg)
    const box = svg.getBoundingClientRect()
    group.visible = !covered && box.width > 0 &&
      (svg.checkVisibility?.({opacityProperty: true, visibilityProperty: true}) ?? true)
    if (!group.visible) return ''
    const turn = root.classList.contains('doomed') ? turnOf(svg, root) : 0
    // A turned thing's box is bigger than it is, so go by how big it was before.
    if (!turn) Object.assign(size, {width: box.width, height: box.height})
    const view = svg.viewBox.baseVal
    const scale = Math.min(size.width / view.width, size.height / view.height)
    group.position.set(box.left + box.width / 2 - origin.left, origin.top - box.top - box.height / 2, 0)
    group.scale.setScalar(scale)
    group.rotation.z = -turn
    return `${group.position.x} ${group.position.y} ${scale} ${turn}`
  }

  const tick = () => {
    const overlay = root.querySelector<HTMLElement>(':scope > .overlay')
    // Not simply the window: jolts move it, and wreckage flying off the page stretches `innerWidth`.
    const origin = canvas.getBoundingClientRect()
    let places = ''
    for (const part of parts) {
      if (!part.svg.isConnected) {
        scene.remove(part.group)
        dispose(part.group)
        parts.delete(part)
        dirty = true
      } else places += `${follow(part, origin, overlay)};`
    }
    const {clientWidth: width, clientHeight: height} = canvas
    const now = `${places}${width} ${height} ${tilt.x.toFixed(3)} ${tilt.y.toFixed(3)}`
    if (dirty || now !== shown) {
      dirty = false
      shown = now
      renderer ??= start()
      renderer.setSize(width, height, false)
      const distance = height * DISTANCE
      camera.fov = (2 * Math.atan(height / 2 / distance) * 180) / Math.PI
      camera.aspect = width / height
      camera.near = distance / 10
      camera.far = distance * 2
      camera.position.set(width / 2, -height / 2, distance)
      camera.updateProjectionMatrix()
      // The lamp stays where it is in the room, so it seems to move as the phone does.
      lamp.position.set(-0.4 - tilt.x, 0.6 - tilt.y, 1)
      renderer.render(scene, camera)
    }
    // With the last one gone, that was the render that cleared it away.
    frame = parts.size ? requestAnimationFrame(tick) : 0
  }

  const stage: Stage = {
    place(svg) {
      const group = new Group()
      const part = {svg, group, size: {width: 0, height: 0}}
      parts.add(part)
      scene.add(group)
      dirty = true
      frame ||= requestAnimationFrame(tick)
      return {
        group,
        part(model, name, parent = group, material) {
          const holder = new Group()
          parent.add(holder)
          void copyNode(model, name).then(node => {
            if (material) {
              node.traverse(object => {
                if (object instanceof Mesh) object.material = material
              })
            }
            holder.add(node)
            dirty = true
          })
          return holder
        },
        at(x, y, z = 0) {
          const view = svg.viewBox.baseVal
          return new Vector3(x - view.x - view.width / 2, view.y + view.height / 2 - y, z)
        },
        changed: () => void (dirty = true)
      }
    }
  }

  return {
    ...stage,
    canvas,
    destroy() {
      cancelAnimationFrame(frame)
      parts.forEach(({group}) => dispose(group))
      parts.clear()
      scene.environment?.dispose()
      renderer?.dispose()
      renderer?.forceContextLoss()
      canvas.remove()
    }
  }
}
