"""Joins body, clothes and hair of one player into one packed mesh."""
import sys; sys.path.insert(0, __file__.rsplit("/",1)[0])
import numpy as np, pickle, math, json, time
from body import *; from cloth import *; import head, people
D, P, OUT, who = sys.argv[1:5]; lefty = who == "A"
BONES = BONES + FREE + ["tail"]; INDEX.update({n: i for i, n in enumerate(BONES)}); TAIL = INDEX["tail"]
a = people.make(who, D); h = a.h
W = np.hstack([a.free_hand(), np.zeros((len(a.w), 1))])
body = [[c[0] for c in q] for q in h.body()]
bv, bf, ids = used(h.v, body); bw = W[ids]
tree = BVHTree.FromPolygons([tuple(p) for p in bv], bf)

def normals(v, f):
    n = np.zeros_like(v)
    for q in f:
        p = v[q]; m = np.cross(p[2] - p[0], p[-1] - p[1] if len(q) > 3 else p[2] - p[1]); n[q] += m
    return n / (np.linalg.norm(n, axis=1, keepdims=True) + 1e-12)
def edges(f):
    e = {}
    for q in f:
        for i, j in zip(q, q[1:] + q[:1]): e.setdefault((min(i, j), max(i, j)), []).append((i, j))
    return e
def loops(f):
    """Border loops, in the winding order of the faces."""
    nxt = {d[0][0]: d[0][1] for d in edges(f).values() if len(d) == 1}; out = []
    while nxt:
        s, n = nxt.popitem(); L = [s]
        while n != s and n in nxt: L.append(n); n = nxt.pop(n)
        out.append(L)
    return sorted(out, key=len, reverse=True)
def spread(v, f, x, times):
    """Average a value with the neighbours."""
    e = np.array(list(edges(f))); 
    for _ in range(times):
        s = np.zeros_like(x); c = np.zeros((len(v), 1))
        np.add.at(s, e[:, 0], x[e[:, 1]]); np.add.at(s, e[:, 1], x[e[:, 0]]); np.add.at(c, e[:, 0], 1); np.add.at(c, e[:, 1], 1)
        x = x * .4 + s / np.maximum(c, 1) * .6
    return x
def follow(v, only=None):
    """Bone weights from the nearest skin."""
    out = np.zeros((len(v), len(BONES)))
    for i, p in enumerate(v):
        at, _, k, _ = tree.find_nearest(Vector(p)); q = bf[k]; d = 1 / (np.linalg.norm(bv[q] - np.array(at), axis=1) + 1e-4); out[i] = (bw[q] * (d / d.sum())[:, None]).sum(0)
    return out

class Part:
    def __init__(self): self.v, self.n, self.w, self.f, self.x, self.uv, self.t = [], [], [], [], [], [], []; self.count = 0
    def add(self, v, f, w, x, uv=None, n=None, t=None):
        base = self.count; v = np.asarray(v, float); self.count += len(v)
        self.v.append(v); self.n.append(normals(v, f) if n is None else n); self.w.append(w); self.x.append(x)
        self.uv.append(np.zeros((len(v), 2)) if uv is None else uv); self.t.append(np.zeros_like(v) if t is None else t)
        self.f += [[i + base for i in q] for q in f]
    def done(self):
        for k in ("v", "n", "w", "x", "uv", "t"): setattr(self, k, np.concatenate(getattr(self, k)))
        return self

JERSEY, WOVEN, TERRY, TRIM = 0, 1, 2, 3
cloth = Part()
def extra(n, **k):
    x = np.zeros((n, 4)); x[:, 0] = 1
    for i, name in enumerate(("ao", "kind", "hem", "sway")):
        if name in k: x[:, i] = k[name]
    return x

