# 3D models wanted

Moving parts for four controls: the Gearstick, the Automatic, the Toggle and the
guarded Big Red Switch. Plates, lettering, gates and touch handling stay as the
SVG drawings they are now, and the models are laid over them by the stage
(`src/gfx/stage.ts`).

## For every model

- **Format:** binary glTF (`.glb`), in `src/game/models/`. No Draco or meshopt
  compression, which would need a decoder.
- **Units:** one Blender unit is one unit of the control's drawing. The knob of a
  gear stick is 26 units across.
- **Axes:** as seen in Blender's front view, +X is right, +Z is up, and −Y comes
  out of the panel towards the player. Export with "+Y Up" ticked (the default).
- **Transforms:** apply them all, then give each moving part its origin at its
  pivot.
- **Nothing behind the panel.** The models are drawn over the page, so anything
  behind the face still shows, and nothing can be recessed into it.
- **No cameras, lights or animations.** The stage lights everything, and code
  moves the parts.
- **Materials:** Principled BSDF with base colour, metallic and roughness, which
  is what survives export. Metals have an environment to reflect. Avoid textures
  where a material will do, and keep any to 256 × 256.
- **Budget:** 2,000 triangles and 100 kB a file or thereabouts. Phones are
  drawing these, and the battery's already busy.

Colours, to match the drawings: bakelite `#2b2a28`, chrome `#b9bdbb`, steel
`#a0a5a6`, guard red `#b81f14`, hazard yellow `#f2b90f` on `#1a1813`.

## `shift-stick.glb`: both gear shifters

The foot slides along the gate, and the stick leans from it to the knob.

| Node | Shape | Origin |
| --- | --- | --- |
| `collar` | Boot or ferrule where the stick leaves the gate, about 16 × 11, no more than 4 deep | Its centre, on the panel |
| `rod` | Chrome shaft, about 5 across and 30 long, pointing straight out (−Y) | Its foot |
| `knob` | Bakelite ball, 26 across | Its centre |
| `cap_gears` | Child of `knob`: the white H pattern on its face | |
| `cap_auto` | Child of `knob`: a red button on its face, 8 across | |

Code shows one cap or the other, puts the knob about 25 units up from the foot
and 30 out, and aims and stretches the rod to reach it.

## `toggle.glb`: the Toggle, and inside the Big Red Switch

The origin of the file is the lever's pivot.

| Node | Shape | Origin |
| --- | --- | --- |
| `nut` | Chrome hexagonal nut, 40 across and 34 high, with a hole 20 across | The pivot, on the panel |
| `lever` | Bat handle, pointing straight out (−Y): 40 long, 10 wide at the pivot and 18 at the rounded tip | The pivot |

Code tips `lever` 48° up for on and down for off, about the X axis.

The lamp beside the switch can stay as it is. If it's modelled too, make it
`lamp.glb`, 19 across, with the glass as its own node, `bulb`, so that code can
light it.

## `guard.glb`: the Big Red Switch's cover

| Node | Shape | Origin |
| --- | --- | --- |
| `cover` | Red flip-up guard, 54 wide and 92 tall, with a hazard stripe near the bottom and a white up-arrow | The middle of its top edge |
| `hinge` | Steel pin and mounts, 60 wide and 6 high, which doesn't move | The same point |

The hinge is 46 units above the lever's pivot, and the cover is centred on it
from side to side. Closed, it has to clear the lever in the off position, so
leave at least 40 units of space inside. Code swings it about the X axis, bottom
edge towards the player, to about 100° open. Its sides are worth modelling, as
they're seen from a slight angle.

## Code still needed once they exist

- Load them with three.js's `GLTFLoader`, importing each with `?url` so that the
  build and the offline copy include it.
- Give each mounted control its own clone, as the stage disposes of what it
  removes.
- Call `changed()` on a part whenever it moves, and remove the SVG shapes that
  the models replace.
