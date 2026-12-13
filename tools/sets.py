"""Build the three interactive sets. Run from repo root with Blender 4.3.
blender -b -t 2 -P tools/sets.py -- software 1500 24
Positions are quantized to a 0.25 mm grid and converted to Y up.
"""

import bpy, sys, random
from mathutils import Vector
from math import sin, cos, pi
from functools import lru_cache
from pathlib import Path

args = sys.argv[sys.argv.index("--") + 1 :]
name = args[0]
res = int(args[1])
samples = int(args[2])
dest = Path.cwd() / "public/static/sets"
dest.mkdir(exist_ok=True, parents=True)
random.seed(220)
bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene
sc.render.engine = "CYCLES"
sc.cycles.samples = samples
sc.cycles.max_bounces = 4
sc.cycles.use_denoising = False
sc.cycles.use_adaptive_sampling = True
sc.cycles.adaptive_threshold = 0.05
sc.render.film_transparent = True
sc.render.resolution_x = sc.render.resolution_y = res
sc.render.resolution_percentage = 100
sc.view_settings.view_transform = "AgX"
sc.view_settings.look = "AgX - Medium High Contrast"
sc.world = bpy.data.worlds.new("Studio")
sc.world.use_nodes = True
sc.world.node_tree.nodes["Background"].inputs[0].default_value = (0.55, 0.62, 0.77, 1)
sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.42
sc.render.image_settings.file_format = "WEBP"
sc.render.image_settings.quality = 90
sc.render.filepath = str(dest / (name + ".webp"))


def rgb(c):
    return tuple((i / 255) ** 2.2 for i in bytes.fromhex(c)) + (1,)


