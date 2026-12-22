import math
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from body import unit, turn

def smooth(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

class Skull:
    """The head in its own frame: the middle is between the ears, at the height of the eyes."""
    def __init__(self, a, tree):
        h = a.h; self.tree = tree
        self.eye = (h.joint("eye.L____head") + h.joint("eye.R____head")) / 2 if "eye.L____head" in h.joints else h.joint("head____head") + [0, .03, .06]
        ids = sorted({c[0] for f in h.body() for c in f}); v = h.v[ids]; v = v[v[:, 1] > self.eye[1] - .01]
        self.top = v[:, 1].max(); self.back = v[:, 2].min(); self.front = v[:, 2].max(); self.side = np.abs(v[:, 0]).max()
        self.mid = np.array([0, self.eye[1], (self.front + self.back) / 2 - .004])
    def plain(self, v, f):
        """The same head with the ears pressed flat. The hair grows on this one."""
        v = np.array(v); high = v[:, 1] - self.mid[1]; near = (high > .03) & (high < .06)
        wide = np.abs(v[near, 0]).max(); z = v[:, 2] - self.mid[2]
        for i in np.where((high < .03) & (high > -.085) & (np.abs(z) < .06))[0]:
            most = wide * math.sqrt(max(.2, 1 - (z[i] / .125) ** 2)) - .0035 - .10 * max(0, -high[i] - .02); v[i, 0] = np.clip(v[i, 0], -most, most)
        self.tree = BVHTree.FromPolygons([tuple(p) for p in v], f); return v
    def polar(self, p):
        d = np.asarray(p) - self.mid; return math.atan2(d[0], d[2]), d[1]
    def hairline(self, phi):
        # Height of the lowest hair above the eyes. phi is 0 at the nose and pi at the neck.
        a = abs(phi)
        k = [(0, .078), (.35, .080), (.62, .083), (.85, .062), (1.05, .028), (1.25, .000), (1.42, -.012), (1.62, .022), (1.95, .004), (2.2, -.050), (2.6, -.078), (3.15, -.082)]
        return float(np.interp(a, [x for x, _ in k], [y for _, y in k]))
    def inside(self, p):
        phi, y = self.polar(p); return y - self.hairline(phi)
    def ray(self, origin, d, far=.3):
        """Outer surface along a direction from inside the head."""
        o = Vector(origin); d = Vector(d).normalized(); hit = self.tree.ray_cast(o + d * far, -d, far)
        return (np.array(hit[0]), np.array(hit[1])) if hit[0] else (None, None)

def scatter(skull, faces, verts, count, rng):
    """Even random points on the scalp."""
    tri = []
    for f in faces:
        p = verts[f]; c = p.mean(0)
        if c[1] < skull.mid[1] - .1 or skull.inside(c) < 0: continue
        for i in range(1, len(f) - 1): tri.append((p[0], p[i], p[i + 1]))
    tri = np.array(tri); area = np.linalg.norm(np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0]), axis=1)
    pts, tries = [], 0
    cell = {}; gap = math.sqrt(area.sum() / 2 / count) * .72
    while len(pts) < count and tries < count * 60:
        tries += 1
        t = tri[rng.choice(len(tri), p=area / area.sum())]; a, b = rng.random(2)
        if a + b > 1: a, b = 1 - a, 1 - b
        p = t[0] + (t[1] - t[0]) * a + (t[2] - t[0]) * b
        key = tuple(np.floor(p / gap).astype(int))
        if any(np.linalg.norm(p - q) < gap for dx in (-1, 0, 1) for dy in (-1, 0, 1) for dz in (-1, 0, 1) for q in cell.get((key[0] + dx, key[1] + dy, key[2] + dz), [])): continue
        cell.setdefault(key, []).append(p); pts.append(p)
    return np.array(pts)