def garment(v, f, kind, sway):
    """A garment with folded hems."""
    v = np.array(v, float)
    def out(v, f):
        """Turn the faces to the outside."""
        n = normals(v, f); s = 0
        for i in range(0, len(v), 7):
            at, m, _, _ = tree.find_nearest(Vector(v[i])); s += n[i] @ np.array(m)
        return f if s > 0 else [q[::-1] for q in f]
    f = out(v, f); L = loops(f)
    near = np.full(len(v), 9.)
    for loop in L:
        p = v[loop]
        for i in range(0, len(v), 400): near[i:i + 400] = np.minimum(near[i:i + 400], np.linalg.norm(v[i:i + 400, None] - p[None], axis=2).min(1))
    # Iron the hems.
    rim = np.zeros(len(v), bool); rim[[i for l in L for i in l]] = True
    for step in range(14):
        soft = spread(v, f, v, 1); k = (np.clip(1 - near / .03, 0, 1) * .8)[:, None] * ~rim[:, None]; v = v + (soft - v) * k
        for loop in L: q = v[loop]; v[loop] = q * .4 + (np.roll(q, 1, 0) + np.roll(q, -1, 0)) * .3
    for i in np.where(near < .03)[0]:
        at, m, _, _ = tree.find_nearest(Vector(v[i])); g = (Vector(v[i]) - at).dot(m)
        if g < .004: v[i] = np.array(at + m * .004)
    n = normals(v, f); w = spread(v, f, follow(v), 14)
    hem = np.clip(near / .04, 0, 1); V, N, WW, F, H = [v], [n], [w], list(f), [hem]; total = len(v); own = BVHTree.FromPolygons([tuple(x) for x in v], f)
    for loop in L:
        m = len(loop); p, q = v[loop], n[loop]; tangent = np.roll(p, -1, 0) - np.roll(p, 1, 0); up = np.cross(q, tangent); up /= np.linalg.norm(up, axis=1, keepdims=True) + 1e-9
        # The folded part follows the inside of the garment.
        inside = p + up * .016 - q * .0034
        for i in range(m):
            at, nn, _, _ = own.find_nearest(Vector(p[i] + up[i] * .016)); nn = np.array(nn); nn = nn if nn @ q[i] > 0 else -nn; inside[i] = np.array(at) - nn * .0036
        rows = [(p - up * .0012 - q * .0004, -up), (p - up * .0008 - q * .0022, unit_rows(-up - q)), (inside, -q)]
        base = [np.array(loop)]
        for r, nn in rows: V.append(r); N.append(nn); WW.append(w[loop]); H.append(np.zeros(m)); base.append(np.arange(total, total + m)); total += m
        for r in range(3):
            A, B = base[r], base[r + 1]
            for i in range(m): j = (i + 1) % m; F.append([int(A[j]), int(A[i]), int(B[i]), int(B[j])])
    V, N, WW, H = np.concatenate(V), np.concatenate(N), np.concatenate(WW), np.concatenate(H)
    return V, F, WW, N, extra(len(V), kind=kind, hem=H, sway=sway(V)), L, v, n
def unit_rows(x): return x / (np.linalg.norm(x, axis=1, keepdims=True) + 1e-12)

shirt, shorts = (pickle.load(open(f"{OUT}/{who}-{k}.pkl", "rb")) for k in ("shirt", "shorts"))
hem = -.40 if lefty else -.30
# Iron the place between the legs, where the simulation makes small knots.
sv0, sf0 = np.array(shorts[0]), shorts[1]; knot = (np.exp(-(sv0[:, 0] / .05) ** 2) * np.clip((-.0 - sv0[:, 1]) / .03, 0, 1))[:, None]
for _ in range(30): sv0 = sv0 + (spread(sv0, sf0, sv0, 1) - sv0) * knot
# Room for the knee below a long hem.
for i, p in enumerate(sv0):
    s = "L" if p[0] > 0 else "R"; c, d = a.joints()["thigh" + s], a.joints()["shin" + s]; t = (p[1] - c[1]) / (d[1] - c[1]); r = (p - c - (d - c) * t) * [1, 0, 1]; sv0[i] = p + unit(r) * (.016 if lefty else .006) * np.clip((t - .55) / .4, 0, 1) * (1.3 if r[2] > 0 else .6)
