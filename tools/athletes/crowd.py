"""Spectators and court officials. One process makes one figure in two levels of detail."""
import sys; sys.path.insert(0, __file__.rsplit("/",1)[0])
import bpy, math, random, struct, pickle, gzip
import numpy as np
from mathutils import Vector
from body import *; from cloth import mesh, used, islands, BVHTree, tidy
from mh import Human
HEAD, LEFT, RIGHT, TOP, HAT = range(1, 6)
hexed = lambda h: (np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)]) / 255) ** 2.2

class Person(Athlete):
    def __init__(self, data, woman, folk, age, heavy, tall):
        h = self.h = Human(data); sex = "female" if woman else "male"
        for race, w in folk.items():
            for a, k in (("young", 1 - age), ("old", age)):
                if k * w > 0: h.target(f"macrodetails/{race}-{sex}-{a}", w * k)
        for a, k in (("young", 1 - age), ("old", age)):
            for wt, q in (("averageweight", 1 - heavy), ("maxweight", heavy)):
                if k * q <= 0: continue
                h.target(f"macrodetails/universal-{sex}-{a}-averagemuscle-{wt}", k * q); h.target(f"macrodetails/height/{sex}-{a}-averagemuscle-{wt}-maxheight", k * q * tall)
        hip = (h.joint("upperleg01.L____head") + h.joint("upperleg01.R____head")) / 2; h.v = (h.v - hip) * SCALE; self.lefty = False; self.weights()

def basis(along, side):
    x = unit(along); y = side - x * (side @ x); y = unit(y); return np.stack([x, y, np.cross(x, y)], 1)
def rot(ax, a): return turn(np.array(ax, float), a)

class Sit:
    """Bone matrices for one pose."""
    def __init__(self, a, root, spine, head, legs, hands):
        J = self.J = a.joints(); self.M = {}
        def put(name, R, at, rest): self.M[name] = (R, at - R @ rest)
        go = lambda name, p: self.M[name][0] @ p + self.M[name][1]
        put("pelvis", rot((1, 0, 0), spine * .2), root, J["pelvis"]); put("waist", rot((1, 0, 0), spine * .6), go("pelvis", J["waist"]), J["waist"]); put("chest", rot((1, 0, 0), spine), go("waist", J["chest"]), J["chest"])
        put("neck", rot((1, 0, 0), spine * .6 + head * .4), go("chest", J["neck"]), J["neck"]); put("head", rot((1, 0, 0), head), go("neck", J["head"]), J["head"])
        for s, sign in (("R", -1), ("L", 1)):
            knee, ankle = (np.array(p, float) * [sign, 1, 1] for p in legs[s]); hip = go("pelvis", J["thigh" + s]); A, B = J["shin" + s] - J["thigh" + s], J["foot" + s] - J["shin" + s]
            knee = hip + unit(knee - hip) * np.linalg.norm(A); foot = knee + unit(ankle - knee) * np.linalg.norm(B); step = unit((J["toe" + s] - J["foot" + s]) * [1, 0, 1]); front = unit(np.array([0, 0, 1.]) + step)
            up = unit(np.array([sign * .05, .25, 1]) if knee[1] < hip[1] - .2 else np.array([0, 1., .3])); R = basis(knee - hip, up) @ basis(A, front).T
            put("thigh1" + s, R, hip, J["thigh" + s]); put("thigh0" + s, R, hip, J["thigh" + s]); put("shin" + s, basis(foot - knee, np.array([sign * .12, 0, 1.])) @ basis(B, front).T, knee, J["shin" + s])
            F = rot((0, 1, 0), sign * .16 - math.atan2(step[0], step[2])); put("foot" + s, F, foot, J["foot" + s]); put("toe" + s, F, foot, J["foot" + s])
            put("clavicle" + s, self.M["chest"][0], go("chest", J["clavicle" + s]), J["clavicle" + s]); S = go("clavicle" + s, J["upper" + s]); W, pole, down = (np.array(p, float) * [sign, 1, 1] for p in hands[s])
            U, L = J["fore" + s] - J["upper" + s], J["hand" + s] - J["fore" + s]; la, lb = np.linalg.norm(U), np.linalg.norm(L); d = W - S; n = min(np.linalg.norm(d), la + lb - .003); d = unit(d); W = S + d * n
            k = (la * la + n * n - lb * lb) / (2 * n); side = pole - d * (pole @ d); side = unit(side); E = S + d * k + side * math.sqrt(max(0, la * la - k * k)); ax = unit(J["hand" + s] - J["upper" + s]); rs = unit(U - ax * (U @ ax))
            R = basis(E - S, side) @ basis(U, rs).T; put("upper0" + s, R, S, J["upper" + s]); put("upper1" + s, R, S, J["upper" + s]); R = basis(W - E, side) @ basis(L, rs).T; put("fore0" + s, R, E, J["fore" + s])
            j = a.j; mid, idx, pin, wr = j(f"finger3-1.{s}"), j(f"finger2-1.{s}"), j(f"finger5-1.{s}"), j(f"wrist.{s}"); al = unit(mid - wr); palm = unit(np.cross(al, unit(idx - pin))) * (1 if s == "L" else -1)
            H = basis(unit((W - E) * .6 + down * .25 + np.array([-sign * .1, 0, .04])), down) @ basis(al, palm).T
            put("fore1" + s, H @ np.eye(3) * .5 + R * .5, E, J["fore" + s]); q, _, r = np.linalg.svd(self.M["fore1" + s][0]); put("fore1" + s, q @ r, E, J["fore" + s]); put("hand" + s, H, W, J["hand" + s])
            for f, ang in (("finger0", .35), ("finger1", .6)): put(f + s, H @ turn(np.cross(palm, al), -ang), H @ (J[f + s] - J["hand" + s]) + W, J[f + s])
    def move(self, v, w):
        out = np.zeros_like(v)
        for i, name in enumerate(BONES):
            k = w[:, i]
            if k.any(): R, t = self.M[name]; out += (v @ R.T + t) * k[:, None]
        return out

