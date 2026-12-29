// The solid parts of controls, made in Blender. models.md says how to add more.
import {Mesh, type Material, type Object3D} from 'three'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import bilgePump from '../game/models/bilge-pump.glb?url'
import guard from '../game/models/guard.glb?url'
import isolator from '../game/models/isolator.glb?url'
import neon from '../game/models/neon.glb?url'
import shiftStick from '../game/models/shift-stick.glb?url'
import throwLever from '../game/models/throw-lever.glb?url'
import toggle from '../game/models/toggle.glb?url'
import winch from '../game/models/winch.glb?url'

const FILES = {'bilge-pump': bilgePump, guard, isolator, neon, 'shift-stick': shiftStick, 'throw-lever': throwLever, toggle, winch}

export type Model = keyof typeof FILES

/** Every node by name, each apart from the rest, even those that were inside another. */
type Nodes = Map<string, Object3D>

const loader = new GLTFLoader()
const loading = new Map<Model, Promise<Nodes>>()

const load = async (model: Model): Promise<Nodes> => {
  const {scene, parser} = await loader.loadAsync(FILES[model])
  const names = (parser.json.nodes as {name: string}[]).map(({name}) => name)
  const nodes = new Map(names.map(name => [name, scene.getObjectByName(name)!]))
  for (const node of nodes.values()) node.removeFromParent()
  return nodes
}

const get = (model: Model) => {
  let nodes = loading.get(model)
  if (!nodes) {
    nodes = load(model)
    loading.set(model, nodes)
    // It's worth another try the next time it's wanted.
    nodes.catch(() => loading.delete(model))
  }
  return nodes
}

/** A copy of one node, sharing nothing, so that it can be disposed of. */
export const copyNode = async (model: Model, name: string) => {
  const node = (await get(model)).get(name)
  if (!node) throw new Error(`There’s no ${name} in ${model}.glb`)
  const copy = node.clone()
  copy.traverse(object => {
    if (!(object instanceof Mesh)) return
    object.geometry = object.geometry.clone()
    object.material = (object.material as Material).clone()
  })
  return copy
}

// So that they're here before anybody dives.
for (const model of Object.keys(FILES) as Model[]) void get(model)