shorts = (sv0, sf0)
V, F, WW, N, X, _, bottom, _ = garment(*shorts, WOVEN, lambda v: np.clip((-.06 - v[:, 1]) / (-.06 - hem), 0, 1) ** 1.3)
# The shorts stay with the thigh when the knee bends.
for s in "RL": WW[:, INDEX["thigh1" + s]] += WW[:, INDEX["shin" + s]]; WW[:, INDEX["shin" + s]] = 0
under = BVHTree.FromPolygons([tuple(p) for p in bottom], shorts[1]); shorts_w = WW[:len(bottom)]
def over(v, gap):
    """Keep the shirt outside the shorts."""
    v = np.array(v)
    for i in np.where(v[:, 1] < .11)[0]:
        out = np.array([v[i, 0], 0, v[i, 2] - .0]); out /= np.linalg.norm(out) + 1e-9; far = under.ray_cast(Vector(v[i] + out * .3), Vector(-out), .32)
        if far[0]:
            want = np.array(far[0]) + out * gap
            if (want - v[i]) @ out > 0: v[i] = want
    return v
sv0, sf0 = np.array(shirt[0]), shirt[1]
for _ in range(3): sv0 = over(sv0, .014); low = np.clip((.13 - sv0[:, 1]) / .05, 0, 1)[:, None]; sv0 = sv0 + (spread(sv0, sf0, sv0, 2) - sv0) * low
shirt = (over(sv0, .012), sf0); hang = shirt[0][:, 1].min()
# The part of the shorts below the shirt is not visible.
lid = BVHTree.FromPolygons([tuple(p) for p in shirt[0]], sf0); covered = np.array([p[1] > hang + .05 and lid.ray_cast(Vector(p + n * .001), Vector(n), .12)[0] is not None for p, n in zip(V, N)])
e = np.array(list(edges(F)))
# It lies closer to the body there, so it cannot cut through the shirt.
V = V - N * (spread(V, F, covered.astype(float)[:, None], 3) * .009)
for _ in range(5): bare = ~covered; g = bare.copy(); g[e[:, 0]] |= bare[e[:, 1]]; g[e[:, 1]] |= bare[e[:, 0]]; covered = ~g
F = [q for q in F if not all(covered[i] for i in q)]; cloth.add(V, F, WW, X, n=N); shorts_full = (V, F)
V, F, WW, N, X, L, sv, sn = garment(*shirt, JERSEY, lambda v: np.clip((.26 - v[:, 1]) / .34, 0, 1) ** 1.4 * (np.abs(v[:, 0]) < .3)); 
for i in np.where(V[:, 1] < .16)[0]:
    at, _, k, _ = under.find_nearest(Vector(V[i])); share = min(1, (.16 - V[i, 1]) / .13); q = shorts[1][k]; d = 1 / (np.linalg.norm(bottom[q] - np.array(at), axis=1) + 1e-4); WW[i] = WW[i] * (1 - share) + (shorts_w[q] * (d / d.sum())[:, None]).sum(0) * share
m = len(sv); low = np.clip((.18 - sv[:, 1]) / .06, 0, 1)[:, None]; WW[:m] = WW[:m] * (1 - low) + spread(sv, shirt[1], WW[:m], 2) * low
for i in range(m, len(V)): WW[i] = WW[np.argmin(((sv - V[i]) ** 2).sum(1))]
cloth.add(V, F, WW, X, n=N); shirt_full = (V, F)
neck = max((l for l in L if len(l) > 12), key=lambda l: sv[l][:, 1].mean()); ring = sv[neck]
def rib(ring, outward, wide, thick, kind, close=True):
    """A flat strip along a line."""
    m = len(ring); t = unit_rows(np.roll(ring, -1, 0) - np.roll(ring, 1, 0)); V = []; prof = [(-.5, -.3), (-.5, .7), (0, 1.), (.5, .7), (.5, -.3)]
    for i in range(m):
        o = outward[i]; s = np.cross(o, t[i])
        for y, k in prof: V.append(ring[i] + s * y * wide + o * thick * k)
    k = len(prof); F = [[i * k + j, ((i + 1) % m) * k + j, ((i + 1) % m) * k + j + 1, i * k + j + 1] for i in range(m if close else m - 1) for j in range(k - 1)]
    return np.array(V), F
def smooth_ring(r, times):
    for _ in range(times): r = r * .5 + (np.roll(r, 1, 0) + np.roll(r, -1, 0)) * .25
    return r