def reduce(v, f, goal):
    """Fewer triangles with the same shape."""
    v, f = tidy(v, f, .0012); o = mesh("r", v, f); t = o.modifiers.new("t", "TRIANGULATE"); n = sum(len(q) - 2 for q in f)
    if n > goal: m = o.modifiers.new("d", "DECIMATE"); m.ratio = goal / n; m.use_symmetry = False
    e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); out = np.array([p.co for p in e.vertices]), [list(p.vertices) for p in e.polygons]; bpy.data.objects.remove(o); return out

def figure(D, P, i):
    from PIL import Image
    role = [None, "line", "line", "crew", "chair"][max(0, i - 19)]; R = random.Random(i * 77 + 5); woman = (i % 2 == 0) if not role else i == 21
    folk = [dict(caucasian=1), dict(african=1), dict(caucasian=1), dict(asian=1), dict(caucasian=.5, african=.5), dict(caucasian=1), dict(asian=.6, caucasian=.4)][i % 7]; age = [0, .55, .15, .85, 0, .3, 1][(i * 3) % 7] if not role else [.3, .45, 0, .6][i - 20]
    a = Person(D, woman, folk, age, R.uniform(0, .45) if role != "crew" else 0, R.uniform(0, .35)); h = a.h; J = a.joints()
    dark = folk.get("african", 0); tone = np.array([.60, .36, .25]) * (1 - dark) + np.array([.16, .083, .05]) * dark if not folk.get("asian") else np.array([.58, .37, .25]); tone = tone * R.uniform(.85, 1.1)
    hairc = hexed(R.choice(["2b1d17", "1a1412", "3c281c", "5a3d28", "8a6a45", "17120f"]) if age < .5 else R.choice(["a9a49c", "c9c6bf", "7d7770"])); hairc = hexed("120e0c") if dark == 1 else hairc
    skins = {0: "young_caucasian_male2/young_lightskinned_male_diffuse2.png", 1: "middleage_caucasian_male/middleage_lightskinned_male_diffuse.png"}; tex = np.asarray(Image.open(f"{P}/skins/" + skins[int(age > .4)]).convert("RGB").resize((512, 512), Image.BOX)).astype(float) / 255; tex = tex ** 2.2; tex = tex / np.median(tex.reshape(-1, 3), 0)
    body = [[c[0] for c in q] for q in h.body()]; bv, bf, ids = used(h.v, body); tree = BVHTree.FromPolygons([tuple(p) for p in bv], bf); bw = a.w[ids]; vt = np.zeros((len(h.v), 2)); vt[[c[0] for q in h.body() for c in q]] = h.vt[[c[1] for q in h.body() for c in q]]; vt = vt[ids]
    def follow(v):
        out = np.zeros((len(v), len(BONES)))
        for n, p in enumerate(v):
            at, _, k, _ = tree.find_nearest(Vector(p)); q = bf[k]; d = 1 / (np.linalg.norm(bv[q] - np.array(at), axis=1) + 1e-4); out[n] = (bw[q] * (d / d.sum())[:, None]).sum(0)
        return out
    def smoothed(v, f, x, n):
        e = np.array(list({(min(p, q), max(p, q)) for g in f for p, q in zip(g, g[1:] + g[:1])}))
        for _ in range(n): s = np.zeros_like(x); c = np.zeros((len(v), 1)); np.add.at(s, e[:, 0], x[e[:, 1]]); np.add.at(s, e[:, 1], x[e[:, 0]]); np.add.at(c, e.reshape(-1), 1); x = x * .5 + s / np.maximum(c, 1) * .5
        return x
    # Pose.
    seated = role in (None, "chair"); lean = R.uniform(-.02, .26) if not role else dict(line=.16, crew=.05, chair=.05)[role]
    tilt = R.uniform(-.05, .06)
    sole = J["footL"][1] - .085
    if seated:
        legs = {s: ((.13 + R.uniform(-.02, .05), .485, .5), (.12 + R.uniform(-.03, .05), .05, .34 + R.uniform(-.08, .06))) for s in "RL"}; root = np.array([0, .505, -.03])
        kind = i % 4 if not role else 0
        if kind == 0: hands = {s: ((.045, .655, .30), (.8, -.6, -.3), (-.7, -.7, .1)) for s in "RL"}
        elif kind == 1: hands = {s: ((.115, .635, .36), (.7, -.4, -.5), (0, -1, .1)) for s in "RL"}
        elif kind == 2: hands = {"R": ((.03, .665, .27), (.8, -.6, -.3), (-.6, -.8, 0)), "L": ((.13, .63, .34), (.7, -.4, -.5), (0, -1, .1))}
        else: hands = {"R": ((-.05, .80, .25), (.9, -.7, 0), (-.2, -.2, -1)), "L": ((-.04, .76, .27), (.9, -.7, 0), (-.2, -.2, -1))}
    else:
        root = np.array([0, -sole - (.05 if role == "line" else .015), 0]); wide = .19 if role == "line" else .13
        legs = {s: ((wide * .85, root[1] - .42, .14), (wide * 1.1, .1, .0)) for s in "RL"}; hands = {s: ((.05, root[1] - .02, -.17), (.8, -.1, -.8), (0, 0, -1)) for s in "RL"} if role == "line" else {s: ((.04, root[1] - .0, -.15), (.8, -.1, -.8), (0, 0, -1)) for s in "RL"}
    pose = Sit(a, root, lean, tilt, legs, hands); floor = min(pose.move(h.v[ids], bw)[:, 1]) if not seated else 0
    # Clothes.
    suits = f"{P}/clothes/"; wear = []
    def outfit(name): v, _, f, _ = h.load(f"{suits}{name}/{name}.mhclo"); return v, islands([[c[0] for c in q] for q in f])
    white, cream, navy = hexed("e9ebf0"), hexed("e9e4d8"), hexed("141c30")
    trousers = hexed(R.choice(["1c2333", "3f3c3a", "b9a888", "343a44", "8a7a62", "55627a", "cfc6b2", "24262c"]))
    jacket = role in ("line", "chair") or i % 5 in (1, 3)
    # Without a jacket: shirt, jumper or tee.
    if jacket: v, g = outfit("male_casualsuit05"); wear += [(v, g[0], white if not role else navy, TOP, 300), (v, g[1], trousers if not role else hexed("ddd2b8"), 0, 200), (v, g[2], cream, 0, 40), (v, g[3], cream, 0, 40)]
    elif role == "crew": v, g = outfit("male_casualsuit06"); wear += [(v, g[0], navy, TOP, 260), (v, [q for q in g[1] if v[q][:, 1].mean() > -.38], navy, 0, 130)]
    elif woman: v, g = outfit("female_casualsuit01"); wear += [(v, g[0], white, TOP, 260), (v, g[1], trousers, 0, 200)]
    else: v, g = outfit(["male_casualsuit03", "male_casualsuit02", "male_casualsuit04"][i % 3]); g = sorted(g, key=lambda q: -np.mean([v[k][:, 1].mean() for k in q])); wear += [(v, g[0], white, TOP, 280), (v, g[1], trousers, 0, 200)]
    parts = []
    def add(v, f, colour, tag, goal, posed=False, fine=1.): parts.append((v, f, colour, tag, goal, fine))
    cover = []
    for v, f, colour, tag, goal in wear:
        q, g, _ = used(v, f); w = smoothed(q, g, follow(q), 6); cover.append(BVHTree.FromPolygons([tuple(p) for p in q], g)); n = np.array([np.array(tree.find_nearest(Vector(p))[1]) for p in q]); q = q + n * ((.013 if woman else .007) if tag == TOP else .004); add(pose.move(q, w), g, colour, tag, goal)
    # Skin that the clothes do not hide.
    vn = np.array([v.normal for v in mesh("n", bv, bf, False).data.vertices]); hid = np.array([any(t.ray_cast(Vector(p + n * .0005), Vector(n), .06)[0] is not None for t in cover) for p, n in zip(bv, vn)])
    near = smoothed(bv, bf, hid.astype(float)[:, None], 5)[:, 0]; hid = hid | (near > .62)
    face = bw[:, INDEX["head"]] > .5; feet = sum(bw[:, INDEX[k + s]] for k in ("foot", "toe") for s in "RL") > .5; shown = [q for q in bf if not all(hid[k] for k in q) and not any(feet[k] for k in q)]; pv = pose.move(bv - vn * (np.where(hid, .014, 0) + np.where(~hid & (near > .3) & ~face, .004, 0))[:, None], bw)
    skin_tree = BVHTree.FromPolygons([tuple(p) for p in pv], bf)
    eyes = [pose.move(h.joint(f"eye.{s}____head")[None], np.eye(len(BONES))[[INDEX["head"]]])[0] for s in "LR"]
    def flesh(p):
        at, _, k, _ = skin_tree.find_nearest(Vector(p)); q = bf[k]; d = 1 / (np.linalg.norm(pv[q] - np.array(at), axis=1) + 1e-4); u = ((vt[q] * d[:, None]).sum(0) / d.sum()); c = tex[min(511, max(0, int((1 - u[1]) * 512))), min(511, max(0, int(u[0] * 512)))]
        e = min(np.linalg.norm((np.array(p) - x) * [.55, 1.1, .5]) for x in eyes); brow = min(np.linalg.norm((np.array(p) - x - [0, .021, .012]) * [.4, 1.6, .5]) for x in eyes); c = np.clip(c, .35, 1.35) * tone
        c = c * (.25 + .75 * np.clip((e - .004) / .009, 0, 1)); k = np.clip((brow - .004) / .007, 0, 1); return c * k + (hairc * .8 + c * .2) * (1 - k)
    heads = [q for q in shown if all(face[k] for k in q)]; rest = [q for q in shown if not all(face[k] for k in q)]; ear = lambda q: 0
    v, f, _ = used(pv, heads); add(v, f, flesh, HEAD, 900, fine=.75); v, f, _ = used(pv, rest); add(v, f, flesh, 0, 330 if not jacket else 220)
    # Hair.
    style = ["short02", "short03", "short04", "short01"][i % 4] if not woman else ["short03", "short04", "short03", "short02"][i % 4]
    v, _, f, _ = h.load(f"{P}/hair/{style}/{style}.mhclo"); f = [[c[0] for c in q] for q in f]; eye = (h.joint("eye.L____head") + h.joint("eye.R____head")) / 2; v = v.copy()
    if woman:
        k = np.clip((eye[1] + .02 - v[:, 1]) / .07, 0, 1) * np.clip((eye[2] - .055 - v[:, 2]) / .05, 0, 1); v[:, 1] -= k * R.choice([.03, .10, .15]); v[:, 0] *= 1 + k * .12; v[:, 2] -= k * .012
    one = np.zeros((len(v), len(BONES))); one[:, INDEX["head"]] = 1; bald = not woman and age >= .85 and i % 2
    if not bald:
        o = mesh("hair", v, f); m = o.modifiers.new("s", "SOLIDIFY"); m.thickness = .008; m.offset = 0; m = o.modifiers.new("r", "REMESH"); m.mode = "VOXEL"; m.voxel_size = .0065; m = o.modifiers.new("l", "SMOOTH"); m.factor = .5; m.iterations = 5
        e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); v = np.array([p.co for p in e.vertices]); f = [list(p.vertices) for p in e.polygons]; bpy.data.objects.remove(o); isle = max(islands(f), key=len); v, f, _ = used(v, isle)
        lock = np.random.default_rng(i).uniform(0, 6, 8); wave = np.sin(np.arctan2(v[:, 0], v[:, 2] - eye[2] + .09) * 17 + lock[0] + 9 * v[:, 1]) + .6 * np.sin(v[:, 0] * 130 + v[:, 1] * 40 + lock[1])
        shade_ = {tuple(p): 1 + .22 * w for p, w in zip(pose.move(v, np.tile(np.eye(len(BONES))[INDEX["head"]], (len(v), 1))), wave)}; pts = np.array(list(shade_)); val = np.array(list(shade_.values()))
        one = np.zeros((len(v), len(BONES))); one[:, INDEX["head"]] = 1
        add(pose.move(v, one), f, lambda p: hairc * val[np.argmin(((pts - p) ** 2).sum(1))], HEAD, 330)
    HM, HT = pose.M["head"]; crown = HM @ np.array([0, h.v[ids][:, 1].max(), eye[2] - .095]) + HT; up = HM @ np.array([0, 1., 0]); fw = HM @ np.array([0, 0, 1.]); sd = np.array([1., 0, 0])
    def lathe(rings, colour, n=14, squash=1.16, tag=HAT):
        v, f = [], []
        for y, r, *z in rings:
            for j in range(n): t = 2 * math.pi * j / n; v.append(crown + up * y + sd * math.sin(t) * r + fw * (math.cos(t) * r * squash + (z[0] if z else 0)))
        for q in range(len(rings) - 1):
            for j in range(n): f.append([q * n + j, q * n + (j + 1) % n, (q + 1) * n + (j + 1) % n, (q + 1) * n + j])
        add(np.array(v), f, colour, tag, 999)
    hat = "cap" if role in ("line", "crew") else None if role else ["panama", None, None, "cap", None, "panama", None, None, None, "sun"][i % 10]
    if hat in ("panama", "sun"): b = .175 if hat == "panama" else .215; c = hexed("ded3b8") if hat == "panama" else hexed("e6dcc4"); lathe([(-.060, b), (-.056, b - .004), (-.052, .098), (-.048, .096)], c); lathe([(-.052, .0975), (-.026, .096)], hexed("1d2026"), tag=0 if False else HEAD); lathe([(-.026, .0955), (.018, .086), (.030, .068), (.024, .03), (.022, .001)], c)
    if hat == "cap":
        c = navy if role == "crew" else cream if role else white; lathe([(-.058, .099), (-.03, .099), (.002, .083), (.018, .05), (.023, .001)], c); v, f = [], []
        for q in range(4):
            for j in range(9): t = (j / 8 - .5) * 2.2; r = .100 + q * .024 * math.cos(t * .8); v.append(crown - up * (.056 + .004 * q + .012 * (j / 4 - 1) ** 2) + sd * math.sin(t) * r * .98 + fw * (math.cos(t) * r * 1.15))
        for q in range(3):
            for j in range(8): f.append([q * 9 + j, q * 9 + j + 1, q * 9 + j + 10, q * 9 + j + 9])
        k = len(v); v += [p - up * .003 for p in v]; f += [[c + k for c in q[::-1]] for q in f]; add(np.array(v), f, c, HAT, 999)
    if not role and i % 3 == 1:
        for x in eyes:
            o = 1 if (x - crown) @ sd > 0 else -1; m = 12; v = [x + fw * .031 + up * .002]
            for q in range(m): t = 2 * math.pi * q / m; c, s = math.cos(t), math.sin(t); c = abs(c) ** .8 * math.copysign(1, c); s = abs(s) ** .8 * math.copysign(1, s); v.append(x + sd * o * (.002 + .0255 * c) + up * (.001 + .0195 * s - .003 * c * (s < 0)) + fw * (.029 - .009 * max(0, c) ** 2 - .001 * abs(s)))
            f = [[0, 1 + q, 1 + (q + 1) % m] for q in range(m)]; b = len(v); v += [x + sd * o * .024 + up * .009 + fw * .021, x + sd * o * .024 + up * .003 + fw * .021, x + sd * o * .047 + up * .010 - fw * .07, x + sd * o * .047 + up * .006 - fw * .07]; f += [[b, b + 1, b + 3, b + 2]]
            b = len(v); v += [x - sd * o * .022 + up * .006 + fw * .030, x - sd * o * .022 + up * .002 + fw * .030, x - sd * o * .033 + up * .006 + fw * .031, x - sd * o * .033 + up * .002 + fw * .031]; f += [[b, b + 1, b + 3, b + 2]]
            add(np.array(v), f, hexed("0c0d10"), HEAD, 998)
    # Shoes.
    v, _, f, _ = h.load(f"{P}/clothes/shoes05/shoes05.mhclo"); q, g, _ = used(v, [[c[0] for c in k] for k in f]); q = pose.move(q, follow(q)); low = q[:, 1].min(); shoec = hexed("e4e2dc") if role == "crew" or i % 3 == 0 else hexed("2a2320"); add(q, g, shoec, 0, 150)
    # The seat.
    def slab(c, size, colour, bend=0):
        x, y, z = size; n = 6; v, f = [], []
        for t in range(n + 1):
            u = t / n * 2 - 1
            for p, w in ((-1, -1), (-1, 1), (1, 1), (1, -1)): v.append(np.array(c) + [u * x, p * y, w * z - bend * u * u * -1])
        for t in range(n):
            for k in range(4): j = (k + 1) % 4; f.append([t * 4 + k, t * 4 + j, t * 4 + 4 + j, t * 4 + 4 + k])
        f += [[0, 3, 2, 1], [n * 4, n * 4 + 1, n * 4 + 2, n * 4 + 3]]; add(np.array(v), f, colour, 0, 999)
    if not role: slab((0, .375, .02), (.225, .022, .21), hexed("10382c")); slab((0, .66, -.225), (.225, .19, .016), hexed("12402f"), .03)
    # Join, shade and write both levels.
    out = []; far = parts
    solid_v, solid_f = [], []
    for v, f, *_ in parts: base = len(solid_v); solid_v += [tuple(p) for p in v]; solid_f += [[k + base for k in q] for q in f]
    solid = BVHTree.FromPolygons(solid_v, solid_f); rays = []
    for j in range(72): y = (j + .5) / 36 - 1; r = math.sqrt(1 - y * y); rays.append(Vector((r * math.sin(2.4 * j), y, r * math.cos(2.4 * j))))
    lift = 0 if seated else -low
    for level in (.85, .24):
        V, F, C, T = [], [], [], []
        for v, f, colour, tag, goal, fine in parts:
            if goal == 999 and level < 1 and len(f) > 30 and tag not in (HAT, HEAD): goal = 24
            q, g = reduce(v, f, goal * level * (1 if level > .5 else fine) if goal < 998 else 400 * level); o = mesh("s", q, g, False); base = len(V)
            for p, k in zip(q, o.data.vertices):
                n = Vector(k.normal); light = total = 0
                near = solid.find_nearest(Vector(p)); n = near[1] if near[1] is not None and near[1].dot(n) > 0 else n; at = Vector(p) + n * .006
                for ray in rays:
                    w = n.dot(ray)
                    if w <= 0: continue
                    total += w; hit = solid.ray_cast(at, ray, .4)[3]; light += w * (1 if hit is None else min(1, hit * 2.6))
                c = colour(p) if callable(colour) else colour; ao = light / max(total, .001); shade = ao / (1 - .55 * float(np.max(c)) * (1 - ao))
                V.append(np.array(p) + [0, lift, 0]); C.append(np.clip(c * (.12 + .88 * shade), 0, 1) ** (1 / 2.2)); t = tag
                if role and tag in (TOP, HAT): t = 0 if tag == TOP else HEAD
                if not role and tag in (TOP, 0) and p[1] > .5:
                    # Forearms and hands clap.
                    for s, sign, name in (("R", -1, LEFT), ("L", 1, RIGHT)):
                        E, W = pose.M["fore0" + s][0] @ J["fore" + s] + pose.M["fore0" + s][1], pose.M["hand" + s][0] @ J["hand" + s] + pose.M["hand" + s][1]; d = W - E; k = (p - E) @ d / (d @ d); near_ = bf[skin_tree.find_nearest(Vector(p))[2]]
                        if k > .0 and colour is not trousers and bw[near_][:, [INDEX[b + s] for b in ("fore0", "fore1", "hand", "finger0", "finger1")]].sum(1).mean() > .5: t = name
                T.append(t)
            F += [[k + base for k in q] for q in g]
        buf = bytearray(struct.pack("<II", len(V), len(F) * 3))
        for p, c, t in zip(V, C, T): buf += struct.pack("<hhhBBBB", *(int(round(x * 10000)) for x in p), *(int(round(x * 255)) for x in c), t)
        for f in F: buf += struct.pack("<HHH", *f)
        out.append((bytes(buf), np.array(V), F, np.array(C)))
    el = {s: (pose.M["fore0" + s][0] @ J["fore" + s] + pose.M["fore0" + s][1]).round(3).tolist() for s in "RL"}; hd = (pose.M["head"][0] @ J["head"] + pose.M["head"][1]).round(3).tolist()
    print(i, role, "tris", [len(o[2]) for o in out], "elbow", el["L"], "head", hd, flush=True); return out

