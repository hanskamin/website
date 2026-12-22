import sys, math
sys.path.insert(0, __file__.rsplit("/", 1)[0])
import numpy as np
from mh import Human

SCALE = 0.09
BONES = ["pelvis", "waist", "chest", "neck", "head"] + [f"{n}{s}" for s in "RL" for n in
    ("clavicle", "upper0", "upper1", "fore0", "fore1", "hand", "finger0", "finger1", "thigh0", "thigh1", "shin", "foot", "toe")]
INDEX = {n: i for i, n in enumerate(BONES)}
# The free hand of a player also has a thumb, an index finger and a last joint for the others.
FREE = ["finger0", "finger1", "finger2", "index0", "index1", "index2", "thumb0", "thumb1"]

def bone_of(name):
    base, _, side = name.partition(".")
    s = side[:1]
    if base in ("root", "pelvis", "spine05"): return "pelvis"
    if base in ("spine04", "spine03"): return "waist"
    if base in ("spine02", "spine01", "breast"): return "chest"
    if base in ("neck01", "neck02"): return "neck"
    if base in ("clavicle", "shoulder01"): return "clavicle" + s
    if base == "upperarm01": return "upper0" + s
    if base == "upperarm02": return "upper1" + s
    if base == "lowerarm01": return "fore0" + s
    if base == "lowerarm02": return "fore1" + s
    if base.startswith("finger"):
        n, k = base[6:].split("-")
        if n == "1": return "hand" + s
        return ("finger0" if k == "1" else "finger1") + s
    if base == "wrist" or base.startswith("metacarpal"): return "hand" + s
    if base == "upperleg01": return "thigh0" + s
    if base == "upperleg02": return "thigh1" + s
    if base.startswith("lowerleg"): return "shin" + s
    if base == "foot": return "foot" + s
    if base.startswith("toe"): return "toe" + s
    return "head"

def turn(axis, angle):
    x, y, z = axis / np.linalg.norm(axis); c, s = math.cos(angle), math.sin(angle); t = 1 - c
    return np.array([[t*x*x+c, t*x*y-s*z, t*x*z+s*y], [t*x*y+s*z, t*y*y+c, t*y*z-s*x], [t*x*z-s*y, t*y*z+s*x, t*z*z+c]])

unit = lambda v: v / np.linalg.norm(v)