def resample(r, n):
    d = np.r_[0, np.cumsum(np.linalg.norm(np.roll(r, -1, 0) - r, axis=1))]; r = np.r_[r, r[:1]]; s = np.linspace(0, d[-1], n, endpoint=False)
    return np.stack([np.interp(s, d, r[:, k]) for k in range(3)], 1)
mid = ring.mean(0); r = smooth_ring(resample(ring, 72), 14 if lefty else 4); flat = r - mid; flat[:, 1] = 0; o = unit_rows(flat + np.array([0, .035, 0]))
if lefty: V, F = rib(r + o * .0030, o, .016, .0024, TRIM)
else:
    # A soft collar that folds over, with two points at the front.
    ang = np.arctan2(flat[:, 0], flat[:, 2]); order = np.argsort(np.where(ang < 0, ang + 2 * math.pi, ang)); r, o, ang = r[order], o[order], ang[order]
    keep = np.abs(ang) > .16; r, o, ang = r[keep], o[keep], ang[keep]; front = np.clip((1.25 - np.abs(ang)) / 1.0, 0, 1); front = front * front * (3 - 2 * front)
    V = []; flat = unit_rows(np.stack([o[:, 0], 0 * ang, o[:, 2]], 1)); k = 8
    for i in range(len(r)):
        rise = .026 - .012 * front[i]; fall = .040 + .026 * front[i]; p = r[i]; e = flat[i]
        for up, off in ((-.004, .0005), (rise * .5, -.002), (rise * .95, -.0015), (rise * 1.06, .002), (rise * .9, .0055), (rise - fall * .45, .010), (rise - fall * .9, .0165 - .002 * front[i]), (rise - fall, .0165 - .002 * front[i])):
            q = p + np.array([0, up, 0]) + e * off
            at, nn, _, d = tree.find_nearest(Vector(q)); g = (Vector(q) - at).dot(nn)
            if up < rise * .8 and off > .004 and g < .012: q = np.array(at) + np.array(nn) * .012
            V.append(q)
    V = np.array(V); F = [[i * k + j, (i + 1) * k + j, (i + 1) * k + j + 1, i * k + j + 1] for i in range(len(r) - 1) for j in range(k - 1)]
n = normals(V, F); 
if np.sum(n * (V - V.mean(0)) * [1, 0, 1]) < 0: F = [q[::-1] for q in F]; n = -n
cloth.add(V, F, spread(V, F, follow(V), 8), extra(len(V), kind=TRIM, hem=.8), n=n)
if not lefty:
    # The placket and two buttons.
    V, F = [], []; st = BVHTree.FromPolygons([tuple(p) for p in shirt[0]], shirt[1]); top = ring[:, 1][np.abs(ring[:, 0]) < .03].min()
    for i in range(12):
        for j in range(5):
            q = Vector(((j / 4 - .5) * .03, top + .004 - i / 11 * .13, .4)); hit = st.ray_cast(q, Vector((0, 0, -1)), 1); z = hit[0].z if hit[0] else (V[-1][2] if V else ring[:, 2].max()); V.append(np.array([q.x, q.y, z + (.0028 if 0 < j < 4 else -.001)]))
            if i and j: b = i * 5 + j; F.append([b - 6, b - 1, b, b - 5])
    V = np.array(V); V[:, 2] = np.maximum(V[:, 2], np.interp(V[:, 1], [top - .13, top], [0, 0])); n = normals(V, F)
    if n[:, 2].mean() < 0: F = [q[::-1] for q in F]; n = -n
    cloth.add(V, F, spread(V, F, follow(V), 4), extra(len(V), kind=TRIM, hem=.8), n=n)
    for y in (.035, .09):
        c = np.array([0, top - y, np.interp(-(top - y), -V[2::5, 1], V[2::5, 2]) + .0012]); B, G = [c + [0, 0, .0016]], []
        for i in range(12): t = i / 12 * 2 * math.pi; B += [c + [math.cos(t) * .0046, math.sin(t) * .0046, .0014], c + [math.cos(t) * .0056, math.sin(t) * .0056, -.0006]]
        for i in range(12): j = (i + 1) % 12; G += [[0, 1 + 2 * i, 1 + 2 * j], [1 + 2 * i, 2 + 2 * i, 2 + 2 * j, 1 + 2 * j]]
        B = np.array(B); cloth.add(B, G, np.repeat(follow(c[None]), len(B), 0), extra(len(B), kind=TRIM, hem=.3))

