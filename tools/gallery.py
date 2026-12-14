"""Bake the match crowd with Blender 4.3. Run blender -b -P tools/gallery.py.
Y up, metres, facing +Z. The runtime rotates the tagged parts at their pivots.
"""
import bpy
import gzip
import random
import struct
from math import sin, cos, pi, sqrt
from pathlib import Path
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

random.seed(762008)
pick = random.choice
cream, navy, seat = "eee9dc", "192438", "134133"
dark, sole = "261e1b", "403832"
# Vertex tags: head, left/right forearms, top and hat. Top is dyed per seat.
HEAD, LEFT, RIGHT, TOP, HAT = range(1, 6)


class Model:
    def __init__(self):
        self.points, self.faces, self.fabric = [], [], []
        self.matrix = Matrix.Identity(4)
        self.tag = 0

    def section(self, color, rings, n=8):
        start = len(self.points)
        for i, ring in enumerate(rings):
            y, w, d, z, x = (*ring, 0, 0)[:5]
            for j in range(n):
                a = 2 * pi * j / n
                self.points.append(self.matrix @ Vector((x + w * sin(a), y, z + d * cos(a))))
                self.fabric.append((color, self.tag))
                k = start + i * n + j
                r = start + i * n + (j + 1) % n
                if i:
                    self.faces.extend(((k-n,r-n,k),(r-n,r,k)))
                if 0 < j < n-1:
                    if i == 0:
                        self.faces.append((start,r,k))
                    if i == len(rings)-1:
                        self.faces.append((start+i*n,k,r))

    def oval(self, color, point, size, n=6):
        x, y, z = point
        w, h, d = size
        self.section(color, [(y-h,.32*w,.32*d,z,x), (y,w,d,z,x),
                             (y+h,.32*w,.32*d,z,x)], n)

    def link(self, col, a, b, w, d, n=6):
        v = Vector(b) - Vector(a)
        old = self.matrix
        self.matrix = old @ Matrix.Translation(a) @ Vector((0,1,0)).rotation_difference(v).to_matrix().to_4x4()
        self.section(col, [(-.009,w,w), (v.length+.009,d,d)], n)
        self.matrix = old

    def bake(self):
        # Ray trace the fraction of sky visible at each vertex, including
        # self-shadow below brims, lapels, hair and between folded arms.
        geo = bpy.data.meshes.new("Figure")
        geo.from_pydata(self.points, [], self.faces)
        geo.update()
        tree = BVHTree.FromPolygons(self.points, self.faces, all_triangles=True)
        rays = []
        for j in range(96):
            y = (j+.5)/48-1
            r = sqrt(1-y*y)
            rays.append(Vector((r*sin(2.4*j),y,r*cos(2.4*j))))
        buf = bytearray(struct.pack("<II", len(self.points), len(self.faces)*3))
        for vertex, (color, tag) in zip(geo.vertices, self.fabric):
            n = vertex.normal
            p = vertex.co + .0018*n
            light = total = 0
            for ray in rays:
                w = n.dot(ray)
                if w <= 0:
                    continue
                total += w
                hit = tree.ray_cast(p, ray, .46)[3]
                light += w * (.45 + .55*ray.y) * (1 if hit is None else min(1,hit*3))
            intensity = (.145 + 1.34*light/max(total,.001))**.46
            rgb = [min(255,round(c*intensity)) for c in bytes.fromhex(color)]
            buf.extend(struct.pack("<hhhBBBB", *(round(v*10000) for v in vertex.co), *rgb, tag))
        bpy.data.meshes.remove(geo)
        for f in self.faces:
            buf.extend(struct.pack("<HHH", *f))
        return buf