class Athlete:
    def __init__(self, data, lefty, muscle, height, extra):
        h = self.h = Human(data)
        h.target("macrodetails/caucasian-male-young", extra.get("caucasian", 1))
        if "african" in extra: h.target("macrodetails/african-male-young", extra["african"])
        for m, w in (("averagemuscle", 1 - muscle), ("maxmuscle", muscle)):
            for wt, k in (("averageweight", 1 - extra.get("lean", 0)), ("minweight", extra.get("lean", 0))):
                if k * w <= 0: continue
                h.target(f"macrodetails/universal-male-young-{m}-{wt}", w * k)
                h.target(f"macrodetails/height/male-young-{m}-{wt}-maxheight", w * k * height)
                h.target(f"macrodetails/proportions/male-young-{m}-{wt}-idealproportions", w * k * .6)
        for name, w in extra.get("targets", {}).items():
            if "{s}" in name:
                for s in "lr": h.target(name.replace("{s}", s), w)
            else: h.target(name, w)
        hip = (h.joint("upperleg01.L____head") + h.joint("upperleg01.R____head")) / 2
        h.v = (h.v - hip) * SCALE
        self.lefty = lefty
        self.weights()
        self.racquet = "L" if lefty else "R"
        self.free = "R" if lefty else "L"
        self.hands()

    def weights(self):
        n = len(self.h.v)
        self.w = np.zeros((n, len(BONES)))
        self.raw = {}
        for bone, pairs in self.h.weights.items():
            ids = np.array([p[0] for p in pairs], int); ws = np.array([p[1] for p in pairs])
            if len(ids) == 0: continue
            self.raw[bone] = (ids, ws)
            np.add.at(self.w[:, INDEX[bone_of(bone)]], ids, ws)
        total = self.w.sum(1, keepdims=True); total[total == 0] = 1
        self.w /= total; self.total = total[:, 0]

    def free_hand(self):
        """Weights for FREE. They replace the simple fingers of the free hand."""
        s = self.free; w = np.hstack([self.w, np.zeros((len(self.w), len(FREE)))]); new = len(BONES)
        w[:, [INDEX["finger0" + s], INDEX["finger1" + s]]] = 0
        for f in range(1, 6):
            for k in range(3):
                ids, ws = self.raw[f"finger{f}-{k + 1}.{s}"]; ws = ws / self.total[ids]
                name = f"thumb{min(k, 1)}" if f == 1 else f"index{k}" if f == 2 else f"finger{k}"
                np.add.at(w[:, new + FREE.index(name)], ids, ws)
                if f == 1: np.add.at(w[:, INDEX["hand" + s]], ids, -ws)
        return np.maximum(w, 0)

    def j(self, name, end="head"): return self.h.joint(f"{name}____{end}")

    def wrap(self, s, centre, axis, reach):
        """Curl the fingers of hand `s` until each segment rests on a cylinder."""
        J = self.j; v = self.h.v
        index, pinky, middle, wrist = J(f"finger2-1.{s}"), J(f"finger5-1.{s}"), J(f"finger3-1.{s}"), J(f"wrist.{s}")
        palm = unit(np.cross(unit(middle - wrist), unit(index - pinky))) * (1 if s == "L" else -1)
        gap = lambda p: np.linalg.norm((p - centre) - axis * np.dot(p - centre, axis))
        new, moved = np.zeros_like(v), np.zeros(len(v))
        for f in range(1, 6):
            pts = [J(f"finger{f}-{k}.{s}") for k in (1, 2, 3)] + [J(f"finger{f}-3.{s}", "tail")]
            flex = unit(np.cross(palm, unit(pts[3] - pts[0])))
            M, at = np.eye(3), pts[0].copy()
            for k in range(3):
                seg = M @ (pts[k + 1] - pts[k])
                if f == 1:
                    near = centre + axis * (np.dot(at - centre, axis) + .012)
                    hinge = unit(np.cross(unit(seg), unit(near - at))); limit = (34, 46, 52)[k]
                else: hinge, limit = -flex, (88, 100, 70)[k]
                best = min(range(0, limit + 1), key=lambda a: abs(gap(at + turn(hinge, math.radians(a)) @ seg) - reach[f - 1]) + a * 1e-5)
                R = turn(hinge, math.radians(best)); M = R @ M
                ids, ws = self.raw[f"finger{f}-{k+1}.{s}"]
                new[ids] += ((v[ids] - pts[k]) @ M.T + at) * ws[:, None]; moved[ids] += ws
                at = at + M @ (pts[k + 1] - pts[k])
        mask = moved > 0
        v = v.copy(); v[mask] = new[mask] + v[mask] * (1 - moved[mask])[:, None]; self.h.v = v

    def bend(self, s, curl, thumb):
        """Pose the fingers of one hand. curl: angles for four fingers and three joints."""
        J = self.j; v = self.h.v
        wrist = J(f"wrist.{s}")
        index, pinky, middle = J(f"finger2-1.{s}"), J(f"finger5-1.{s}"), J(f"finger3-1.{s}")
        along = unit(middle - wrist); across = unit(index - pinky)
        palm = unit(np.cross(along, across)) * (1 if s == "L" else -1)
        chains = {}
        for f in range(1, 6): chains[f] = [J(f"finger{f}-{k}.{s}") for k in (1, 2, 3)] + [J(f"finger{f}-3.{s}", "tail")]
        out = v.copy(); acc = np.zeros(len(v)); new = np.zeros_like(v)
        moved = np.zeros(len(v)); self.knuckles = {}
        for f in range(1, 6):
            M, joint = np.eye(3), chains[f][0].copy(); at = joint.copy()
            axis = unit(np.cross(palm, unit(chains[f][3] - chains[f][0])))
            for k in range(3):
                self.knuckles[f, k] = at.copy()
                if f == 1:
                    rots = thumb[k]
                    M = M @ np.eye(3)
                    for ax, a in rots: M = turn({"in": palm, "curl": unit(np.cross(palm, unit(chains[1][3]-chains[1][0]))), "along": along}[ax], a) @ M
                else:
                    M = turn(axis, -curl[f - 2][k]) @ M
                ids, ws = self.raw.get(f"finger{f}-{k+1}.{s}", ([], []))
                ids = np.array(ids, int)
                if len(ids):
                    p = (v[ids] - chains[f][k]) @ M.T + at
                    new[ids] += p * ws[:, None]; moved[ids] += ws
                at = at + M @ (chains[f][k + 1] - chains[f][k])
        mask = moved > 0
        out[mask] = new[mask] + v[mask] * (1 - moved[mask])[:, None]
        self.h.v = out
        return wrist, along, across, palm, index, pinky, middle

    def hands(self):
        d = math.radians
        # Racquet hand: a semi-western grip. The handle crosses the palm from the heel to the index finger.
        s = self.racquet; J = self.j
        wrist, index, pinky, middle = J(f"wrist.{s}"), J(f"finger2-1.{s}"), J(f"finger5-1.{s}"), J(f"finger3-1.{s}")
        along, across = unit(middle - wrist), unit(index - pinky)
        palm = unit(np.cross(along, across)) * (1 if s == "L" else -1)
        axis = unit(across * math.cos(d(27)) + along * math.sin(d(27)))
        centre = (index + pinky) / 2 - along * .006 + palm * .0285
        self.wrap(s, centre, axis, [.0275, .0255, .026, .0255, .0245])
        self.grip = dict(wrist=wrist, axis=axis, centre=centre, along=along, palm=palm)
        s = self.free
        relaxed = [[d(16), d(20), d(12)], [d(20), d(24), d(14)], [d(24), d(26), d(16)], [d(28), d(28), d(18)]]
        wrist, along, across, palm, index, pinky, middle = self.bend(s, relaxed, [[("curl", -d(6))], [("curl", -d(10))], [("curl", -d(8))]])
        self.palm = dict(wrist=wrist, along=along, across=across, palm=palm, knuckle=(index + pinky) / 2)

    def joints(self):
        J = self.j; out = {}
        out["pelvis"] = np.zeros(3); out["waist"] = J("spine04"); out["chest"] = J("spine02"); out["neck"] = J("neck01"); out["head"] = J("head")
        for s in "RL":
            out["clavicle" + s] = J(f"clavicle.{s}"); out["upper" + s] = J(f"upperarm01.{s}"); out["fore" + s] = J(f"lowerarm01.{s}")
            out["hand" + s] = J(f"wrist.{s}"); out["finger0" + s] = (J(f"finger2-1.{s}") + J(f"finger5-1.{s}")) / 2
            out["finger1" + s] = (J(f"finger2-2.{s}") + J(f"finger5-2.{s}")) / 2
            out["thigh" + s] = J(f"upperleg01.{s}"); out["shin" + s] = J(f"lowerleg01.{s}"); out["foot" + s] = J(f"foot.{s}")
            out["toe" + s] = (J(f"toe2-1.{s}") + J(f"toe5-1.{s}")) / 2
        at = self.knuckles
        for k in range(3): out[f"finger{k}"] = (at[3, k] + at[4, k] + at[5, k]) / 3; out[f"index{k}"] = at[2, k]
        for k in range(2): out[f"thumb{k}"] = at[1, k]
        return out
