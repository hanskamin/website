import bpy, bmesh, math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

def used(verts, faces):
    ids = sorted({i for f in faces for i in f}); at = {v: k for k, v in enumerate(ids)}
    return np.array([verts[i] for i in ids]), [[at[i] for i in f] for f in faces], ids

def islands(faces):
    parent = {}
    def find(a):
        while parent.setdefault(a, a) != a: parent[a] = parent[parent[a]]; a = parent[a]
        return a
    for f in faces:
        for i in f[1:]: parent[find(i)] = find(f[0])
    out = {}
    for f in faces: out.setdefault(find(f[0]), []).append(f)
    return sorted(out.values(), key=len, reverse=True)

def cut(verts, faces, keep):
    """Trim a mesh where the function keep(p) crosses zero. New vertices land on the line."""
    verts = [np.array(v) for v in verts]; val = [keep(v) for v in verts]; made = {}; out = []
    def cross(a, b):
        key = (min(a, b), max(a, b))
        if key not in made:
            t = val[a] / (val[a] - val[b]); p = verts[a] + (verts[b] - verts[a]) * t
            for _ in range(3):
                e = keep(p); p = p + (verts[b] - verts[a]) * (e / (val[a] - val[b] + 1e-9)) * .7
            verts.append(p); val.append(0); made[key] = len(verts) - 1
        return made[key]
    for f in faces:
        if all(val[i] >= 0 for i in f): out.append(f); continue
        if all(val[i] < 0 for i in f): continue
        poly = []
        for a, b in zip(f, f[1:] + f[:1]):
            if val[a] >= 0: poly.append(a)
            if (val[a] >= 0) != (val[b] >= 0): poly.append(cross(a, b))
        if len(poly) > 2: out.append(poly)
    v, f, _ = used(verts, out); return v, f

def trim(verts, faces, keep, reach=.03):
    """Drop faces outside keep(p) >= 0, then move the new border onto the line."""
    verts = np.array(verts, float)
    def border(fs):
        n = {}
        for f in fs:
            for a, b in zip(f, f[1:] + f[:1]): n[(min(a, b), max(a, b))] = n.get((min(a, b), max(a, b)), 0) + 1
        return [e for e, c in n.items() if c == 1]
    old = {i for e in border(faces) for i in e}
    left = max(islands([f for f in faces if keep(verts[f].mean(0)) >= 0]), key=len)
    edges = border(left); near = {}
    for a, b in edges: near.setdefault(a, []).append(b); near.setdefault(b, []).append(a)
    fresh = [i for i in near if i not in old or keep(verts[i]) < reach]
    for step in range(12):
        move = {}
        for i in fresh:
            p = verts[i]; e = keep(p)
            g = np.array([(keep(p + d) - keep(p - d)) / .002 for d in np.eye(3) * .001])
            q = p - g * e / max(float(g @ g), 1e-3)
            mid = np.mean([verts[k] for k in near[i]], 0)
            move[i] = q * .75 + mid * .25 if step < 9 else q
        for i, q in move.items(): verts[i] = q
    v, f, _ = used(verts, left); return v, f

def mesh(name, verts, faces, link=True):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(v) for v in verts], [], faces); m.update(); m.shade_smooth()
    o = bpy.data.objects.new(name, m)
    if link: bpy.context.collection.objects.link(o)
    return o

def tidy(verts, faces, close=.0025):
    bm = bmesh.new(); vs = [bm.verts.new(tuple(v)) for v in verts]
    for f in faces:
        if len(set(f)) > 2:
            try: bm.faces.new([vs[i] for i in f])
            except ValueError: pass
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=close)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.verts.ensure_lookup_table(); bm.verts.index_update()
    out = np.array([v.co for v in bm.verts]), [[v.index for v in f.verts] for f in bm.faces]
    bm.free(); return out

def subdivide(verts, faces, times, smooth=True):
    o = mesh("sub", verts, faces); m = o.modifiers.new("s", "SUBSURF"); m.levels = times; m.subdivision_type = "CATMULL_CLARK" if smooth else "SIMPLE"; m.boundary_smooth = "ALL"
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    out = np.array([v.co for v in e.vertices]), [list(p.vertices) for p in e.polygons]
    bpy.data.objects.remove(o); return out

def push_out(verts, tree, gap):
    out = np.array(verts)
    for i, v in enumerate(out):
        at, n, _, d = tree.find_nearest(Vector(v))
        side = (Vector(v) - at).dot(n); g = gap(v) if callable(gap) else gap
        if side < g: out[i] = np.array(at + n * g)
    return out

def drape(verts, faces, body, pins, frames=50, grow=.06, bend=.12, mass=.18, tension=12, seed=3, wind=None):
    """Hang a garment on the body. body = (verts, faces). pins = weight for each vertex."""
    s = bpy.context.scene; s.gravity = (0, -9.81, 0); s.frame_start = 1; s.frame_end = frames
    b = mesh("collider", *body); c = b.modifiers.new("c", "COLLISION")
    b.collision.thickness_outer = .003; b.collision.cloth_friction = 9; b.collision.use_culling = True; b.collision.use_normal = True
    rng = np.random.default_rng(seed)
    o = mesh("garment", np.array(verts) + rng.normal(0, .0004, (len(verts), 3)), faces)
    g = o.vertex_groups.new(name="pin")
    for i, w in enumerate(pins):
        if w > 0: g.add([i], float(w), "REPLACE")
    m = o.modifiers.new("cloth", "CLOTH"); t = m.settings
    t.quality = 9; t.mass = mass; t.tension_stiffness = tension; t.compression_stiffness = tension; t.shear_stiffness = tension * .4; t.bending_stiffness = bend
    t.tension_damping = 8; t.compression_damping = 8; t.shear_damping = 6; t.bending_damping = .6; t.air_damping = 1.4
    t.vertex_group_mass = "pin"; t.pin_stiffness = 1; t.shrink_min = -grow
    m.collision_settings.collision_quality = 4; m.collision_settings.distance_min = .0035
    m.collision_settings.use_self_collision = True; m.collision_settings.self_distance_min = .0025; m.collision_settings.self_friction = 4
    m.point_cache.frame_start = 1; m.point_cache.frame_end = frames
    for f in range(1, frames + 1): s.frame_set(f)
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    out = np.array([v.co for v in e.vertices])
    bpy.data.objects.remove(o); bpy.data.objects.remove(b)
    return out