# Wristbands.
J = a.joints()
for s in "RL":
    p0, p1 = J["fore" + s], J["hand" + s]; d = unit(p1 - p0); ax = unit(np.cross(d, [0, 0, 1])); az = np.cross(ax, d); V, F = [], []; ring_n = 40; wide = .078 if s == a.racquet else .06
    prof = [(-.5, -.2), (-.49, .6), (-.4, 1.), (0, 1.12), (.4, 1.), (.49, .6), (.5, -.2)]; at = p1 - d * (wide / 2 + .012)
    R = np.zeros((ring_n, len(prof)))
    for i in range(ring_n):
        t = 2 * math.pi * i / ring_n; e = ax * math.cos(t) + az * math.sin(t)
        for j, (o, k) in enumerate(prof):
            c = at + d * o * wide * .96; hit = tree.ray_cast(Vector(c + e * .09), Vector(-e), .09); R[i, j] = np.linalg.norm(np.array(hit[0]) - c) if hit[0] else .03
    R = np.maximum(R, (np.roll(R, 1, 0) + np.roll(R, -1, 0)) / 2)
    for i in range(ring_n):
        t = 2 * math.pi * i / ring_n; e = ax * math.cos(t) + az * math.sin(t)
        for j, (o, k) in enumerate(prof): V.append(at + d * o * wide + e * (R[i, j] + .0012 + .0042 * k + .0005 * math.sin(t * 9 + j)))
    k = len(prof); F = [[i * k + j, ((i + 1) % ring_n) * k + j, ((i + 1) % ring_n) * k + j + 1, i * k + j + 1] for i in range(ring_n) for j in range(k - 1)]; V = np.array(V); n = normals(V, F)
    if np.sum(n * (V - at)) < 0: F = [q[::-1] for q in F]; n = -n
    cloth.add(V, F, spread(V, F, follow(V), 6), extra(len(V), kind=TERRY, hem=.9), n=n)

# Head.
rng = np.random.default_rng(5); sk = head.Skull(a, tree); hv = sk.plain(bv, bf); sk.tree = tree
band = head.Band(sk, .062, -.16, .05 if lefty else .042, .006, .13 if lefty else .07, rng)
n = normals(band.v, band.f); one = np.zeros((len(band.v), len(BONES))); sway = band.sway ** .6; one[:, INDEX["head"]] = 1 - sway; one[:, TAIL] = sway
ringside = band.sway == 0
if np.sum((n * (band.v - band.mid))[ringside]) < 0: band.f = [q[::-1] for q in band.f]; n = -n
cloth.add(band.v, band.f, one, extra(len(band.v), kind=TERRY, hem=.9, sway=band.sway), n=n)
sk.tree = BVHTree.FromPolygons([tuple(p) for p in hv], bf)
hr = head.hair(sk, bf, hv, band, head.long_hair if lefty else head.short_hair, 1000 if lefty else 1050, 6 if lefty else 5, rng)
hair = Part(); t = hr["uv"][:, 1]; one = np.zeros((len(hr["v"]), len(BONES))); low = np.clip((sk.mid[1] - .03 - hr["v"][:, 1]) / .12, 0, 1); loose = (t ** 1.5) * low * (.5 if lefty else .15)
one[:, INDEX["head"]] = 1 - loose; one[:, TAIL] = loose
x = np.zeros((len(t), 4)); x[:, 1] = hr["seed"]; x[:, 2] = low; hair.add(hr["v"], hr["f"], one, x, uv=hr["uv"], n=hr["n"], t=hr["t"])

# Shoes and socks.
import shoe as cobbler
def corners(v, vt, f):
    """One vertex for each pair of position and texture point."""
    at, V, T, F, src = {}, [], [], [], []
    for q in f:
        r = []
        for c in q:
            if c not in at: at[c] = len(V); V.append(v[c[0]]); T.append(vt[c[1]]); src.append(c[0])
            r.append(at[c])
        F.append(r)
    return np.array(V), np.array(T), F, np.array(src)
