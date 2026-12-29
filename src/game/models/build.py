# Makes the .glb files beside this one. models.md is a guide to adding more. To run it in Blender:
#   import runpy; runpy.run_path(r'<path to this file>')
# It works in a scene of its own, and leaves any others alone.
#
# Shapes are given in the controls' own terms: x to the right, z up, and `out` of the panel towards the player, which is Blender's -Y.
from math import copysign, cos, hypot, pi, radians, sin, sqrt, tan
from pathlib import Path

import bmesh
import bpy

HERE = Path(__file__).parent
SCENE = 'Crew Stars'


def fresh_scene():
    scene = bpy.data.scenes.get(SCENE) or bpy.data.scenes.new(SCENE)
    for thing in list(scene.collection.all_objects):
        mesh = thing.data
        bpy.data.objects.remove(thing)
        if mesh and not mesh.users:
            bpy.data.meshes.remove(mesh)
    bpy.context.window.scene = scene
    return scene


def material(name, colour, metallic, roughness):
    name = f'crew {name}'
    made = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    made.use_nodes = True
    shader = next(node for node in made.node_tree.nodes if node.type == 'BSDF_PRINCIPLED')
    channels = [int(colour[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    linear = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels]
    shader.inputs['Base Color'].default_value = (*linear, 1)
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    made.diffuse_color = (*linear, 1)
    return made


SCENE_MADE = fresh_scene()
BAKELITE = material('bakelite', '2b2a28', 0, 0.28)
RUBBER = material('rubber', '1b1b1a', 0, 0.8)
CHROME = material('chrome', 'b9bdbb', 1, 0.16)
STEEL = material('steel', 'a0a5a6', 1, 0.38)
BRASS = material('brass', 'c4933c', 1, 0.3)
GUARD = material('guard red', 'b81f14', 0, 0.6)
BUTTON = material('button red', 'd42d1b', 0, 0.3)
NEON = material('neon', 'e07a10', 0, 0.25)
WHITE = material('white', 'f4f4ee', 0, 0.8)
YELLOW = material('hazard yellow', 'f2b90f', 0, 0.8)
BLACK = material('hazard black', '1a1813', 0, 0.8)


class Shape:
    """Gathers faces into a mesh, each in one material."""

    def __init__(self):
        self.points, self.faces, self.materials, self.used = [], [], [], []

    def face(self, corners, paint):
        if paint not in self.materials:
            self.materials.append(paint)
        first = len(self.points)
        self.points += [(x, -out, z) for x, z, out in corners]
        self.faces.append(range(first, first + len(corners)))
        self.used.append(self.materials.index(paint))

    def skin(self, rings, paint):
        """Joins each ring of points to the next. With the rings going away from you, their points have to go clockwise."""
        for near, far in zip(rings, rings[1:]):
            for step in range(len(near)):
                after = (step + 1) % len(near)
                corners = [near[step], near[after], far[after], far[step]]
                # A ring can close to a point, which leaves triangles.
                self.face([c for i, c in enumerate(corners) if hypot(*(p - q for p, q in zip(c, corners[i - 1]))) > 1e-6], paint)

    def loft(self, sections, paint, segments, squareness):
        """
        Something long, pointing up, whose section changes along it. Each is (z, width, how far out its back is, and its front). A `squareness` of 2 makes them ellipses, and more squares them off.
        """
        def bend(value):
            return copysign(abs(value) ** (2 / squareness), value)
        angles = [-2 * pi * step / segments for step in range(segments)]
        self.skin([
            [(width / 2 * bend(cos(a)), z, (back + front) / 2 + (front - back) / 2 * bend(sin(a))) for a in angles]
            for z, width, back, front in sections
        ], paint)

    def lathe(self, profile, paint, segments, squash=1, along='out'):
        """
        Turns a profile of (radius, distance along the axis) about the axis. It has to run so that the outside is on the right-hand side of someone walking along it with the axis on their left. Either number can depend on the angle.
        """
        def point(ring, step):
            angle = 2 * pi * step / segments
            radius, far = ring(angle) if callable(ring) else ring
            a, b = radius * cos(angle), radius * sin(angle) * squash
            return (a, b, far) if along == 'out' else (far, a, b)
        self.skin([[point(ring, step) for step in range(segments)] for ring in profile], paint)

    def polygon(self, corners, paint, height):
        """Something flat, facing the player, with its corners in anticlockwise order. `height` is how far out each point is."""
        self.face([(x, z, height(x, z)) for x, z in corners], paint)

    def stroke(self, start, end, width, paint, height, pieces=1):
        """A line with rounded ends, following the surface below."""
        (x, z), (dx, dz) = start, (end[0] - start[0], end[1] - start[1])
        length = hypot(dx, dz)
        ux, uz = dx / length, dz / length
        half = width / 2
        at = lambda along, across: (x + ux * along - uz * across, z + uz * along + ux * across)
        for i in range(pieces):
            a, b = length * i / pieces, length * (i + 1) / pieces
            self.polygon([at(a, -half), at(b, -half), at(b, half), at(a, half)], paint, height)
        curve = [(half * sin(pi * i / 6), -half * cos(pi * i / 6)) for i in range(7)]
        self.polygon([at(length + along, across) for along, across in curve], paint, height)
        self.polygon([at(-along, -across) for along, across in curve], paint, height)

    def box(self, low, high, paint):
        (x0, z0, o0), (x1, z1, o1) = low, high
        for corners in (
            [(x0, z0, o1), (x1, z0, o1), (x1, z1, o1), (x0, z1, o1)],
            [(x1, z0, o0), (x0, z0, o0), (x0, z1, o0), (x1, z1, o0)],
            [(x1, z0, o1), (x1, z0, o0), (x1, z1, o0), (x1, z1, o1)],
            [(x0, z0, o0), (x0, z0, o1), (x0, z1, o1), (x0, z1, o0)],
            [(x0, z1, o1), (x1, z1, o1), (x1, z1, o0), (x0, z1, o0)],
            [(x0, z0, o0), (x1, z0, o0), (x1, z0, o1), (x0, z0, o1)],
        ):
            self.face(corners, paint)

    def tube(self, path, paint, segments, out):
        """Something round that bends, but only in the plane of the panel, with its middle `out` from it. The path is of (x, z, radius)."""
        def ring(i):
            (x0, z0, _), (x1, z1, _) = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
            length = hypot(x1 - x0, z1 - z0)
            across, along = (z1 - z0) / length, (x1 - x0) / length
            x, z, radius = path[i]
            angles = [-2 * pi * step / segments for step in range(segments)]
            return [(x + across * radius * cos(a), z - along * radius * cos(a), out + radius * sin(a)) for a in angles]
        self.skin([ring(i) for i in range(len(path))], paint)

    def plate(self, corners, paint, back, front, chamfer=0.8):
        """Cut from sheet, facing the player. Its corners are in anticlockwise order, and it can't have any that go inwards."""
        middle = [sum(values) / len(corners) for values in zip(*corners)]
        def inset(corner):
            reach = [c - m for c, m in zip(corner, middle)]
            return [m + r * (1 - chamfer / hypot(*reach)) for m, r in zip(middle, reach)]
        inner = [inset(corner) for corner in corners]
        self.face([(x, z, front) for x, z in inner], paint)
        self.face([(x, z, back) for x, z in reversed(corners)], paint)
        for i, (x0, z0) in enumerate(corners):
            j = (i + 1) % len(corners)
            x1, z1 = corners[j]
            shoulder = front - chamfer
            self.face([(x0, z0, shoulder), (x0, z0, back), (x1, z1, back), (x1, z1, shoulder)], paint)
            self.face([(*inner[i], front), (x0, z0, shoulder), (x1, z1, shoulder), (*inner[j], front)], paint)

    def make(self, name, parent=None, crease=35, refine=None):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(self.points, [], [list(face) for face in self.faces])
        for paint in self.materials:
            mesh.materials.append(paint)
        mesh.polygons.foreach_set('material_index', self.used)
        shape = bmesh.new()
        shape.from_mesh(mesh)
        bmesh.ops.remove_doubles(shape, verts=shape.verts, dist=1e-4)
        if refine:
            refine(shape)
        shape.to_mesh(mesh)
        shape.free()
        mesh.shade_smooth()
        mesh.set_sharp_from_angle(angle=radians(crease))
        made = bpy.data.objects.new(name, mesh)
        SCENE_MADE.collection.objects.link(made)
        made.parent = parent
        return made


def export(name, *things):
    bpy.context.view_layer.update()
    for thing in SCENE_MADE.objects:
        thing.select_set(thing in things)
    file = HERE / f'{name}.glb'
    bpy.ops.export_scene.gltf(
        filepath=str(file), export_format='GLB', use_selection=True, use_active_scene=True, export_yup=True,
        export_texcoords=False, export_animations=False, export_cameras=False, export_lights=False
    )
    triangles = sum(len(face.vertices) - 2 for thing in things for face in thing.data.polygons)
    print(f'{file.name}: {triangles} triangles, {file.stat().st_size / 1000:.0f} kB')
    for thing in things:
        spans = [(min(v.co[i] for v in thing.data.vertices), max(v.co[i] for v in thing.data.vertices)) for i in range(3)]
        print('  ', thing.name, ' '.join(f'{axis} {low:.1f}..{high:.1f}' for axis, (low, high) in zip('xyz', spans)))
        # Blender would number another model's part if it were called the same.
        thing.name = f'{name} {thing.name}'


def shift_stick():
    # Code stretches this, so nothing on it can mind. It starts a little way behind the panel, where the drawing takes over.
    rod = Shape()
    rod.lathe([(2.8, -3), (2.3, 40)], CHROME, 20)

    RADIUS = 12
    knob = Shape()
    knob.lathe([(2.4, -22), (3.8, -21.4), (4.4, -20), (4.4, -15), (6.2, -13), (6.2, -9)], CHROME, 24)
    knob.lathe([(RADIUS * sin(pi * i / 16), -RADIUS * cos(pi * i / 16)) for i in range(17)], BAKELITE, 32)

    button = Shape()
    base = sqrt(RADIUS ** 2 - 16) - 0.2
    button.lathe([(4, base), (4, base + 1.2), (3.6, base + 1.7), (2.4, base + 2.1), (0, base + 2.3)], BUTTON, 24)

    made = knob.make('knob')
    return [rod.make('rod'), made, button.make('button', made, crease=50)]


def toggle():
    FLAT = 20 * cos(pi / 6)
    THICK = 4.5

    def side(chamfered):
        def ring(angle):
            radius = FLAT / cos(angle % (pi / 3) - pi / 6)
            # As if it had been turned on a lathe, which leaves an arc on each side.
            return radius, THICK - (radius - 16.5) * tan(pi / 6) if chamfered else 0
        return ring

    nut = Shape()
    # The mouth is splayed, or the lever would cut through it.
    nut.lathe([side(False), side(True), (16.5, THICK), (13.5, THICK), (10, 2), (10, 0.1)], CHROME, 48)
    # The inside is dark, and hides the back of the lever.
    nut.lathe([(10, 0.1), (0, 0.1)], RUBBER, 48)

    lever = Shape()
    lever.lathe([(5 * cos(a), 5 * sin(a)) for a in (-pi / 2, -pi / 3, -pi / 6)] + [(5, 0), (5, 11), (5.4, 15), (6.4, 20), (7.8, 25.5)], STEEL, 24)
    lever.lathe([(7.8, 25.5), (8.7, 29)] + [(9 * cos(pi * i / 14), 31 + 9 * sin(pi * i / 14)) for i in range(8)], CHROME, 24)
    return [nut.make('nut', crease=22), lever.make('lever')]


def neon():
    """A car's illuminated switch, all moulded plastic. Code colours the lever and lights it up."""
    KNURLS, THICK = 30, 7
    nut = Shape()
    knurled = lambda radius, out: lambda angle: (radius - (0.9 if round(angle / (2 * pi) * KNURLS * 2) % 2 else 0), out)
    nut.lathe([knurled(18.5, 0), knurled(18.5, THICK - 1.6), (16.4, THICK), (13, THICK), (10.6, 2.5), (10.6, 0.1)], RUBBER, KNURLS * 2)
    nut.lathe([(10.6, 0.1), (0, 0.1)], RUBBER, KNURLS * 2)

    # A loft can only point up, so it's made like that and tipped over. The same on both sides, as either can face the player.
    lever = Shape()
    def section(along, width, thickness):
        return (along, width, -thickness / 2, thickness / 2)
    RIDGES, FIRST, APART = 7, 26.5, 2.2
    ridged = []
    for i in range(RIDGES):
        along = FIRST + i * APART
        width, thickness = 20 + 0.45 * i, 5.8 - 0.22 * i
        ridged += [section(along, width, thickness), section(along + 0.6, width + 0.4, thickness + 1.5), section(along + 1.2, width + 0.4, thickness + 1.5), section(along + 1.8, width, thickness)]
    lever.loft([
        section(-4, 0, 0), section(-4, 9, 9), section(3, 10.6, 10), section(9, 11.4, 9.6), section(15, 14, 8.6), section(20, 17, 8.4),
        # The lip that a thumb catches on.
        section(23.6, 18.8, 9), section(24.8, 19.4, 8.2), section(25.4, 19.7, 6.2),
        *ridged,
        section(42, 23.2, 5.4), section(44.6, 22.6, 5), section(46.2, 20, 4), section(47, 15, 2.4), section(47.2, 0, 0)
    ], NEON, 20, squareness=3)
    lever.points = [(x, -z, y) for x, y, z in lever.points]
    return [nut.make('nut'), lever.make('lever')]


def guard():
    WIDTH, HEIGHT, DEPTH, WALL = 54, 92, 42, 1.6
    half = WIDTH / 2
    # From the side, as (down, out). It's shallower by the hinge.
    outline = [(0, 0), (0, 10), (15, DEPTH), (HEIGHT, DEPTH), (HEIGHT, 0)]
    cover = Shape()
    for (down, out), (further, outer) in zip(outline, outline[1:]):
        cover.face([(half, -down, out), (-half, -down, out), (-half, -further, outer), (half, -further, outer)], GUARD)
    cover.face([(half, -down, out) for down, out in outline], GUARD)
    cover.face([(-half, -down, out) for down, out in reversed(outline)], GUARD)

    def moulded(shape):
        """Rounds the corners, and gives it thickness, inwards from there."""
        bmesh.ops.recalc_face_normals(shape, faces=shape.faces)
        front = min(shape.faces, key=lambda face: face.calc_center_median().y)
        if front.normal.y > 0:
            bmesh.ops.reverse_faces(shape, faces=shape.faces)
        corners = [edge for edge in shape.edges if not edge.is_boundary]
        bmesh.ops.bevel(shape, geom=corners, offset=3, segments=3, profile=0.5, affect='EDGES', clamp_overlap=True)
        bmesh.ops.solidify(shape, geom=shape.faces[:], thickness=WALL)

    made = cover.make('cover', refine=moulded)

    # The markings are apart from the moulding until it's done.
    marks = Shape()
    face = lambda lift: lambda x, z: DEPTH + lift
    left, right, bottom, top = -22, 22, -86, -66
    marks.polygon([(left, bottom), (right, bottom), (right, top), (left, top)], YELLOW, face(0.12))
    # Six units of each colour, at 45 degrees.
    step = 6 * sqrt(2)
    start = left - (top - bottom)
    while start < right:
        stripe = [(start, bottom), (start + step, bottom), (start + step + top - bottom, top), (start + top - bottom, top)]
        for edge, inside in ((left, 1), (right, -1)):
            kept = []
            for (x0, z0), (x1, z1) in zip(stripe, stripe[1:] + stripe[:1]):
                if (x0 - edge) * inside >= 0:
                    kept.append((x0, z0))
                if (x0 - edge) * (x1 - edge) < 0:
                    kept.append((edge, z0 + (z1 - z0) * (edge - x0) / (x1 - x0)))
            stripe = kept
        if len(stripe) > 2:
            marks.polygon(stripe, BLACK, face(0.24))
        start += 2 * step
    for a, b in (((0, -56), (0, -25)), ((-11, -36), (0, -24)), ((11, -36), (0, -24))):
        marks.stroke(a, b, 6, WHITE, face(0.12))
    painted = marks.make('marks')
    with bpy.context.temp_override(active_object=made, object=made, selected_objects=[made, painted], selected_editable_objects=[made, painted]):
        bpy.ops.object.join()

    hinge = Shape()
    # A barrel in five pieces, then the mounts that hold its ends to the panel.
    barrel = [(0, -30)]
    for low, high in ((-30, -26.5), (-26.5, -9), (-9, 9), (9, 26.5), (26.5, 30)):
        barrel += [(2.4, low), (3, low + 0.5), (3, high - 0.5), (2.4, high)]
    hinge.lathe(barrel + [(0, 30)], STEEL, 16, along='x')
    for low, high in ((-30, -27.3), (27.3, 30)):
        hinge.box((low, -3, -3), (high, 3, 0), STEEL)
    return [made, hinge.make('hinge')]


def isolator():
    """Points straight up, which is on."""
    handle = Shape()
    # The boss it turns on, which ends inside the arm.
    handle.lathe([(11, 0), (11, 1.5), (9.2, 3), (8.4, 6), (8.4, 15)], STEEL, 32)
    # Round over the boss, then narrowing to a blunt end that stands further out.
    BOSS = 10
    round_end = [(-BOSS * cos(a), 2 * BOSS * sin(a), 16.5 - 5.5 * sin(a), 16.5 + 6 * sin(a)) for a in (0, pi / 10, pi / 5, pi * 3 / 10, pi * 2 / 5, pi / 2)]
    grip = [(6, 19, 11.5, 22.7), (12, 16.4, 12.3, 23), (20, 14.2, 13.2, 23.4), (32, 12.8, 14, 24), (46, 12.2, 14.4, 24.7), (59, 12, 14.6, 25)]
    tip = [(60.4, 11.6, 14.9, 24.7), (61.5, 10, 15.6, 24), (62, 7, 17, 22.6), (62, 0, 19.8, 19.8)]
    # Any squarer, and its face is flat enough to bounce the lamp straight at the player.
    handle.loft(round_end + grip + tip, STEEL, 32, squareness=2.4)
    return [handle.make('handle')]


def throw_lever():
    """The arm points straight out, which is the middle. Everything's origin is the pivot, except the knob's."""
    HALF, RISE = 43, 14
    INSIDE, OUTSIDE = 6, 11.5
    # Each cheek is a slice off a big wheel.
    RADIUS = (HALF ** 2 + RISE ** 2) / (2 * RISE)
    rim = lambda z: sqrt(RADIUS ** 2 - z * z) - RADIUS + RISE
    # Where the arm crosses the rim when it's thrown, and in the middle.
    notches = (-22, 0, 22)
    edge = {z: rim(z) for z in (HALF * i / 10 for i in range(-10, 11)) if all(abs(z - notch) > 3 for notch in notches)}
    for notch in notches:
        edge |= {notch - 2.6: rim(notch - 2.6), notch: rim(notch) - 3, notch + 2.6: rim(notch + 2.6)}
    edge = sorted(edge.items())

    quadrant = Shape()
    quadrant.box((-INSIDE, -HALF, 0), (INSIDE, HALF, 0.1), RUBBER)
    for inside, outside, slope in ((-INSIDE, -OUTSIDE, 0.8), (INSIDE, OUTSIDE, -0.8)):
        for (z0, out0), (z1, out1) in zip(edge, edge[1:]):
            for near, far in (
                ((inside, 0, 0), (inside - slope, out0, out1)),
                ((inside - slope, out0, out1), (outside + slope, out0, out1)),
                ((outside + slope, out0, out1), (outside, 0, 0)),
            ):
                corners = [(near[0], z0, near[1]), (far[0], z0, far[1]), (far[0], z1, far[2]), (near[0], z1, near[2])]
                quadrant.face(corners if inside > 0 else corners[::-1], BRASS)

    # Code stretches this, so nothing on it can mind.
    arm = Shape()
    arm.lathe([(3.8, 0), (3.2, 30)], CHROME, 20)

    hub = Shape()
    hub.lathe([(0, -5.8), (6.5, -5.8), (6.5, 5.8), (0, 5.8)], RUBBER, 24, along='x')

    BALL = 15
    knob = Shape()
    knob.lathe([(4.4, -24), (5.2, -23.2), (5.2, -18), (6.6, -16.5), (6.6, -13)], CHROME, 24)
    knob.lathe([(BALL * sin(pi * i / 16), -BALL * cos(pi * i / 16)) for i in range(17)], BUTTON, 32)
    return [quadrant.make('quadrant'), hub.make('hub'), arm.make('arm'), knob.make('knob')]


def bilge_pump():
    """The handle points straight up, for code to turn. Its origin is its pivot, as is the body's; the rod's is the pin it hangs from."""
    # How far out the middle of everything is.
    MIDDLE = 13
    BARREL, BASE = 24, -72

    def column(shape, sections, paint, segments=24):
        shape.loft([(z, width, MIDDLE - depth / 2, MIDDLE + depth / 2) for z, width, depth in sections], paint, segments, 2)

    # The loft can only point straight up from the origin, so the barrel is made there and moved.
    barrel = Shape()
    column(barrel, [(BASE, 0, 0), (BASE, 41, 26), (BASE + 4.5, 41, 26), (BASE + 6, 39, 24.5), (BASE + 6, 29, 24)], STEEL)
    column(barrel, [(BASE + 6, 29, 24), (-54, 29, 24), (-53, 31.5, 26), (-50, 31.5, 26), (-49, 29, 24), (-27, 29, 24)], BRASS)
    column(barrel, [(-27, 29, 24), (-27, 35, 26), (-22, 35, 26), (-20.5, 32.5, 24), (-20.5, 13, 13), (-17, 13, 13), (-16, 11, 11), (-16, 0, 0)], STEEL)
    barrel.points = [(x + BARREL, y, z) for x, y, z in barrel.points]

    # Out of the side, and round to point down.
    X, Z, BEND, PIPE = -14, -41, 10, 6
    bend = [(X - BEND * sin(a), Z - BEND + BEND * cos(a), PIPE) for a in (pi / 2 * i / 6 for i in range(7))]
    barrel.tube([(BARREL - 9, Z, PIPE), (6, Z, PIPE), *bend], BRASS, 14, MIDDLE)
    mouth = Z - BEND
    barrel.tube([(X - BEND, mouth, r) if i == 0 else (X - BEND, mouth - d, r) for i, (d, r) in enumerate(((0, PIPE), (0.4, 7.6), (3.4, 7.6), (4, 6.8), (4.1, 0)))], STEEL, 14, MIDDLE)
    barrel.tube([(7.5, Z, 7.8), (10.5, Z, 7.8)], STEEL, 14, MIDDLE)

    # What the handle turns in, bolted together through it.
    round_top = [(6.5 * cos(radians(a)), 6.5 * sin(radians(a))) for a in range(-10, 201, 15)]
    for back, front in ((5.5, 9), (17, 20.5)):
        barrel.plate([(5, -26), (17, -26), *round_top], RUBBER, back, front)
    barrel.lathe([(4.2, 20.4), (4.2, 22), (3.4, 23), (0, 23.6)], CHROME, 6)

    handle = Shape()
    # Flat where it's bolted, and round where it's held.
    handle.loft([
        (-29, 0, 13, 13), (-29, 5, 11, 15), (-28, 7.5, 10, 16), (-20, 8, 10, 16), (-6, 9.5, 10, 16), (6, 9.5, 10, 16), (20, 7, 10, 16), (29, 6.5, 9.75, 16.25)
    ], STEEL, 16, squareness=3)
    handle.loft([
        (27, 0, 13, 13), (27, 8.5, 8.5, 17.5), (28, 11, 7.5, 18.5), (33, 10, 8, 18), (46, 11, 7.5, 18.5), (51, 11.5, 7.25, 18.75), (53, 10, 8, 18), (54.2, 6.5, 9.75, 16.25), (54.6, 0, 13, 13)
    ], GUARD, 18, squareness=2)

    rod = Shape()
    rod.loft([(-46, 6, MIDDLE - 3, MIDDLE + 3), (-9, 6, MIDDLE - 3, MIDDLE + 3)], CHROME, 12, 2)
    rod.loft([(-11, 0, 13, 13), (-11, 8, 8, 18), (-9.5, 10, 7, 19), (-5, 10, 7, 19), (-5, 0, 13, 13)], STEEL, 12, 3)
    # The fork's two prongs, either side of the handle, and the pin through them.
    for back, front in ((6.5, 9.5), (16.5, 19.5)):
        rod.plate([(-5, -7), (5, -7), *((5 * cos(radians(a)), 5 * sin(radians(a))) for a in range(0, 181, 20))], RUBBER, back, front)
    rod.lathe([(2.8, 19.4), (2.8, 20.6), (2, 21.2), (0, 21.5)], BRASS, 12)
    return [barrel.make('body'), handle.make('handle'), rod.make('rod')]


def winch():
    """As on a racing yacht. It stands on the panel and turns about `out`, for code to tip towards the player. The handle points straight up."""
    base = Shape()
    # The bottom is well behind the panel, for when it's tipped.
    base.lathe([(20.5, -17), (20.5, 0.8), (19.6, 1.6), (17, 1.6)], BAKELITE, 32)
    # The arm that lifts the tail out of the jaws, at about four o'clock.
    aside = radians(-28)
    base.plate([
        (along * cos(aside) - across * sin(aside), along * sin(aside) + across * cos(aside))
        for along, across in ((10, -4.5), (24.5, -2.6), (26, 0), (24.5, 2.6), (10, 4.5))
    ], BAKELITE, 37.2, 39.6)

    drum = Shape()
    ROPE, WAIST = 2.2, 16.3
    drum.lathe([(19.6, 1.6), (19.6, 3), (18, 4.6), (WAIST, 7), (WAIST, 24), (17.6, 27), (19, 28.4)], CHROME, 32)
    # Only the outside of each turn of rope, with a fleck that spirals round it.
    STEPS, SIDES = 36, 3
    for turn in range(4):
        middle = 8 + turn * 2 * ROPE
        def rope(step, side):
            angle, round_it = 2 * pi * step / STEPS, -pi / 2 + pi * side / SIDES
            radius = WAIST + ROPE + ROPE * cos(round_it)
            return radius * cos(angle), radius * sin(angle), middle + ROPE * sin(round_it)
        for step in range(STEPS):
            for side in range(SIDES):
                drum.face([rope(step, side), rope(step + 1, side), rope(step + 1, side + 1), rope(step, side + 1)], GUARD if (step + side * 2 + turn * 4) % 9 == 0 else WHITE)

    # The jaws that grip the tail: two discs, with a groove between. The top one is ribbed.
    drum.lathe([(19, 28.4), (21, 29), (21, 30), (18, 31)], STEEL, 32)
    drum.lathe([(18, 31), (18, 32)], RUBBER, 32)
    RIBS = 24
    ribbed = lambda radius, out: lambda angle: (radius, out + (0.9 if round(angle / (2 * pi) * RIBS * 2) % 2 else 0))
    drum.lathe([(18, 32), (21, 33), (21, 34), ribbed(20, 34.6), ribbed(13.5, 36)], STEEL, RIBS * 2)
    drum.lathe([(13.5, 35.8), (13.5, 37.6), (12.6, 38.3), (0, 38.8)], BAKELITE, 32)

    # The handle's boss drops into the socket in the top.
    ARM, UNDER, OVER = 36, 41, 46
    handle = Shape()
    handle.lathe([(6, 38), (6, 41), (8, 41.5), (8, 47), (7, 48), (3.4, 48.4), (3.4, 49.6), (2.6, 50.2), (0, 50.4)], CHROME, 16)
    handle.loft([
        (3, 0, 43.5, 43.5), (3, 11, UNDER, OVER), (12, 8, UNDER, OVER), (24, 6.4, UNDER, OVER), (ARM - 5, 7, UNDER, OVER),
        (ARM, 9.4, UNDER, OVER), (ARM + 3.4, 7.2, UNDER, OVER), (ARM + 4.7, 0, 43.5, 43.5)
    ], CHROME, 16, squareness=2.4)
    # Lathes turn about the origin, so the grip's made there and moved.
    grip = Shape()
    grip.lathe([(3.4, 45), (3.4, 48), (6, 48.4), (6.6, 49.6), (5.4, 53), (5.8, 59), (6.6, 65)], RUBBER, 16)
    grip.lathe([(6.6, 65), (7, 65.4), (7, 67.6), (6.6, 68)], BUTTON, 16)
    grip.lathe([(6.6, 68), (6.8, 70), (5.6, 71.6), (3, 72.4), (0, 72.6)], RUBBER, 16)
    for face, paint in zip(grip.faces, grip.used):
        handle.face([(grip.points[i][0], grip.points[i][2] + ARM, -grip.points[i][1]) for i in face], grip.materials[paint])
    return [base.make('base'), drum.make('drum'), handle.make('handle')]


for name, build in (
    ('shift-stick', shift_stick), ('toggle', toggle), ('neon', neon), ('guard', guard), ('isolator', isolator),
    ('throw-lever', throw_lever), ('bilge-pump', bilge_pump), ('winch', winch)
):
    export(name, *build())