@lru_cache(None)
def mat(c, m=0, r=0.45, glow=0, grain=0):
    a = bpy.data.materials.new(c)
    a.use_nodes = True
    nt = a.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = rgb(c)
    b.inputs["Metallic"].default_value = m
    b.inputs["Roughness"].default_value = r
    if glow:
        b.inputs["Emission Color"].default_value = rgb(c)
        b.inputs["Emission Strength"].default_value = glow
    if grain:
        tex = nt.nodes.new("ShaderNodeTexNoise")
        xyz = nt.nodes.new("ShaderNodeTexCoord")
        scale = nt.nodes.new("ShaderNodeVectorMath")
        scale.operation = "MULTIPLY"
        scale.inputs[1].default_value = (2, 60, 44) if grain == -1 else (grain,) * 3
        nt.links.new(xyz.outputs["Object"], scale.inputs[0])
        nt.links.new(scale.outputs[0], tex.inputs[0])
        tex.inputs["Scale"].default_value = 2
        tex.inputs["Detail"].default_value = 3
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].position = 0.26
        ramp.color_ramp.elements[0].color = tuple(t * 0.36 for t in rgb(c))
        ramp.color_ramp.elements[1].position = 0.73
        ramp.color_ramp.elements[1].color = rgb(c)
        nt.links.new(tex.outputs[0], ramp.inputs[0])
        nt.links.new(ramp.outputs[0], b.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = 0.21
        bump.inputs["Distance"].default_value = 0.01
        nt.links.new(tex.outputs[0], bump.inputs["Height"])
        nt.links.new(bump.outputs[0], b.inputs["Normal"])
    return a


def obj(a, c, pos, rot=(0, 0, 0), bevel=0, smooth=False):
    a.location = pos
    a.rotation_euler = rot
    a.data.materials.append(mat(c) if type(c) == str else c)
    if smooth:
        for f in a.data.polygons:
            f.use_smooth = True
    if bevel:
        b = a.modifiers.new("Profile", "BEVEL")
        b.width = bevel
        b.segments = 3
        b.harden_normals = True
        a.modifiers.new("Normals", "WEIGHTED_NORMAL")
    return a


def mesh(verts, faces, c, pos=(0, 0, 0), rot=(0, 0, 0), bev=0, smooth=False):
    data = bpy.data.meshes.new("part")
    data.from_pydata(verts, [], faces)
    a = bpy.data.objects.new("part", data)
    sc.collection.objects.link(a)
    return obj(a, c, pos, rot, bev, smooth)


def box(p, d, c, b=0.012, r=(0, 0, 0)):
    x, y, z = [k / 2 for k in d]
    return mesh(
        [(i * x, j * y, k * z) for i in [-1, 1] for j in [-1, 1] for k in [-1, 1]],
        [(0, 1, 3, 2), (4, 6, 7, 5), (0, 4, 5, 1), (2, 3, 7, 6), (0, 2, 6, 4), (1, 5, 7, 3)],
        c,
        p,
        r,
        b,
    )


def cyl(p, r, h, c, rot=(0, 0, 0), b=0.007, n=32, r2=None):
    verts = [
        (cos(2 * pi * i / n) * rad, sin(2 * pi * i / n) * rad, zz)
        for rad, zz in [(r, -h / 2), (r2 if r2 != None else r, h / 2)]
        for i in range(n)
    ]
    faces = [(i, (i + 1) % n, (i + 1) % n + n, i + n) for i in range(n)]
    faces += [list(reversed(range(n))), list(range(n, 2 * n))]
    return mesh(verts, faces, c, p, rot, b)


def rod(start, end, r, c, n=10):
    vec = Vector(end) - Vector(start)
    return cyl(
        (Vector(start) + Vector(end)) / 2,
        r,
        vec.length,
        c,
        vec.to_track_quat("Z", "Y").to_euler(),
        0,
        n,
    )


def tube(points, r, c, loop=False):
    data = bpy.data.curves.new("tubing", "CURVE")
    data.dimensions = "3D"
    data.resolution_u = 10
    data.bevel_depth = r
    data.bevel_resolution = 2
    s = data.splines.new("BEZIER")
    s.bezier_points.add(len(points) - 1)
    for bp, pt in zip(s.bezier_points, points):
        bp.co = pt
        bp.handle_left_type = bp.handle_right_type = "AUTO"
    s.use_cyclic_u = loop
    a = bpy.data.objects.new("tube", data)
    sc.collection.objects.link(a)
    obj(a, c, (0, 0, 0))


def ball(p, r, c, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=10)
    a = obj(bpy.context.object, c, p, rot, smooth=True)
    a.scale = r if isinstance(r, tuple) else (r, r, r)
    return a


def light(pos, target, energy, size, c="ffffff"):
    data = bpy.data.lights.new("softbox", "AREA")
    a = bpy.data.objects.new("softbox", data)
    sc.collection.objects.link(a)
    a.location = pos
    a.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
    data.energy = energy
    data.size = size
    data.color = rgb(c)[:3]
    return a


def text(p, txt, size, c, rot=(pi / 2, 0, 0), font="Sans-Bold"):
    d = bpy.data.curves.new("letter", "FONT")
    d.font = bpy.data.fonts.load(
        "/usr/share/fonts/truetype/liberation/Liberation" + font + ".ttf", check_existing=True
    )
    d.body = txt
    d.size = size
    d.align_x = "CENTER"
    d.align_y = "CENTER"
    d.resolution_u = 4
    a = bpy.data.objects.new("label", d)
    sc.collection.objects.link(a)
    return obj(a, c, p, rot)


def cam(target, az, el, span):
    d = bpy.data.cameras.new("set")
    a = bpy.data.objects.new("set", d)
    sc.collection.objects.link(a)
    a.location = Vector(target) + Vector((sin(az) * cos(el), -cos(az) * cos(el), sin(el))) * 48
    a.rotation_euler = (Vector(target) - a.location).to_track_quat("-Z", "Y").to_euler()
    d.lens = 36 * 48 / span
    sc.camera = a


def wood(w, d):
    box((0, 0, -0.23), (w, d, 0.4), mat("703b21", r=0.28, grain=-1), 0.08)
    box((0, 0, -0.033), (w - 0.03, d - 0.03, 0.066), mat("9f6032", r=0.32, grain=-1), 0.024)
    box((0, 0, -0.29), (w + 0.006, d + 0.006, 0.027), gold, 0.009)
    box((0, 0, -0.46), (w - 0.3, d - 0.32, 0.11), black, 0.035)


def mug(x, y):
    green = mat("154539", r=0.17)
    cyl((x, y, 0.41), 0.36, 0.79, green, b=0.06, r2=0.42)
    cyl((x, y, 0.805), 0.413, 0.032, "ffffeb", b=0.01)
    cyl((x, y, 0.822), 0.376, 0.015, mat("2a1108", r=0.14))
    tube(
        [(x + 0.31, y, 0.19), (x + 0.66, y, 0.24), (x + 0.72, y, 0.59), (x + 0.35, y, 0.66)],
        0.059,
        green,
    )
    text((x, y - 0.408, 0.42), "HK", 0.30, gold, font="Serif-Regular")


def plant(x, y, z):
    cyl((x, y, z + 0.45), 0.37, 0.85, mat("ab5538", grain=20), b=0.034, r2=0.52)
    cyl((x, y, z + 0.85), 0.55, 0.13, "c5774b", b=0.02)
    cyl((x, y, z + 0.92), 0.48, 0.038, "321f12")
    for i in range(30):
        a = 2.4 * i
        r = random.uniform(0.34, 1.12)
        h = 1.5 - r * 0.65 + random.uniform(-0.42, 0.52)
        v = []
        for j in range(10):
            t = j / 9
            for k in [-1, 0, 1]:
                w = k * 0.181 * sin(t * pi) ** 0.75
                v.append(
                    (
                        x + cos(a) * r * t + sin(a) * w,
                        y + sin(a) * r * t - cos(a) * w,
                        z + 0.9 + h * t + sin(t * pi) * 0.35 - abs(w) * 0.52,
                    )
                )
        mesh(
            v,
            [(j, j + 1, j + 4, j + 3) for j in range(27) if j % 3 < 2],
            random.choice(["496e25", "406129", "668937", "2a5432"]),
            smooth=True,
        )


gold = mat("dea554", 0.85, 0.25)
chrome = mat("b9c1ca", 0.94, 0.18)
black = mat("161619", 0.25, 0.31)
face = (pi / 2, 0, 0)


def software():
    cam((0, 0, 2.33), 0.28, 0.334, 12.1)
    wood(9.6, 5.65)
    plant(-3.73, 1.68, 0)
    mug(3.58, -1.48)
    # Sculpted CRT on a matching horizontal system unit.
    cream = mat("f6e8c8", r=0.35, grain=27)
    inset = mat("908777", r=0.4)
    shell = mat("dfd3b5", r=0.37, grain=17)
    box((0, 0.4, 0.095), (5.48, 3.33, 0.19), black, 0.042)
    box((0, 0.4, 0.545), (5.68, 3.5, 0.88), shell, 0.061)
    box((0, -1.38, 0.56), (5.58, 0.12, 0.8), cream, 0.044)
    for i in range(29):
        box((-2.33 + i * 0.086, -1.45, 0.494), (0.04, 0.022, 0.40), inset, 0.008)
    box((1.25, -1.45, 0.61), (1.73, 0.095, 0.4), shell, 0.025)
    box((1.25, -1.51, 0.62), (1.56, 0.06, 0.064), black)
    box((1.91, -1.56, 0.49), (0.26, 0.067, 0.069), inset)
    cyl((2.44, -1.468, 0.61), 0.14, 0.06, black, face)
    cyl((2.44, -1.51, 0.61), 0.107, 0.06, shell, face)
    for i in range(2):
        cyl((-0.05 + i * 0.18, -1.466, 0.54), 0.042, 0.048, mat(["37ff88", "ffa15d"][i], glow=2), face)
    cyl((0, 0.37, 1.115), 1.46, 0.29, shell)
    box((0, 0.77, 3.31), (4.67, 2.95, 3.94), shell, 0.25)
    box((0, -0.72, 3.37), (4.92, 1.37, 4.06), cream, 0.216)
    box((0, -1.396, 3.49), (4.38, 0.10, 3.31), inset, 0.046)
    box((0, -1.431, 3.49), (4.23, 0.111, 3.16), black, 0.055)
    for i in range(14):
        for side in [-1, 1]:
            box((side * 2.336, -0.016 + i * 0.132, 4.08), (0.012, 0.052, 1.82), inset, 0)
        box((0, -0.016 + i * 0.132, 5.278), (4, 0.052, 0.012), inset, 0)
    for i in range(3):
        cyl((1.44 + i * 0.23, -1.443, 1.59), 0.074, 0.09, inset, face)
    text((-1.36, -1.417, 1.603), "H K   /   C O M P U T I N G", 0.12, "342d21")
    box((0, -2.12, 0.119), (5.17, 1.20, 0.21), cream, 0.069)
    for j in range(5):
        for i in range(17):
            if j == 0 and 3 < i < 10:
                continue
            key = box(
                ((i - 8) * 0.29, -2.584 + j * 0.226, 0.275 + j * 0.017),
                (0.256, 0.196, 0.16),
                ("ff782c" if j == 4 and i == 0 else "f3efe3" if 1 < i < 13 and j > 0 else "988f82"),
                0.028,
            )
    box((-0.435, -2.584, 0.27), (1.99, 0.195, 0.17), "ddd2bd", 0.02)
    ball((3.23, -2.22, 0.159), (0.285, 0.443, 0.178), cream)
    tube([(3.23, -2, 0.16), (2.9, -1, 0.03), (3, 0.2, 0.055), (2.46, 0.26, 0.31)], 0.025, ivory)
    # Articulated brass task light
    cyl((3.66, 1.05, 0.09), 0.68, 0.16, black, b=0.053)
    cyl((3.66, 1.05, 0.18), 0.52, 0.06, gold)
    for i in [-0.069, 0.069]:
        rod((3.66 + i, 1.05, 0.16), (4.22 + i, 1.32, 2.62), 0.034, gold)
        rod((4.22 + i, 1.32, 2.62), (3.45 + i, 0.21, 4.03), 0.034, gold)
    for p in [(4.22, 1.32, 2.62), (3.45, 0.21, 4.03)]:
        cyl(p, 0.138, 0.27, black, face)
    cyl((3.4, 0.21, 3.76), 0.614, 0.60, black, (0, 0.25, 0), 0.04, r2=0.26)
    cyl((3.32, 0.21, 3.47), 0.611, 0.046, gold, (0, 0.25, 0))
    light((3.29, 0.13, 3.38), (3, -0.4, 0), 80, 1, "ffbb61")
    for i, c in enumerate(["354237", "8b2424", "e2b055", "364252"]):
        box((-3.73, -0.51, 0.13 + i * 0.255), (1.34, 1.69, 0.235), "eedcb4", 0.019)
        for s in [-1, 1]:
            box((-3.73, -0.51, 0.13 + i * 0.255 + s * 0.119), (1.4, 1.74, 0.03), c)
        box((-3.73, -1.385, 0.13 + i * 0.255), (1.4, 0.087, 0.26), c, 0.03)
        text(
            (-3.73, -1.435, 0.13 + i * 0.255),
            ["Algorithms", "THE WEB", "TYPESCRIPT", "Computer Science"][i],
            0.113,
            gold,
            font="Serif-Bold",
        )
    light((-5, -6, 10), (0, 0, 1), 1800, 5, "ffeac8")
    light((5, 4, 8), (0, 0, 2), 1600, 4, "fff4dd")
    light((0, -1.7, 3.6), (0, -2, 0.5), 21, 2, "55ffbb")


ivory = "fff6da"


# END SETS
def volunteering():
    cam((0, 0, 0.72), -0.143, 1.075, 12.75)
    # Turned leather binding, deckled edges and brass hardware.
    leather = mat("255746", r=0.4, grain=31)
    page = mat("ffebbc", grain=33)
    box((0, 0, 0.04), (10.94, 8.26, 0.35), leather, 0.15)
    for s in [-1, 1]:
        box((s * 2.72, 0, 0.136), (5.48, 8.33, 0.245), leather, 0.095)
        box((s * 2.72, 0, 0.246), (5.39, 8.22, 0.035), gold, 0.015)
        box((s * 2.72, 0, 0.273), (5.34, 8.17, 0.034), leather)
        for j in range(10):
            box(
                (s * (2.685 + 0.015 * sin(j)), 0, 0.293 + j * 0.043),
                (5.06, 7.71 + 0.055 * sin(3 * j), 0.041),
                ["efdfba", "ead09d", "ffefce"][j % 3],
                0.012,
                (0, 0, 0.005 * sin(2 * j)),
            )
        box((s * 2.68, 0, 0.735), (5.05, 7.74, 0.041), page)
        for x in [0.32, 5.014]:
            box((s * x, 0, 0.757), (0.017, 7.37, 0.004), gold, 0)
        for y in [-3.68, 3.68]:
            box((s * 2.67, y, 0.757), (4.72, 0.017, 0.004), gold, 0)
            box((s * 5.3, y * 1.073, 0.187), (0.39, 0.41, 0.24), gold, 0.057)
            ball((s * 5.3, y * 1.073, 0.31), 0.04, gold)
        text(
            (s * 2.66, 3.24, 0.763),
            "M O D E L   U N I T E D   N A T I O N S" if s < 0 else "N A T I O N A L   A F F A I R S",
            0.208,
            "332214",
            (0, 0, 0),
            "Serif-Bold",
        )
        text(
            (s * 2.66, -3.41, 0.763),
            "HERSHEY, PA" if s < 0 else "BLUE RIDGE, NC",
            0.145,
            "65522e",
            (0, 0, 0),
        )
    for i in range(15):
        y = i * 0.477 - 3.38
        for s in [-1, 1]:
            cyl((s * 0.245, y, 0.766), 0.087, 0.014, gold)
            cyl((s * 0.245, y, 0.78), 0.06, 0.014, "271f1a")
        tube(
            [(0.25, y, 0.74), (0.26, y, 1.02), (0, y, 1.14), (-0.26, y, 1.02), (-0.25, y, 0.74)],
            0.035,
            gold,
        )
    for i, col in enumerate(["bd6a35", "474681", "287764"]):
        box((5.29, 1.68 - i * 0.825, 0.51), (0.71, 0.723, 0.029), col, 0.011)
        text((5.466, 1.68 - i * 0.825, 0.528), ["01", "02", "03"][i], 0.161, ivory, (0, 0, -pi / 2))
    # Fountain pen, gold bands, pocket clip and tapered nib.
    for y, h, r, c in [
        (1.17, 1.44, 0.143, black),
        (-0.676, 2.22, 0.114, black),
        (0.44, 0.042, 0.146, gold),
        (1.77, 0.052, 0.146, gold),
        (-1.46, 0.053, 0.121, gold),
    ]:
        cyl((5.79, y, 0.227), r, h, c, face)
    cyl((5.79, -1.96, 0.227), 0.096, 0.37, gold, face, r2=0.005)
    box((5.79, 1.32, 0.393), (0.082, 0.88, 0.034), gold)
    # Bookmark and an event pass peeking out of the top.
    box((-3.14, -3.86, 0.41), (0.64, 1.87, 0.016), "782e44", 0.004, (0, 0, 0.079))
    box((3.04, 4.08, 0.31), (3.1, 1.79, 0.068), "edd499", 0.012, (0, 0, 0.06))
    box((3.02, 4.65, 0.35), (3.12, 0.465, 0.028), "273551", 0.01, (0, 0, 0.06))
    text((3.02, 4.65, 0.377), "Y M C A    /    D E L E G A T E", 0.168, ivory, (0, 0, 0.06))
    light((-6, -5, 11), (0, 0, 0), 1900, 4.5, "ffedce")
    light((5, 6, 6), (0, 0, 0), 900, 4, "fff5e2")


def music():
    cam((0, 0, 2.94), -0.145, 0.19, 13.46)
    sc.world.node_tree.nodes["Background"].inputs[1].default_value = 0.12
    bulb = mat("ffe3aa", glow=7)
    hot = mat("ff933e", glow=3)
    blackwood = mat("643521", grain=-1, r=0.26)
    red = mat("a80f25", r=0.48)
    dark = mat("231818", r=0.34)
    # Rosewood stage, velvet drapery and a gilt proscenium.
    box((0, 0, -0.34), (10.8, 6, 0.66), black, 0.14)
    for j in range(20):
        box((0, -2.846 + j * 0.3, 0), (10.65, 0.295, 0.08), blackwood, 0.009)
    for h in [-0.14, -0.47]:
        box((0, -3, h), (10.52, 0.04, 0.032), gold)
    for i in range(64):
        cyl((-5.11 + i * 0.162, -3.029, -0.31), 0.039, 0.042, bulb, face, n=12)
    box((0, 2.64, 3.18), (10.56, 0.42, 6.36), black)
    for i in range(3):
        box(
            (0, 1.89 - i * 0.118, 3.18),
            (6.87 - i * 0.17, 0.17, 4.29 - i * 0.17),
            [gold, black, hot][i],
            0.05,
        )
    box((0, 1.54, 3.18), (6.41, 0.14, 3.83), black, 0.044)
    for s in [-1, 1]:
        verts = []
        for j in range(31):
            t = j / 30
            for i in range(145):
                u = i / 144
                a = u * 16 * pi
                verts.append(
                    (
                        s * (5.13 - u * (1.96 - 0.32 * sin(pi * t))),
                        1.52 + 0.119 * cos(a + 0.34 * sin(a * 0.23 + t * 4)) - 0.53 * t,
                        0.06 + 6.1 * t + 0.04 * cos(a),
                    )
                )
        mesh(
            verts,
            [(i, i + 1, i + 146, i + 145) for i in range(145 * 30) if i % 145 != 144],
            red,
            smooth=True,
        )
        # Fly towers and moving heads.
        for x in [4.95, 5.32]:
            for y in [-0.67, -0.29]:
                rod((s * x, y, 0), (s * x, y, 6.47), 0.051, chrome)
        for j in range(16):
            low = j * 0.397
            rod((s * 4.95, -0.67, low), (s * 5.32, -0.67, low + 0.397), 0.027, chrome)
            rod((s * 5.32, -0.67, low), (s * 4.95, -0.67, low + 0.397), 0.027, chrome)
        for h in [2.46, 3.38, 4.30, 5.22]:
            cyl((s * 4.60, -0.746, h), 0.231, 0.55, black, face)
            cyl((s * 4.60, -1.027, h), 0.191, 0.025, hot, face)
            cyl((s * 4.60, -1.049, h), 0.128, 0.025, bulb, face)
        for i in range(2):
            # Vintage bass cabinets with concentric rubber surrounds.
            z = 0.60 + 1.14 * i
            box((s * 4.37, -1.85, z), (1.27, 0.99, 1.123), black, 0.053)
            box((s * 4.37, -2.35, z), (1.14, 0.027, 1.04), gold)
            box((s * 4.37, -2.39, z), (1.09, 0.06, 1), dark)
            for k, (r, c) in enumerate(
                [(0.475, black), (0.431, "473b35"), (0.40, "181213"), (0.328, "34282a"), (0.14, black)]
            ):
                cyl((s * 4.37, -2.423 - 0.011 * k, z), r, 0.025, c, face)
    box((0, -0.476, 6.34), (10.83, 0.55, 1.07), gold, 0.09)
    box((0, -0.76, 6.34), (10.63, 0.09, 0.93), dark, 0.04)
    text((0, -0.82, 6.33), "H A N S     K A M I N", 0.75, bulb, font="Serif-Bold")
    for i in range(48):
        for z in [5.948, 6.73]:
            ball((-5.13 + 0.218 * i, -0.823, z), 0.043, bulb)
    for i in range(8):
        x = (i - 3.5) * 1.21
        cyl((x, -0.53, 5.72), 0.21, 0.41, black, (0.33, 0, 0))
        cyl((x, -0.476, 5.49), 0.167, 0.04, mat("ffc674" if i % 2 else "c6b1ff", glow=6), (0.33, 0, 0))
    # Lacquered kit with rims, tension rods, cymbals and tripod feet.
    drum = mat("ab3920", 0.26, 0.14, grain=17)
    box((2.24, -0.01, 0.161), (3.12, 2.23, 0.254), black, 0.06)
    cyl((2.21, -0.52, 0.97), 0.65, 0.79, drum, face)
    for y in [-0.94, -0.1]:
        cyl((2.21, y, 0.97), 0.67, 0.05, chrome, face)
    cyl((2.21, -0.99, 0.97), 0.608, 0.035, "231c1d", face)
    text((2.21, -1.016, 0.992), "HK", 0.56, "f4dfab", font="Serif-Regular")
    for x, z, r, y in [
        (1.44, 1.06, 0.34, -0.4),
        (1.92, 1.84, 0.31, -0.23),
        (2.61, 1.82, 0.35, -0.2),
        (3.2, 0.95, 0.421, -0.23),
    ]:
        cyl((x, y, z), r, 0.48, drum)
        for f in [-1, 1]:
            cyl((x, y, z + 0.23 * f), r + 0.019, 0.054, chrome)
        cyl((x, y, z + 0.263), r * 0.94, 0.02, ivory)
        for j in range(10):
            a = j * pi / 5
            cyl((x + cos(a) * r, y + sin(a) * r, z), 0.018, 0.42, chrome, n=8)
        rod((x, y, 0.29), (x, y, z), 0.023, chrome)
    for x, h, r, y in [
        (1, 2.36, 0.5, 0.05),
        (3.17, 2.58, 0.6, 0.27),
        (3.59, 1.89, 0.39, -0.73),
        (1.28, 1.71, 0.29, -0.72),
    ]:
        cyl((x, y, h / 2 + 0.19), 0.022, h - 0.19, chrome)
        cyl((x, y, h), r, 0.091, gold, (0.15, 0, 0.11), r2=0.105)
        for j in range(3):
            rod(
                (x, y, 0.64), (x + 0.29 * cos(j * 2.094), y + 0.29 * sin(j * 2.094), 0.29), 0.02, chrome
            )
    # Electric piano with keybed, controls and leads.
    for s in [-1, 1]:
        for j in [-0.26, 0.26]:
            rod((-2.61 + s * 1.05, j - 0.74, 0.05), (-2.61 - s * 1.05, j - 0.74, 1.43), 0.053, black)
    box((-2.61, -0.74, 1.53), (3.01, 0.77, 0.22), red, 0.049)
    box((-2.61, -0.74, 1.674), (2.96, 0.72, 0.11), black)
    for j in range(35):
        x = -3.957 + j * 0.079
        box((x, -0.91, 1.75), (0.076, 0.442, 0.087), ivory, 0.005)
        if j % 7 not in [2, 6]:
            box((x + 0.038, -0.82, 1.817), (0.043, 0.26, 0.10), black, 0.004)
        cyl((x, -0.51, 1.755), 0.022, 0.082, gold, n=8)
    tube(
        [
            (-3.92, -0.46, 1.5),
            (-4, -0.24, 0.61),
            (-3.61, -0.7, 0.086),
            (-2.72, -1.69, 0.073),
            (-4, -1.77, 0.073),
        ],
        0.022,
        black,
    )
    # Ribbon microphone in a chrome yoke.
    cyl((0, -1.69, 0.079), 0.37, 0.08, black)
    cyl((0, -1.69, 1.22), 0.029, 2.36, chrome)
    box((0, -1.69, 2.62), (0.39, 0.32, 0.521), chrome, 0.129)
    for j in range(6):
        box((0, -1.85, 2.45 + 0.065 * j), (0.28, 0.027, 0.03), black)
    tube(
        [
            (0, -1.67, 2.4),
            (-0.06, -1.76, 1.9),
            (0.06, -1.76, 0.98),
            (0.16, -1.81, 0.11),
            (-0.7, -2, 0.075),
            (-1.48, -1.54, 0.074),
        ],
        0.014,
        black,
    )
    for s in [-1, 1]:
        box((2.42 * s, -2.42, 0.32), (1.3, 0.67, 0.49), black, 0.056, (0.22, 0, 0))
        for j in range(12):
            box(
                (s * 2.42 + j * 0.09 - 0.5, -2.24, 0.595),
                (0.042, 0.38, 0.02),
                "373133",
                0.003,
                (0.22, 0, 0),
            )
        light((s * 3.53, -0.4, 0.24), (s * 4.05, 0.85, 3), 100, 1, "ff4726")
        light((s * 3, -1, 5.54), (s * 2, 0, 0.59), 510, 1, "ffae62" if s == 1 else "aa7afe")
    light((0, -5, 7), (0, 0, 0), 700, 5, "ffdeb1")
    light((0, 1, 3), (0, -1.4, 2), 410, 2, "b997ff")


{"music": music, "software": software, "volunteering": volunteering}[name]()


# The browser projects the baked lighting from this exact camera onto the
# geometry. Keep the original triangle silhouettes for parallax and occlusion.
def export():
    import gzip, struct

    deps = bpy.context.evaluated_depsgraph_get()
    vertices = bytearray()
    indices = bytearray()
    for ob in sc.objects:
        if ob.type not in {"MESH", "FONT", "CURVE"}:
            continue
        model = ob.evaluated_get(deps)
        geo = model.to_mesh()
        geo.calc_loop_triangles()
        base = len(vertices) // 6
        for v in geo.vertices:
            x, y, z = model.matrix_world @ v.co
            vertices.extend(struct.pack("<hhh", round(x * 4000), round(z * 4000), round(-y * 4000)))
        for t in geo.loop_triangles:
            indices.extend(struct.pack("<III", *(base + k for k in t.vertices)))
        model.to_mesh_clear()
    with gzip.GzipFile(str(dest / (name + ".mesh.gz")), "wb", mtime=0) as f:
        f.write(struct.pack("<I", len(vertices) // 6))
        f.write(vertices)
        if len(vertices) % 4:
            f.write(bytes(2))
        f.write(indices)


if res > 1000:
    export()
if res:
    bpy.ops.render.render(write_still=True)