shoe = Part(); solid_feet = []
for s, sign in (("R", -1), ("L", 1)):
    side = bv[:, 0] * sign > 0; foot = cobbler.Foot(tree, bv, (bw[:, INDEX["foot" + s]] + bw[:, INDEX["toe" + s]]) * side, J["foot" + s], J["toe" + s], sign)
    v, f, uv, kind, along = cobbler.shoe(foot); n = normals(v, f)
    # The shoe bends only at the toes.
    at = float(foot.local(J["toe" + s])[2] + .0105) / (foot.length + .021); toe = np.clip((along - at + .05) / .16, 0, 1); toe = toe * toe * (3 - 2 * toe); w = np.zeros((len(v), len(BONES))); w[:, INDEX["foot" + s]] = 1 - toe; w[:, INDEX["toe" + s]] = toe
    x = np.zeros((len(v), 4)); x[:, 1] = kind / 4; shoe.add(v, f, w, x, uv=uv, n=n); solid_feet.append((v, f))
    v, f, rib = cobbler.sock(foot, J["foot" + s], J["shin" + s]); n = normals(v, f)
    if np.sum(n * (v - v.mean(0)) * [1, 0, 1]) < 0: f = [q[::-1] for q in f]; n = -n
    cloth.add(v, f, spread(v, f, follow(v), 10), extra(len(v), kind=4, hem=rib), n=n); solid_feet.append((v, f))
    top = float(v[:, 1].max()); print("foot", s, "length", round(foot.length, 3), "half", round(foot.half, 3), "sock top", round(top, 3))

# Eyes.
v, vt, f, _ = h.load(f"{P}/eyes/low-poly/low-poly.mhclo"); fp = [[c[0] for c in q] for q in f]; o = mesh("eye", v, fp); 
V, T, F, src = corners(v, vt, f); one = np.zeros((len(V), len(BONES))); one[:, INDEX["head"]] = 1
eye = Part(); eye.add(V, F, one, extra(len(V)), uv=T, n=normals(v, fp)[src])

# Skin. Faces under the clothes go away, except near the borders.
cover = [BVHTree.FromPolygons([tuple(p) for p in q], g) for q, g in (shirt, shorts)]; vn = normals(bv, bf); hid = np.zeros(len(bv), bool)
for i, (p, m) in enumerate(zip(bv, vn)):
    q = Vector(p + m * .0005); most = .075
    for tr in cover:
        good = sum(1 for d in (m, unit(m + [0, .7, 0]), unit(m - [0, .7, 0]), unit(m + [.6, 0, 0]), unit(m - [.6, 0, 0])) if tr.ray_cast(q, Vector(d), most * 1.4)[0]); hid[i] |= good >= 5
# The shoes and socks hide the feet completely.
hid |= (bw[:, [INDEX[k + s] for k in ("foot", "toe") for s in "RL"]].sum(1) > .3) | ((bv[:, 1] < top - .012) & (np.abs(bv[:, 0]) < .4))
# Legs are a little thinner inside the shorts.
leg = BVHTree.FromPolygons([tuple(p) for p in shorts[0]], shorts[1]); inside = np.array([p[1] < -.12 and leg.ray_cast(Vector(p), Vector(unit(m * [1, 0, 1])), .09)[0] is not None for p, m in zip(bv, vn)]).astype(float)[:, None]
bv = bv - vn * spread(bv, bf, inside, 3) * .010
e = np.array(list(edges(bf)))
for _ in range(2):
    shown = ~hid; grow = shown.copy(); grow[e[:, 0]] |= shown[e[:, 1]]; grow[e[:, 1]] |= shown[e[:, 0]]; hid = ~grow
faces = [q for q, g in zip(h.body(), bf) if not all(hid[i] for i in g)]
back = {v: k for k, v in enumerate(ids)}; faces = [[(back[c[0]], c[1]) for c in q] for q in faces]
V, T, F, src = corners(bv, h.vt, faces); skin = Part(); x = np.zeros((len(V), 4))
scalp = np.array([np.clip(sk.inside(p) / .012 + .5, 0, 1) if p[1] > sk.mid[1] - .1 else 0 for p in V]); x[:, 1] = scalp
skin.add(V, F, bw[src], x, uv=T, n=vn[src])
# Lips, ears and nose let more light through.
parts = dict(skin=skin, cloth=cloth, shoe=shoe, hair=hair, eye=eye)
for p in parts.values(): p.done()

