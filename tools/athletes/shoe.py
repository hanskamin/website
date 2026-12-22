"""A tennis shoe and a ribbed sock, fitted to one foot."""
import math, numpy as np
from mathutils import Vector
UPPER, RUBBER, LACE, LINING = 0, 1, 2, 3
unit = lambda x: x / (np.linalg.norm(x, axis=-1, keepdims=True) + 1e-12)
ease = lambda x, a, b: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))

def closed(points, n):
    """An even, smooth closed curve through some points."""
    p = np.asarray(points, float); m = len(p); out = []
    for i in range(m):
        a, b, c, d = p[(i - 1) % m], p[i], p[(i + 1) % m], p[(i + 2) % m]
        for t in np.arange(40) / 40: out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out)

class Foot:
    """Local frame: X to the outside of the foot, Y up, Z to the toes."""
    def __init__(self, tree, v, weight, heel, toe, side):
        self.tree, self.side = tree, side; pts = v[weight > .5]; fz = unit(np.array([toe[0] - heel[0], 0, toe[2] - heel[2]])); fx = np.array([fz[2], 0, -fz[0]]) * side; self.R = np.stack([fx, [0, 1., 0], fz], 1)
        q = pts @ self.R; low = q[:, 1] < q[:, 1].min() + .05; z0, z1 = q[low][:, 2].min(), q[low][:, 2].max(); self.length = z1 - z0; k = (q[:, 2] - z0) / self.length
        ball = q[low & (abs(k - .70) < .06)]; back = q[low & (k < .16)]; self.half = (ball[:, 0].max() - ball[:, 0].min()) / 2; cb, ch = (ball[:, 0].max() + ball[:, 0].min()) / 2, (back[:, 0].max() + back[:, 0].min()) / 2
        # Aim the frame from the centre of the heel to the centre of the ball.
        a = math.atan2(cb - ch, .62 * self.length); c, s = math.cos(a), math.sin(a); self.R = self.R @ np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]); q = pts @ self.R; low = q[:, 1] < q[:, 1].min() + .05
        self.o = np.array([(q[low & (q[:, 2] < q[low][:, 2].min() + .16 * self.length)][:, 0]).mean(), q[:, 1].min(), q[low][:, 2].min()]); self.length = q[low][:, 2].max() - self.o[2]
    def world(self, p): return (np.asarray(p, float) + self.o) @ self.R.T
    def local(self, p): return np.asarray(p, float) @ self.R - self.o
    def top(self, x, z, height=.2):
        """Height of the skin above a point."""
        hit = self.tree.ray_cast(Vector(self.world([x, height, z])), Vector((0, -1, 0)), height)[0]; return self.local(np.array(hit))[1] if hit else None
    def clear(self, p, gap, times=1):
        p = np.array(p)
        for i, q in enumerate(self.world(p)):
            at, n, _, _ = self.tree.find_nearest(Vector(q)); g = (Vector(q) - at).dot(n)
            if g < gap: p[i] = self.local(np.array(at + n * gap))
        return p

def grid(rows, m, base=0, close=True, flip=False):
    out = []
    for r in range(rows - 1):
        for i in range(m if close else m - 1):
            j = (i + 1) % m; q = [base + r * m + i, base + r * m + j, base + (r + 1) * m + j, base + (r + 1) * m + i]; out.append(q[::-1] if flip else q)
    return out