def figure(i, role=None):
    m = Model()
    seated = role in (None, "chair")
    crew, chair = role == "crew", role == "chair"
    woman = i % 3 == 0 and not crew and not chair
    skin = pick(["c28b68", "b67751", "804935", "e8af87", "f1bf97", "d89673", "efba98", "9c6146"])
    hair = pick(["492e24", "291c1a", "201b1a", "b48c58", "74513b", "bdb2a6", "403633"])
    suit = role or i % 4 in (1, 2)
    shirt = navy if role else "eeeef0"
    pants = navy if crew else "e7dcc2" if role else pick(["253042","4c4846","c8b898","46454a","8d775e"])
    hip = .48 if seated else .9
    lean = random.uniform(-.04, .15) if not role else .03 if chair else .15 if crew else .26
    width = .93 if woman else random.uniform(.96,1.06)
    if not role:
        m.section(seat,[(.318,.21,.21),(.39,.24,.22)],8)
        m.section("15362b",[(.34,.22,.042,-.18),(.84,.235,.044,-.23),(.9,.21,.036,-.24)],6)
    for s in (-1, 1):
        if seated:
            knee = (.105*s, .48, .34)
            ankle = (.12*s,.077,.35 + .07*s*(i%3-1))
        else:
            knee = (.19*s,.48,.106)
            ankle = (.245*s,.072,0)
        m.link(pants, (.084*s,hip,0), knee, .108,.078)
        m.link(skin if crew else pants, knee, ankle, .079,.051)
        m.oval(pants,knee,(.079,.08,.076))
        m.oval(cream if crew else sole, (ankle[0],.052,ankle[2]+.056), (.061,.057,.13))
        if crew:
            m.link(cream,ankle,(s*.23,.24,.034),.052,.061)
    m.matrix = Matrix.Translation((0,hip,0)) @ Matrix.Rotation(lean,4,'X') @ Matrix.Diagonal((width,1,1,1))
    m.tag = 0 if role else TOP
    m.section(shirt,[(-.074,.156,.119),(.033,.184,.141),(.117,.157,.111),
                     (.274,.177,.122,.008),(.403,.209,.119),(.459,.17,.093),(.49,.087,.073)])
    m.tag = 0
    m.section(skin,[(.445,.079,.074),(.566,.062,.068,.026)])
    if suit:
        m.section(cream,[(.25,.012,.009,.13),(.412,.085,.015,.111),(.49,.058,.024,.078)],6)
        if not woman:
            m.link("69334d" if not role else navy,(0,.277,.143),(0,.439,.129),.018,.01,4)
        for s in (-1,1):
            m.link(cream,(s*.065,.463,.085),(s*.036,.405,.138),.022,.011,4)
        m.link(cream,(-.14,.343,.088),(-.082,.345,.121),.006,.009,4)
        if role:
            for s in (-1,1):
                m.link("cbb88a",(s*.09,.452,.107),(s*.015,.227,.124),.005,.004,4)
            for j in range(3):
                m.oval("d2b673",(0,.08+j*.065,.129),(.009,.009,.007),4)
    else:
        m.section("f8f3e3",[(.451,.127,.099),(.474,.101,.091)],8)
    for s in (-1,1):
        elbow = (.206*s,.202,.079)
        wrist = ((.063 if chair else .047)*s,.126,.334) if seated else (.185*s,-.083,.123)
        m.tag = 0 if role else TOP
        m.link(shirt,(.177*s,.401,0),elbow,.082,.055)
        m.oval(shirt,(.179*s,.39,0),(.073,.075,.084))
        if not role:
            m.tag = LEFT if s < 0 else RIGHT
        sleeve = (navy if role else "c7c9d1") if suit else skin
        m.link(sleeve, elbow, wrist,.053,.039)
        m.oval(sleeve,elbow,(.056,.053,.054))
        m.oval(skin,wrist,(.044,.032,.06))
        if suit:
            m.link(cream,wrist,Vector(wrist).lerp(Vector(elbow),.078),.041,.042)
    m.tag = HEAD
    m.matrix @= Matrix.Translation((0,.631,.033)) @ Matrix.Rotation(-lean*.73,4,'X')
    m.section(skin,[(-.118,.039,.044,.047),(-.076,.073,.077,.014),
                    (-.02,.089,.096,.004),(.052,.088,.103),(.113,.068,.079)],9)
    for s in (-1,1):
        m.oval(skin,(s*.084,-.012,-.004),(.016,.034,.024),4)
        if not role and i%4 == 1:
            m.oval("201e22",(s*.037,.009,.093),(.041,.023,.016),6)
        else:
            m.link(hair,(s*.018,.014,.101),(s*.053,.01,.083),.006,.005,4)
    m.section(skin,[(-.042,.018,.014,.103),(-.029,.014,.022,.103),(.016,.006,.01,.091)],5)
    m.link("90554c",(-.019,-.067,.094),(.019,-.067,.094),.004,.004,4)
    m.section(hair,[(-.096 if woman else -.05,.091,.056,-.057),
                    (.046,.099,.106,-.012),(.098,.09,.099),(.138,.044,.047)],9)
    if woman:
        for s in (-1,1):
            m.oval(hair,(s*.083,-.047,-.044),(.037,.137,.069),6)
    if (role and not chair) or (not role and i%5 in (0,2)):
        m.tag = HAT
        cap = navy if crew else cream
        m.section(cap,[(.048,.112,.121),(.116,.097,.102),(.142,.069,.074)],9)
        if role or i%2 == 0:
            m.oval(cap,(0,.052,.103),(.096,.012,.089),8)
        else:
            m.section(cap,[(.05,.177,.181),(.063,.175,.176)],11)
            m.section(dark,[(.064,.112,.12),(.084,.107,.115)],9)
    return m.bake()


out = Path("public/static/sets/gallery.mesh.gz")
with gzip.GzipFile(filename=str(out),mode='wb',mtime=0) as f:
    for i in range(20):
        f.write(figure(i))
    for i,role in enumerate(["line","line","crew","chair"]):
        f.write(figure(i,role))
print(out, out.stat().st_size)