# Shade in folds and gaps.
clock = time.time(); every, faces, base = [], [], 0
for name in ("skin", "cloth", "shoe"): every.append(parts[name].v); faces += [[i + base for i in q] for q in parts[name].f]; base += len(parts[name].v)
solid = BVHTree.FromPolygons([tuple(p) for p in np.concatenate(every)], faces)
k = 40; g = (1 + 5 ** .5) / 2; z = np.sqrt((np.arange(k) + .5) / k); th = 2 * math.pi * np.arange(k) / g; rr = np.sqrt(1 - z * z); dirs = np.stack([rr * np.cos(th), rr * np.sin(th), z], 1)
def shade(p, far=.11):
    out = np.zeros(len(p.v))
    for i, (v, m) in enumerate(zip(p.v, p.n)):
        u = unit(np.cross(m, [0, 1, 0] if abs(m[1]) < .9 else [1, 0, 0])); q = np.cross(m, u); s = 0; at = Vector(v + m * .0025)
        for d in dirs @ np.stack([u, q, m]):
            hit = solid.ray_cast(at, Vector(d), far)
            s += 1 if hit[0] is None else (hit[3] / far) ** 1.2 * .8
        out[i] = s / k
    return out
for name in ("skin", "cloth", "shoe"): parts[name].x[:, 0] = shade(parts[name])
# The skin inside a sock is black. That must not show above the edge.
p = parts["skin"]; low = p.v[:, 1] < top + .03; p.x[low, 0] = np.maximum(p.x[low, 0], .66)
# Hair is darker near the head and under other hair.
hp = parts["hair"]; ht = BVHTree.FromPolygons([tuple(p) for p in hp.v], hp.f)
some = dirs[::2]
for i, (v, m) in enumerate(zip(hp.v, hp.n)):
    u = unit(np.cross(m, [0, 1, 0] if abs(m[1]) < .9 else [1, 0, 0])); q = np.cross(m, u); at = Vector(v + m * .002)
    hp.x[i, 0] = np.mean([1 if ht.ray_cast(at, Vector(d), .05)[0] is None else .25 for d in some @ np.stack([u, q, m])])
print(who, {k: (len(p.v), len(p.f)) for k, p in parts.items()}, "shade", round(time.time() - clock, 1))
joints = {k: v.tolist() for k, v in J.items()}; joints["tail"] = band.knot.tolist()
pickle.dump(dict(parts={k: dict(v=p.v, n=p.n, w=p.w, x=p.x, uv=p.uv, t=p.t, f=p.f) for k, p in parts.items()}, joints=joints,
    grip={k: v.tolist() for k, v in a.grip.items()}, palm={k: v.tolist() for k, v in a.palm.items()}, bones=BONES, lefty=lefty), open(f"{OUT}/{who}-all.pkl", "wb"))
import view
view.reset(); tex = f"{P}/skins/young_caucasian_male/young_lightskinned_male_diffuse.png"
for k, p in parts.items(): view.add(k, p.v, [[(i, i) for i in q] for q in p.f], p.uv, image=dict(skin=tex, eye=f"{P}/eyes/materials/brown_eye.png").get(k), color=(.03, .02, .012, 1) if k == "hair" else (.85, .85, .84, 1))
c = np.array([0, .42, 0])
view.shoot(f"{OUT}/{who}p0.png", c + [.5, .15, 1.9], c, lens=52, res=(800, 900), samples=14); view.shoot(f"{OUT}/{who}p1.png", c + [-.9, .2, -1.8], c, lens=52, res=(800, 900), samples=14)
at = np.mean([J["footL"], J["footR"]], 0) + [0, .0, .05]
view.shoot(f"{OUT}/{who}f0.png", at + [.45, .35, .75], at, lens=60, res=(1000, 800), samples=14); view.shoot(f"{OUT}/{who}f1.png", at + [-.75, .12, -.35], at, lens=60, res=(1000, 800), samples=14)
