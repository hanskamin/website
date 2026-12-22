"""Textures and the final packed file."""
import sys; sys.path.insert(0, __file__.rsplit("/",1)[0])
import numpy as np, pickle, math, json, gzip, struct
from PIL import Image
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import people
D, P, OUT, DEST, what = sys.argv[1:6]
lin = lambda c: np.where(c <= .04045, c / 12.92, ((c + .055) / 1.055) ** 2.4)
srgb = lambda c: np.where(c <= .0031308, c * 12.92, 1.055 * np.maximum(c, 0) ** (1 / 2.4) - .055)
def load(path, size=None, mode="RGB"):
    i = Image.open(path).convert(mode); i = i.resize((size, size), Image.LANCZOS) if size and i.size[0] != size else i
    return np.asarray(i).astype(np.float32) / 255
def save(x, name, q): Image.fromarray((np.clip(x, 0, 1) * 255 + .5).astype(np.uint8)).save(f"{DEST}/{name}", quality=q, method=6)
def gauss(x, r):
    f = [np.exp(-2 * (math.pi * r * np.fft.fftfreq(n)) ** 2) for n in x.shape]; return np.fft.irfft2(np.fft.rfft2(x) * f[0][:, None] * f[1][None, :x.shape[1] // 2 + 1], s=x.shape).astype(np.float32)
def smooth(x, a, b): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)

def places(uv, tris, value, size):
    """Draw a value of each corner into the texture."""
    out = np.zeros((size, size, value.shape[1]), np.float32); on = np.zeros((size, size), bool); q = uv * [size, -size] + [0, size]
    for t in tris:
        a, b, c = q[t]; lo = np.floor(np.minimum(np.minimum(a, b), c)).astype(int) - 1; hi = np.ceil(np.maximum(np.maximum(a, b), c)).astype(int) + 1
        lo, hi = np.maximum(lo, 0), np.minimum(hi, size); d = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])
        if abs(d) < 1e-9 or (hi <= lo).any(): continue
        x, y = np.meshgrid(np.arange(lo[0], hi[0]) + .5, np.arange(lo[1], hi[1]) + .5)
        w1 = ((x - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (y - a[1])) / d; w2 = ((b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])) / d; w0 = 1 - w1 - w2
        k = (w0 > -.15) & (w1 > -.15) & (w2 > -.15); yy, xx = y[k].astype(int), x[k].astype(int)
        out[yy, xx] = w0[k][:, None] * value[t[0]] + w1[k][:, None] * value[t[1]] + w2[k][:, None] * value[t[2]]; on[yy, xx] = True
    return out, on

def skin(who):
    a = people.make(who, D); h = a.h; size = 2048
    tex = lin(load(f"{P}/skins/" + ("young_caucasian_male/young_lightskinned_male_diffuse.png" if who == "A" else "young_caucasian_male2/young_lightskinned_male_diffuse2.png"), size))
    at, U, V, T = {}, [], [], []
    for q in h.body():
        r = []
        for c in q:
            if c not in at: at[c] = len(U); U.append(h.vt[c[1]]); V.append(h.v[c[0]])
            r.append(at[c])
        T += [[r[0], r[i], r[i + 1]] for i in range(1, len(r) - 1)]
    pos, on = places(np.array(U), np.array(T), np.array(V), size)
    limb = on & (pos[..., 1] < .4); mean = np.median(tex[limb], 0); goal = np.array((.24, .112, .056) if who == "A" else (.47, .285, .19)); tex = tex * (goal / mean)
    # One even tan: remove the slow changes of colour below the head.
    slow = np.stack([gauss(np.where(on, tex[..., k], 0), 42) for k in range(3)], -1) / np.maximum(gauss(on.astype(np.float32), 42), .02)[..., None]; even = (on & (pos[..., 1] < .5))[..., None] * .72
    tex = tex * np.clip(goal / np.maximum(slow, .02), .6, 1.7) ** even
    # Keep the pattern of the skin but lower the strong pink parts.
    if who == "B": grey = tex.mean(-1, keepdims=True); tex = grey + (tex - grey) * .93
    eye = (h.joint("eye.L____head") + h.joint("eye.R____head")) / 2; x, y, z = (pos - eye).transpose(2, 0, 1)
    rng = np.random.default_rng(3); noise = rng.random((size, size)).astype(np.float32); noise = gauss(noise, .8); noise = (noise - noise.mean()) / noise.std()
    # A light beard shadow.
    beard = smooth(-y, .036, .062) * smooth(-y, .150, .115) * smooth(z, -.085, -.045) * on * (.5 if who == "A" else .24)
    mouth = np.exp(-((x / .027) ** 2 + ((y + .069) / .0085) ** 2)); beard = beard * (1 - np.clip(mouth * 1.6, 0, 1))
    dots = np.clip(.75 + noise * .45, 0, 1.7); tex = tex * (1 - (beard * dots)[..., None] * np.array([.80, .74, .64]))
    # Brows from the hair cards.
    kind = "eyebrow009" if who == "A" else "eyebrow001"; v, vt, f, _ = h.load(f"{P}/eyebrows/{kind}/{kind}.mhclo"); hair = load(f"{P}/eyebrows/{kind}/{kind}.png", None, "RGBA"); n = hair.shape[0]
    tri = [[q[0], q[i], q[i + 1]] for q in f for i in range(1, len(q) - 1)]; vs = [tuple(p) for p in v]; tree = BVHTree.FromPolygons(vs, [[c[0] for c in t] for t in tri])
    lo, hi = v.min(0) - .004, v.max(0) + .004; ys, xs = np.where(on & (pos > lo).all(-1) & (pos < hi).all(-1)); brow = np.zeros((size, size), np.float32)
    for i, j in zip(ys, xs):
        p, _, k, d = tree.find_nearest(Vector(pos[i, j]))
        if d > .007: continue
        A, B, C = (v[c[0]] for c in tri[k]); q = np.array(p); e0, e1, e2 = B - A, C - A, q - A; d00, d01, d11, d20, d21 = e0 @ e0, e0 @ e1, e1 @ e1, e2 @ e0, e2 @ e1; m = d00 * d11 - d01 * d01
        if abs(m) < 1e-16: continue
        w1, w2 = (d11 * d20 - d01 * d21) / m, (d00 * d21 - d01 * d20) / m; u = (1 - w1 - w2) * vt[tri[k][0][1]] + w1 * vt[tri[k][1][1]] + w2 * vt[tri[k][2][1]]
        brow[i, j] = hair[min(n - 1, max(0, int((1 - u[1]) * n))), min(n - 1, max(0, int(u[0] * n))), 3]
    print(who, "brow texels", len(ys), "mean", brow[ys, xs].mean().round(3), "skin", mean.round(3))
    brow = np.clip(gauss(brow, .8) * 2.2, 0, 1)[..., None]; dark = np.array([.010, .007, .005]) if who == "A" else np.array([.026, .015, .009]); tex = tex * (1 - brow * .9) + dark * brow * .9
    # Fill outside the borders, so small mip levels stay clean.
    img = tex * on[..., None]; w = on.astype(np.float32); pad = img.copy()
    for r in (3, 9, 27):
        b = np.stack([gauss(pad[..., k], r * .6) for k in range(3)], -1); bw = gauss(w, r * .6); fill = (bw > .004) & (w == 0)
        pad[fill] = b[fill] / bw[fill][:, None]; w = np.where(fill, 1, w)
    pad[w == 0] = goal; save(srgb(pad), f"skin-{who.lower()}.webp", 84)