if __name__ == "__main__":
    D, P, OUT, what = sys.argv[1:5]
    if what == "join":
        done = [pickle.load(open(f"{OUT}/crowd-{i}.pkl", "rb")) for i in range(24)]; raw = b"".join(done[i][level][0] for level in (0, 1) for i in range(24)); open(sys.argv[5], "wb").write(gzip.compress(raw, 9, mtime=0)); print("bytes", len(raw), "gzip", len(gzip.compress(raw, 9)))
        import view
        view.reset(); from math import floor
        for level in (0, 1):
            for i in range(24):
                _, V, F, C = done[i][level]; m = bpy.data.meshes.new("f"); at = np.array([(i % 12 - 5.5) * .62, -(i // 12) * 1.15 - level * 2.4, (i // 12) * -.0]) if i < 20 else np.array([(i % 12 - 5.5) * .62, -1.35 - level * 2.4, 0]); m.from_pydata([tuple(p + at) for p in V], [], F); m.shade_smooth(); a = m.color_attributes.new("c", "FLOAT_COLOR", "POINT"); a.data.foreach_set("color", np.c_[C ** 2.2, np.ones(len(C))].reshape(-1)); o = bpy.data.objects.new("f", m); bpy.context.collection.objects.link(o)
                t = bpy.data.materials.new("m"); t.use_nodes = True; n = t.node_tree.nodes.new("ShaderNodeVertexColor"); n.layer_name = "c"; t.node_tree.links.new(n.outputs[0], t.node_tree.nodes["Principled BSDF"].inputs["Base Color"]); m.materials.append(t)
        view.shoot(f"{OUT}/crowd.png", (1.2, .6, 11), (0, -1.1, 0), lens=48, res=(2400, 1500), samples=12)
    else:
        for i in map(int, what.split(",")): pickle.dump(figure(D, P, i), open(f"{OUT}/crowd-{i}.pkl", "wb"))