def hair(skull, faces, verts, band, style, count, segs, rng):
    """Flat locks. Each has position, normal, direction, uv (across, along) and a seed."""
    roots = scatter(skull, faces, verts, count, rng)
    P, N, T, UV, SEED, F = [], [], [], [], [], []
    order = np.argsort(-roots[:, 1])
    for n, i in enumerate(order):
        p = roots[i].copy(); at, normal, _, _ = skull.tree.find_nearest(Vector(p)); normal = np.array(normal)
        phi, y = skull.polar(p); layer = rng.random()
        spec = style(phi, y, rng, p, skull)
        length, lift, width = spec["length"], spec["lift"] * (.45 + .8 * layer), spec["width"] * (.75 + .5 * rng.random())
        step = length / segs; d = unit(spec["comb"](p) + normal * spec["root"]); path, norms = [p - normal * .002], [normal]
        wave = rng.random() * 6.28; kink = spec["wave"]
        for k in range(segs):
            t = (k + 1) / segs
            want = spec["comb"](p); d = unit(d * spec["stiff"] + want * (1 - spec["stiff"]) + np.array([0, -spec["fall"] * t, 0]))
            side = unit(np.cross(d, normal) + 1e-9)
            q = p + d * step + side * math.sin(wave + t * 5.2) * kink * step
            at, nn, _, _ = skull.tree.find_nearest(Vector(q)); at, nn = np.array(at), np.array(nn)
            gap = float((q - at) @ nn); least = .002 + lift * math.sin(min(1, t * 1.25) * 1.45); most = least + spec["loose"] * t * t
            if band is not None:
                squeeze = band.near(q); most = most * (1 - squeeze) + .0045 * squeeze; least = min(least, most)
            if gap < least or gap > most: q = at + nn * np.clip(gap, least, most)
            d = unit(q - p); p = q; normal = unit(normal * .4 + nn * .6); path.append(p); norms.append(normal)
        base = len(P); seed = rng.random()
        spin = (rng.random() - .5) * spec["twist"]
        for k, (q, nn) in enumerate(zip(path, norms)):
            t = k / segs; dirn = unit(path[min(k + 1, segs)] - path[max(k - 1, 0)])
            across = unit(np.cross(dirn, nn)); across = unit(across * math.cos(spin) + nn * math.sin(spin)); face = unit(np.cross(across, dirn)); w = width * (.8 + .35 * math.sin(t * 2.6)) * (1 - .45 * t ** 3)
            for s in (-1, 1):
                e = q + across * w * s * .5
                P.append(band.tuck(e) if band is not None else e); N.append(unit(face * .5 + nn + across * s * .35)); T.append(dirn); UV.append((s * .5 + .5, t)); SEED.append(seed)
            if k: F.append([base + 2 * k - 2, base + 2 * k - 1, base + 2 * k + 1, base + 2 * k])
    return dict(v=np.array(P), n=np.array(N), t=np.array(T), uv=np.array(UV), seed=np.array(SEED), f=F)

