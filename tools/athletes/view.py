"""Cycles previews."""
import bpy, math
from mathutils import Vector, Matrix
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
def add(name, verts, faces, uv=None, color=(.8,.8,.8,1), smooth=True, image=None, rough=.6):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts], [], [[c if isinstance(c, int) else c[0] for c in f] for f in faces]); m.update()
    if uv is not None:
        layer = m.uv_layers.new(); k = 0
        for f in faces:
            for c in f: layer.data[k].uv = tuple(uv[c[1]]); k += 1
    if smooth: m.shade_smooth()
    o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o)
    mat = bpy.data.materials.new(name); mat.use_nodes = True; b = mat.node_tree.nodes["Principled BSDF"]; b.inputs["Base Color"].default_value = color; b.inputs["Roughness"].default_value = rough
    if image:
        t = mat.node_tree.nodes.new("ShaderNodeTexImage"); t.image = bpy.data.images.load(image); mat.node_tree.links.new(t.outputs[0], b.inputs["Base Color"])
    m.materials.append(mat)
    return o
def shoot(path, eye, target, lens=50, res=(700, 900), samples=24):
    s = bpy.context.scene; s.render.engine = "CYCLES"; s.cycles.samples = samples; s.cycles.use_denoising = True; s.cycles.device = "CPU"
    s.render.resolution_x, s.render.resolution_y = res; s.view_settings.view_transform = "AgX"
    if not s.world:
        w = bpy.data.worlds.new("w"); s.world = w; w.use_nodes = True; w.node_tree.nodes["Background"].inputs[0].default_value = (.55, .68, .9, 1); w.node_tree.nodes["Background"].inputs[1].default_value = .7
        l = bpy.data.lights.new("sun", "SUN"); l.energy = 4; l.angle = .02; lo = bpy.data.objects.new("sun", l); bpy.context.collection.objects.link(lo)
        lo.matrix_world = Matrix.Translation((0,5,0)) @ Vector((0,0,1)).rotation_difference(Vector((-.6,1,.9))).to_matrix().to_4x4()
    cam = s.camera
    if not cam:
        cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam")); bpy.context.collection.objects.link(cam); s.camera = cam
    cam.data.lens = lens; cam.data.clip_start = .01
    eye, target = Vector(eye), Vector(target); z = (eye - target).normalized(); x = Vector((0,1,0)).cross(z).normalized(); y = z.cross(x)
    cam.matrix_world = Matrix.Translation(eye) @ Matrix((x, y, z)).transposed().to_4x4()
    s.render.filepath = path; bpy.ops.render.render(write_still=True)
