import numpy as np, math, time
from cloth import *
from body import unit

def shirt(a, pack, sleeveless, body, tree):
    v, vt, f, rows = a.h.load(f"{pack}/clothes/male_casualsuit06/male_casualsuit06.mhclo")
    part = islands([[c[0] for c in q] for q in f])[0]
    v, f, _ = used(v, part)
    v = v.copy(); low = v[:, 1] < .15
    v[low, 1] -= (.15 - v[low, 1]) * (.42 if sleeveless else .34)
    # Looser below the ribs.
    k = np.clip((.36 - v[:, 1]) / .3, 0, 1)[:, None] * np.array([1, 0, 1])
    centre = np.array([0, 0, .02]); inner = np.abs(v[:, 0:1]) < .24
    v += (v - centre) * k * .07 * inner
    if sleeveless:
        # The armhole runs from the edge of the shoulder to below the armpit.
        n = np.array([.93, -.37]); p0 = np.array([.172, .47])
        def keep(p):
            x, y = abs(p[0]), p[1]
            return float(max(np.dot(p0 - np.array([x, y]), n), min(.318 - y, .24 - x)))
        v, f = trim(v, f, keep)
    v, f = tidy(v, f)
    v, f = subdivide(v, f, 1)
    v = push_out(v, tree, .007)
    top = np.clip((v[:, 1] - .5) / .05, 0, 1) * .8
    t = time.time(); v = drape(v, f, body, top, frames=46, grow=.03 if sleeveless else .035, bend=.5, mass=.3, tension=15)
    print("shirt", len(v), len(f), round(time.time() - t, 1), "s")
    return v, f

def shorts(a, hem, flare, body, tree):
    f = [[c[0] for c in a.h.faces[i]] for i in a.h.groups["helper-tights"]]
    v, f, _ = used(a.h.v, f)
    def keep(p):
        x, y, z = p
        leg = y - (hem + .012 * math.sin(z * 9))
        return min(leg, .098 + .02 * -z * 2 - y)
    v, f = trim(v, f, keep)
    for i, p in enumerate(v):
        s = 1 if p[0] > 0 else -1
        k = np.clip((.02 - p[1]) / (.02 - hem), 0, 1)
        axis = np.array([s * (.108 + .04 * (-p[1] / .45)), p[1], .004 - .0 * p[1]])
        d = p - axis; r = np.linalg.norm(d) + 1e-6
        out = d / r * (.006 + (flare - .006) * k ** .8)
        q = p + out
        if p[1] < -.075: q[0] = s * max(abs(q[0]), .007)
        elif abs(p[0]) < .012: q[0] = p[0]
        v[i] = q
    v, f = tidy(v, f)
    times = 1 if len(f) > 1500 else 2
    v, f = subdivide(v, f, times)
    v = push_out(v, tree, .005)
    waist = np.clip((v[:, 1] - .055) / .025, 0, 1)
    t = time.time(); v = drape(v, f, body, waist, frames=46, grow=.012, bend=.9, mass=.34, tension=18)
    print("shorts", len(v), len(f), round(time.time() - t, 1), "s")
    return v, f
