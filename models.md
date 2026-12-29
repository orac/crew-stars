# Making 3D models for controls

A control's moving parts can be solid. Everything else (plates, lettering, shadows, touch handling) stays as an SVG drawing, and the stage (`src/gfx/stage.ts`) lays the parts over it.

The models are in `src/game/models/`, all made by `build.py` there. To add one:

1. Write a function in `build.py` that returns its parts, and list it at the bottom of the file.
2. Run the script from Blender's Python console. It works in a scene of its own, writes the `.glb` files beside itself, and prints how big they came out. Bevelled shapes come out slightly different every time, so before committing, discard any files that you didn't mean to change.

   ```python
   import runpy; runpy.run_path(r'C:\path\to\src\game\models\build.py')
   ```

   It needs no window, so this does the same:

   ```sh
   blender --background --factory-startup --python src/game/models/build.py
   ```

3. List the new file in `src/gfx/models.ts`, importing it with `?url` so that the build and the offline copy include it.
4. Place its parts in the control's `mount`.

## The model

- **Units:** one Blender unit is one unit of the control's SVG `viewBox`.
- **Axes:** as seen in Blender's front view, +X is right, +Z is up, and −Y comes out of the panel towards the player.
- **Parts:** one object for each thing that moves separately, named for the code to find. Its origin is its pivot, and it has no transforms of its own.
- **Depth:** nothing can be recessed into the panel, as models are drawn over the page and anything behind its face still shows. A dark disc just above the face makes a convincing hole, and hides whatever's behind it. For something that sticks through a slot, start the model at the face, and draw the rest in the SVG with the slot as its mask, as `stick.ts` does.
- **Clearance:** check moving parts at both ends of their travel. A lever pivoting inside a nut needs the nut's mouth splayed.
- **Markings:** thin shapes about 0.15 above the surface, or they'll flicker into it.
- **Materials:** `build.py` has a set to share, in colours that match the gradients in `index.html`. Only base colour, metallic and roughness are sure to survive export. The surroundings that metal reflects are bright, so large painted areas need a roughness of 0.6 or more to keep their colour. Metal facing the player should be slightly domed, as a flat face bounces the lamp straight at them.
- **Textures:** avoid them where a material will do, and keep any to 256 × 256. The script doesn't export texture coordinates, so it would have to start.
- **Format:** binary glTF, without Draco or meshopt compression, which would need a decoder. Leave out cameras, lights and animations: the stage lights everything, and code moves the parts.
- **Budget:** about 2,000 triangles and 100 kB a file. Phones are drawing these, and the battery's already busy.

## The code

`stage.place(svg)` returns what a control needs:

- `part(model, name)` adds a part. It can be moved straight away, and appears once its file has loaded. A third argument attaches it to another part, and a fourth is a material to use instead of the model's, for one that changes colour or lights up. Even an object that has a parent in Blender must be asked for by name.
- `at(x, y, z)` turns a point in the drawing into a position for a part. In code, y is up and z is out of the panel.
- `changed()` has the stage redraw, and must be called after moving anything.

## How it looks on the panel

- **Depth becomes height** when a part swings out to face the player. Something deep can end up covering the control's name, or its neighbour. As nobody can see how long a thing is when it points straight at them, code can shrink it on the way.
- **Tipping** something up the panel by 30 degrees or so shows its side, if that's what makes it recognisable. Circles round it become ellipses, which dragging and demonstrations have to allow for.
- **Perspective** is slight, but shifts whatever stands far out of the panel, away from the middle of the screen. Try a control in the top and bottom rows, and in its drill, where it's biggest.
- **Shadows** are drawn in the SVG. The light comes from the upper left, so a shadow falls about 0.4 units right and 0.6 down for each unit that a thing stands out.