def eyes():
    tex = load(f"{P}/eyes/materials/brown_eye.png", 512); save(tex, "eye.webp", 86)

def planes(x, wide):
    """Differences between neighbours, one byte plane after another."""
    x = np.asarray(x, np.int64); d = np.diff(x, axis=0, prepend=np.zeros((1, x.shape[1]), np.int64)); z = np.where(d >= 0, d * 2, -d * 2 - 1).T.reshape(-1)
    assert z.max() < 1 << (8 * wide), (z.max(), wide); return b"".join(((z >> (8 * k)) & 255).astype(np.uint8).tobytes() for k in range(wide))
def pack():
    head, blob = dict(people=[]), []
    def put(x, wide): b = planes(x, wide); blob.append(b)
    for who in "AB":
        d = pickle.load(open(f"{OUT}/{who}-all.pkl", "rb")); parts = {}
        for name, p in d["parts"].items():
            tri = np.array([[q[0], q[i], q[i + 1]] for q in p["f"] for i in range(1, len(q) - 1)]).reshape(-1); order, new = np.unique(tri, return_index=True); order = order[np.argsort(new)]; at = np.zeros(len(p["v"]), int); at[order] = np.arange(len(order)); tri = at[tri]
            w = p["w"][order]; top = np.argsort(-w, 1)[:, :4]; tw = np.take_along_axis(w, top, 1); tw /= tw.sum(1, keepdims=True); q = np.floor(tw * 255).astype(int); q[:, 0] += 255 - q.sum(1); top = np.where(q > 0, top, 0)
            # The index as the distance from the newest vertex.
            high = np.maximum.accumulate(np.r_[-1, tri[:-1]]) + 1; code = (high - tri)[:, None]
            put(np.round(p["v"][order] * 16384), 2); put(np.round(p["n"][order] * 1023), 2); put(top, 1); put(np.where(q > 127, q - 256, q), 2); put(np.round(np.clip(p["x"][order], 0, 1) * 255) if name != "cloth" else np.round(np.c_[p["x"][order][:, 0] * 255, p["x"][order][:, 1] * 60, p["x"][order][:, 2:] * 255]), 2)
            if name != "cloth": put(np.round(p["uv"][order] * 8192), 2)
            if name == "hair": put(np.round(p["t"][order] * 127), 2)
            blob.append(code[:, 0].astype("<u4").view(np.uint8).reshape(-1, 4).T[:3].tobytes()); parts[name] = [len(order), len(tri)]
        r = lambda q: {k: [round(c, 5) for c in v] for k, v in q.items()}
        head["people"].append(dict(lefty=d["lefty"], parts=parts, joints=r(d["joints"]), grip=r(d["grip"]), palm=r(d["palm"]))); head["bones"] = d["bones"]
    j = json.dumps(head, separators=(",", ":")).encode(); j += b" " * (-len(j) % 4)
    raw = struct.pack("<I", len(j)) + j + b"".join(blob); z = gzip.compress(raw, 9, mtime=0); open(f"{DEST}/players.mesh.gz", "wb").write(z); print("mesh", len(raw), "->", len(z), [p["parts"] for p in head["people"]])
dict(A=lambda: skin("A"), B=lambda: skin("B"), eyes=eyes, mesh=pack)[what]()