class Band:
    """A cotton headband with a knot and two tails."""
    def __init__(self, skull, height, tilt, wide, puff, tails, rng):
        self.mid = skull.mid + np.array([0, height, 0]); self.up = turn(np.array([1., 0, 0]), tilt) @ np.array([0, 1., 0]); self.wide = wide
        x = np.array([1., 0, 0]); z = unit(np.cross(x, self.up)); self.x, self.z = x, z
        ring = 72; prof = [(-.5, .0), (-.47, .75), (-.25, 1.05), (0, 1.0), (.25, 1.05), (.47, .75), (.5, .0)]
        V, F = [], []; r0 = []
        for i in range(ring):
            a = 2 * math.pi * i / ring; d = z * math.cos(a) + x * math.sin(a)
            rs = []
            for o in (-.45, -.2, 0, .2, .45):
                hit, _ = skull.ray(self.mid + self.up * o * wide, d); rs.append(np.linalg.norm(hit - self.mid - self.up * o * wide) if hit is not None else .09)
            r0.append(rs)
        r0 = np.array(r0)
        for _ in range(3): r0 = np.maximum(r0, (np.roll(r0, 1, 0) + np.roll(r0, -1, 0)) / 2)
        self.r0, self.puff = r0, puff
        for i in range(ring):
            a = 2 * math.pi * i / ring; d = z * math.cos(a) + x * math.sin(a); back = smooth(-math.cos(a), .1, .8)
            under = .0015 + puff * smooth(-math.cos(a), -.55, .2)
            for o, k in prof:
                r = np.interp(o, (-.45, -.2, 0, .2, .45), r0[i]); w = wide * (1 - .16 * back)
                crease = .0009 * math.sin(a * 23 + o * 9) + .0007 * math.sin(a * 41 - o * 14)
                V.append(self.mid + self.up * o * w + d * (r + under + .0042 * k + crease * k))
            for j in range(len(prof) - 1):
                p, q = i * len(prof), ((i + 1) % ring) * len(prof); F.append([p + j, q + j, q + j + 1, p + j + 1])
        kind = [0.] * len(V)
        if tails:
            back = np.array(V[(ring // 2) * len(prof) + 3])
            def blob(c, sx, sy, sz):
                b = len(V)
                for i in range(9):
                    for j in range(14):
                        t, p = math.pi * i / 8, 2 * math.pi * j / 14; w = 1 + .1 * math.sin(p * 3 + i)
                        V.append(c + np.array([math.sin(t) * math.cos(p) * sx * w, math.cos(t) * sy, math.sin(t) * math.sin(p) * sz * w])); kind.append(0.)
                        if i: F.append([b + (i - 1) * 14 + j, b + (i - 1) * 14 + (j + 1) % 14, b + i * 14 + (j + 1) % 14, b + i * 14 + j])
            blob(back + [0, -.002, -.006], .019, .016, .012)
            self.knot = back
            for s in (-1, 1):
                b = len(V); n = 12; L = tails * (1 + .12 * s)
                for i in range(n + 1):
                    t = i / n; y = -t * L; c = back + np.array([s * (.006 + .026 * t ** .8) + .004 * math.sin(t * 7 + s), y - .006, -.012 - .018 * math.sin(t * 2.2) - .006 * math.sin(t * 8 + s)])
                    w = .011 + .007 * smooth(t, 0, .35); tw = .5 * math.sin(t * 3 + s)
                    for u in (-1, -.5, 0, .5, 1):
                        V.append(c + np.array([u * w * math.cos(tw), 0, u * w * math.sin(tw) + .003 * math.cos(u * 3)])); kind.append(t)
                    if i:
                        for u in range(4): F.append([b + (i - 1) * 5 + u, b + (i - 1) * 5 + u + 1, b + i * 5 + u + 1, b + i * 5 + u])
        self.v, self.f, self.sway = np.array(V), F, np.array(kind)
    def tuck(self, p):
        """Keep a hair point under the band, and let it swell at the edges."""
        d = p - self.mid; o = float(d @ self.up) / self.wide; flat = d - self.up * (d @ self.up); r = np.linalg.norm(flat)
        if abs(o) > .95: return p
        a = math.atan2(float(d @ self.x), float(d @ self.z)); k = (a / (2 * math.pi) % 1) * len(self.r0); i = int(k) % len(self.r0); j = (i + 1) % len(self.r0)
        row = self.r0[i] + (self.r0[j] - self.r0[i]) * (k - int(k)); base = np.interp(o, (-.45, -.2, 0, .2, .45), row)
        most = base + .0012 + self.puff * smooth(-math.cos(a), -.55, .2) + max(0, abs(o) - .47) * self.wide * 1.1
        return p if r <= most else p - flat / r * (r - most)
    def near(self, p):
        o = abs(float((p - self.mid) @ self.up)) / self.wide; return 1 - smooth(o, .42, .72)

def long_hair(phi, y, rng, p, skull):
    back = smooth(abs(phi), 1.2, 2.4); low = smooth(-y, -.02, .06)
    def comb(q):
        ph, yy = skull.polar(q); away = np.array([math.sin(ph) * .4, -.12 - .75 * smooth(abs(ph), 1.1, 2.4) , -1. + .55 * smooth(abs(ph), 1.6, 2.8)])
        return unit(away)
    return dict(length=.115 + .05 * rng.random() - .055 * low - .02 * (1 - back), lift=.013 + .007 * back, width=.0105, root=.35, wave=.55, stiff=.5, fall=.45, loose=.022, twist=.9, comb=comb)

def short_hair(phi, y, rng, p, skull):
    low = smooth(-y, -.05, .05); front = smooth(math.cos(phi), .2, .9) * smooth(y, .05, .09)
    part = 1 if rng.random() < .82 else -1
    def comb(q):
        ph, yy = skull.polar(q); s = math.sin(ph)
        return unit(np.array([.35 * part * front + s * .25, -.1 - .85 * smooth(abs(ph), .9, 1.6) + .2 * front, -.8 + .45 * smooth(abs(ph), 1.8, 2.9)]))
    return dict(length=(.062 + .025 * rng.random()) * (1 - .52 * low), lift=.010 + .008 * front, width=.009, root=.55 + .5 * front, wave=.5, stiff=.58, fall=.25, loose=.012, twist=1.1, comb=comb)
