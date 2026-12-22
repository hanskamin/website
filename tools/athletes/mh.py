"""MakeHuman base mesh, targets, rig and fitted garments. CC0 data."""
import gzip, json, os, re
import numpy as np

class Human:
    def __init__(self, data):
        self.data = data
        v, vt, faces, group = [], [], [], None
        self.groups = {}
        for line in open(f"{data}/3dobjs/base.obj"):
            p = line.split()
            if not p: continue
            if p[0] == "v": v.append([float(x) for x in p[1:4]])
            elif p[0] == "vt": vt.append([float(x) for x in p[1:3]])
            elif p[0] == "g": group = p[1]; self.groups.setdefault(group, [])
            elif p[0] == "f":
                c = [tuple(int(i) - 1 for i in s.split("/")[:2]) for s in p[1:]]
                self.groups[group].append(len(faces)); faces.append(c)
        self.base = np.array(v); self.v = self.base.copy(); self.vt = np.array(vt); self.faces = faces
        rig = json.load(open(f"{data}/rigs/default.mhskel"))
        self.joints, self.bones = rig["joints"], rig["bones"]
        self.weights = json.load(open(f"{data}/rigs/default_weights.mhw"))["weights"]

    def target(self, name, amount=1.0):
        path = f"{self.data}/targets/{name}.target"
        for line in open(path):
            p = line.split()
            if len(p) == 4 and p[0] != "#":
                self.v[int(p[0])] += np.array([float(x) for x in p[1:]]) * amount

    def joint(self, name):
        return self.v[self.joints[name]].mean(0)

    def body(self):
        return [self.faces[i] for i in self.groups["body"]]

    def load(self, path):
        """A garment, hair or eye mesh that follows the body: (verts, uvs, faces)."""
        folder = os.path.dirname(path)
        rows, mode, scale, objname, off = [], None, [1, 1, 1], None, []
        scales = {}
        for line in open(path, errors="ignore"):
            p = line.split()
            if not p or p[0].startswith("#"): continue
            if p[0] == "obj_file": objname = p[1]
            elif p[0] in ("x_scale", "y_scale", "z_scale"): scales["xyz".index(p[0][0])] = (int(p[1]), int(p[2]), float(p[3]))
            elif p[0] == "verts": mode = "verts"; continue
            elif p[0] in ("weights", "delete_verts", "faces"): mode = None
            if mode == "verts" and p[0].lstrip("-").isdigit():
                if len(p) == 1: rows.append(([int(p[0])] * 3, [1, 0, 0], [0, 0, 0]))
                elif len(p) >= 9: rows.append(([int(x) for x in p[:3]], [float(x) for x in p[3:6]], [float(x) for x in p[6:9]]))
        for k, (a, b, d) in scales.items(): scale[k] = abs(self.v[a][k] - self.v[b][k]) / d
        verts = np.array([sum(self.v[i] * w for i, w in zip(ids, ws)) + np.array(o) * scale for ids, ws, o in rows])
        vt, faces = [], []
        for line in open(os.path.join(folder, objname)):
            p = line.split()
            if not p: continue
            if p[0] == "vt": vt.append([float(x) for x in p[1:3]])
            elif p[0] == "f": faces.append([tuple(int(i) - 1 for i in s.split("/")[:2]) for s in p[1:]])
        return verts, np.array(vt), faces, rows