def shoe(foot):
    """Returns points, faces, texture points, material and position along the shoe."""
    L, H = foot.length + .021, foot.half + .0055; back = -.0105; N = 104
    plan = [(0, 0), (.02, .40), (.075, .60), (.18, .69), (.34, .66), (.50, .76), (.66, .97), (.76, .99), (.86, .82), (.94, .52), (.985, .16)], [(.02, .40), (.075, .60), (.18, .66), (.34, .57), (.50, .64), (.66, .97), (.76, 1.05), (.86, .98), (.94, .72), (.985, .36)]
    ring = [(x * H, back + z * L) for z, x in plan[0]] + [(-.10 * H, back + L)] + [(-x * H, back + z * L) for z, x in plan[1][::-1]]
    c = closed(ring, N); d = np.r_[0, np.cumsum(np.linalg.norm(np.roll(c, -1, 0) - c, axis=1))]; c = np.r_[c, c[:1]]; tip = d[np.argmax(c[:, 1])]
    # The seam is at the heel. The toe is at 1.
    s = np.r_[np.linspace(0, tip, N // 2, endpoint=False), np.linspace(tip, d[-1], N // 2 + 1)]; P0 = np.stack([np.interp(s, d, c[:, 0]), 0 * s, np.interp(s, d, c[:, 1])], 1); m = len(P0); lateral = np.arange(m) <= N // 2
    u = (P0[:, 2] - back) / L; outward = np.stack([np.gradient(P0[:, 2]), 0 * u, -np.gradient(P0[:, 0])], 1); outward[0] = outward[-1] = [0, 0, -1]; outward = unit(outward)
    if np.sum(outward * (P0 - P0.mean(0))) < 0: outward = -outward
    V, F, U, K = [], [], [], []
    def put(v, f, uv, kind, away=None):
        """Add a part. The faces look along `away`."""
        v = np.asarray(v, float); away = v - v.mean(0) if away is None else np.broadcast_to(away, v.shape); s = 0
        for q in f: p = v[q]; s += np.cross(p[1] - p[0], p[2] - p[0]) @ away[q[0]] + np.cross(p[2] - p[0], p[-1] - p[0]) @ away[q[0]]
        f = f if s > 0 else [q[::-1] for q in f]
        base = sum(len(q) for q in V); V.append(np.asarray(v, float)); F.extend([[i + base for i in q] for q in f]); U.append(np.asarray(uv, float)); K.append(np.full(len(v), kind))
    along = np.where(lateral, u, 2 - u)
    # The top edge: collar around the ankle, then the two sides of the throat.
    split, vamp = .45, .71; P1 = np.zeros((m, 3)); z = lambda k: back + k * L
    crest = lambda k: max([t for t in (foot.top(x, z(k)) for x in (-.012, -.004, .004, .012)) if t is not None] or [.05])
    for i in range(m):
        sign = 1 if lateral[i] else -1; k = u[i]
        if k < split:
            y = np.interp(k, [0, .05, .14, .27, .38, split], [.098, .096, .084, .074, .078, .088]); e = P0[i] * [1, 0, 1]; inside = np.array([0, 0, z(.20)]); way = unit(inside - e); hit = foot.tree.ray_cast(Vector(foot.world([e[0], y, e[2]] - way * .03)), Vector(foot.R @ way), .12)[0]
            q = foot.local(np.array(hit)) - way * .0075 if hit else e + way * .012; P1[i] = [q[0], y, q[2]]
        elif k < vamp: P1[i] = [sign * np.interp(k, [split, .6, vamp], [.023, .0175, .013]), 0, z(k)]
        else: P1[i] = [sign * .013 * (1 - ease(k, vamp, 1.)) if k < 1 else 0, 0, z(vamp) + .004 * ease(k, vamp, 1)]
        if k >= split - .05:
            t = foot.top(P1[i, 0], P1[i, 2]); b = ease(k, split - .05, split + .03); P1[i, 1] = P1[i, 1] * (1 - b) + ((t if t is not None else .06) + .0085) * b
    for _ in range(3): q = P1.copy(); q[1:-1] = P1[1:-1] * .5 + (P1[2:] + P1[:-2]) * .25; P1 = q
    P1[0] = P1[-1] = (P1[0] + P1[-1]) / 2
    spring = lambda k: .013 * np.clip((k - .74) / .26, 0, 1) ** 2 + .004 * np.clip((.07 - k) / .07, 0, 1) ** 2
    foxing = .012 + .008 * ease(u, .35, .0) + .006 * ease(u, .84, .97)
    rows = 17; t = np.linspace(0, 1, rows); G = np.zeros((rows, m, 3)); box = ease(u, .60, .80)
    for r, q in enumerate(t):
        rise = np.sin(q * math.pi / 2) ** (.92 - .12 * box); run = 1 - np.cos(q * math.pi / 2) ** (.9 + .35 * box); y0 = foxing - .004 + spring(u); G[r] = P0 + (P1 - P0) * run[..., None] if np.ndim(run) and False else P0 + (P1 * [1, 0, 1] - P0) * run[:, None]
        G[r, :, 1] = y0 + (P1[:, 1] - y0) * rise; G[r] += outward * (.0035 * math.sin(q * math.pi) * (1 - box))[:, None]
    for _ in range(3):
        G[1:-1] = foot.clear(G[1:-1].reshape(-1, 3), .0055).reshape(rows - 2, m, 3); s_ = G.copy(); s_[1:-1, 1:-1] = G[1:-1, 1:-1] * .5 + (G[2:, 1:-1] + G[:-2, 1:-1] + G[1:-1, 2:] + G[1:-1, :-2]) * .125; s_[1:-1, 0] = s_[1:-1, -1] = (G[2:, 0] + G[:-2, 0] + G[1:-1, 1] + G[1:-1, -2]) * .125 + G[1:-1, 0] * .5; G = s_
    # A padded edge that turns into the shoe.
    Q = G[-1]; up = unit(Q - G[-2]); inn = -outward * 1.; inn = unit(np.array([0, 0, z(.20)]) - P1 * [1, 0, 1]); inn = np.where((u > split)[:, None], unit(np.stack([-Q[:, 0], 0 * u, 0 * u], 1) + [1e-6, 0, 0]), inn); pad = np.where(u < split, .0065, .0022)[:, None]
    edge = [Q + up * pad * .45 + inn * pad * .35, Q + up * pad * .5 + inn * pad * .9, Q + inn * pad * 1.25 - [0, .004, 0], Q + inn * pad * 1.1 - [0, .022, 0] * (u < split)[:, None] - [0, .006, 0]]
    full = np.concatenate([G, edge]); uv = np.stack([np.tile(along, len(full)), np.repeat(np.r_[t, 1.03, 1.06, 1.1, 1.3], m)], 1); put(full.reshape(-1, 3), grid(len(full), m, close=False), uv, UPPER); K[-1][m * (rows + 1):] = LINING
    # The sole.
    lip = outward * .0045; low = spring(u) - .019 - .004 * ease(u, .5, .1); y = lambda h: np.stack([0 * u, h, 0 * u], 1); wave = .0012 * np.sin(u * 40)
    S = [P0 + outward * .0005 + y(foxing + spring(u) + .001), P0 + lip * .75 + y(foxing + spring(u)), P0 + lip + y(foxing + spring(u) - .0025), P0 + lip * (1.15 + .5 * ease(u, .3, .05))[:, None] + y((foxing + spring(u)) * .35 + low * .65), P0 + lip * 1.25 + y(low + .005), P0 + lip * 1.0 + y(low + .001), P0 - outward * .003 + y(low), P0 * [.45, 0, .8] + [0, 0, .1 * L] + y(low)]
    S = np.concatenate(S); put(S, grid(8, m, close=False, flip=True), np.stack([np.tile(along, 8), np.repeat(np.linspace(0, 1, 8), m)], 1), RUBBER)
    bot = [[i, m - 1 - i, m - 2 - i, i + 1] for i in range(m // 2)]; put(S[-m:], bot, np.stack([along, 0 * along + 1], 1), RUBBER, [0, -1., 0])
    # The tongue.
    ks = np.linspace(vamp + .03, split - .075, 16); xs = np.linspace(-1, 1, 11); T = []
    for a, k in enumerate(ks):
        wide = np.interp(k, [split - .08, split, vamp], [.031, .029, .016]); over = max(0, split + .0 - k)
        for x in xs:
            h = foot.top(x * wide, z(k)); h = (h if h is not None else (T[-1][1] if T else .06)); T.append([x * wide, h + .0052 + .0015 * (1 - x * x), z(k)])
    T = np.array(T).reshape(16, 11, 3)
    # It ends in front of the ankle.
    T[:, :, 1] = np.minimum(T[:, :, 1], .118); 
    for _ in range(3): q = T.copy(); q[1:-1, 1:-1] = T[1:-1, 1:-1] * .4 + (T[2:, 1:-1] + T[:-2, 1:-1] + T[1:-1, 2:] + T[1:-1, :-2]) * .15; T = q
    T = foot.clear(T.reshape(-1, 3), .0062).reshape(16, 11, 3); lead = unit(T[-1] - T[-3]); T = np.concatenate([T, [T[-1] + lead * .008 + [0, .001, .002], T[-1] + lead * .010 + [0, -.003, -.003], T[-1] + lead * .002 + [0, -.004, -.005]]]); n = len(T)
    put(T.reshape(-1, 3), grid(n, 11, close=False), np.stack([np.repeat(np.linspace(0, 1, n), 11), np.tile(xs * .5 + .5, n)], 1), LINING, [0, 1., .2])
    crown = lambda x, k: np.array([x, (foot.top(x, z(k)) or .06) + .0098, z(k)])
    def tube(path, wide, thick, normal):
        p = np.asarray(path, float); g = unit(np.gradient(p, axis=0)); nn = unit(normal - g * (normal * g).sum(1, keepdims=True)); side = np.cross(g, nn); v = []
        for i in range(len(p)):
            for q in range(6): a = q / 6 * 2 * math.pi; v.append(p[i] + side[i] * math.cos(a) * wide + nn[i] * math.sin(a) * thick)
        put(v, grid(len(p), 6, close=True, flip=True) + [[0, 1, 2, 3, 4, 5], [len(v) - 1 - i for i in range(6)]], np.stack([np.repeat(np.arange(len(p)) / len(p), 6), np.tile(np.arange(6) / 6, len(p))], 1), LACE, np.asarray(v) - np.repeat(p, 6, 0))
    eye = [np.interp(i / 5, [0, 1], [vamp - .02, split + .012]) for i in range(6)]; half = lambda k: np.interp(k, [split, .6, vamp], [.023, .0175, .013]) + .005
    def strand(a, b, lift):
        w = np.linspace(0, 1, 9)[:, None]; p = a * (1 - w) + b * w; p[:, 1] = [max(crown(x, (q - back) / L)[1], y_) for x, y_, q in p]; p[:, 1] += lift * np.sin(w[:, 0] * math.pi) + .0014; p[0, 1] -= .003; p[-1, 1] -= .003; tube(p, .0036, .0013, np.tile([0, 1., .35], (9, 1)))
    for i, k in enumerate(eye):
        a, b = crown(-half(k), k), crown(half(k), k)
        if i == 0: strand(a, b, .0004); continue
        k0 = eye[i - 1]; strand(crown(-half(k0), k0), b, .0006); strand(crown(half(k0), k0), a, .0018)
    knot = crown(0, eye[-1]) + [0, .005, 0]; tube([knot + [x * .006, .001 * (1 - x * x), 0] for x in np.linspace(-1, 1, 5)], .0042, .0036, np.tile([0, 1., .3], (5, 1)))
    for sgn in (-1, 1):
        w = np.linspace(0, 1, 15); loop = np.stack([sgn * (.004 + .034 * np.sin(w * math.pi) ** .8), .003 + .004 * np.sin(w * math.pi) - .016 * np.sin(w * math.pi) ** 2, .011 * np.sin(w * 2 * math.pi) + .003], 1); p = knot + loop; p = foot.clear(p, .0115); tube(p, .0032, .0012, np.tile([0, 1., .2], (15, 1)))
        w = np.linspace(0, 1, 10); tail = np.stack([sgn * (.003 + .024 * w), .002 - .012 * w * w, .006 + .034 * w], 1); p = foot.clear(knot + tail, .0125); tube(p, .003, .0011, np.tile([0, 1., .2], (10, 1)))
    V, U, K = np.concatenate(V), np.concatenate(U), np.concatenate(K); X = V[:, 2]
    w = foot.world(V)
    if np.linalg.det(foot.R) < 0: F = [q[::-1] for q in F]
    return w, F, U, K, (X - back) / L

def sock(foot, ankle, knee, high=.145, ring=88):
    """Leg part of a sock. The groove of the ribs is in the last value."""
    axis = unit(knee - ankle); V, G = [], []; rows = 15
    for r in range(rows):
        h = np.interp(r, [0, rows - 3, rows - 1], [-.066, high - .006, high]); c = ankle + axis * h; fx = unit(np.cross(axis, foot.R[:, 2])); fz = np.cross(fx, axis); rad = []
        if h < 0: c = c + foot.R[:, 2] * h * -.35
        for i in range(ring):
            a = 2 * math.pi * i / ring; e = fx * math.cos(a) + fz * math.sin(a); hit = foot.tree.ray_cast(Vector(c), Vector(e), .2)[0]; rad.append(np.linalg.norm(np.array(hit) - c) if hit else .04)
        rad = np.array(rad)
        for _ in range(4): rad = np.maximum(rad, rad * .5 + (np.roll(rad, 1) + np.roll(rad, -1)) * .25)
        for i in range(ring): a = 2 * math.pi * i / ring; V.append(c + (fx * math.cos(a) + fz * math.sin(a)) * (rad[i] + .0032 + (.0009 if r >= rows - 3 else 0) + .0006 * math.sin(h * 90) * (h > 0) + (i % 2) * .0007)); G.append(i % 2)
    for off, down in ((.001, .0005), (-.004, .012)):
        for i in range(ring): p = V[(rows - 1) * ring + i]; c = ankle + axis * high; V.append(p + unit(c - p) * (.0015 if off > 0 else .0035) - axis * down * (off < 0)); G.append(i % 2)
    return np.array(V), grid(rows + 2, ring), np.array(G)
