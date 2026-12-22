"""Hangs one garment on one player and keeps the result."""
import sys; sys.path.insert(0, __file__.rsplit("/",1)[0])
import numpy as np, view, pickle
from body import *; from cloth import *; import kit, people
D, P, OUT, who, what = sys.argv[1:6]; lefty = who == "A"
a = people.make(who, D); view.reset()
bv, bf, _ = used(a.h.v, [[c[0] for c in q] for q in a.h.body()])
sv, sf = subdivide(bv, bf, 1)
tree = BVHTree.FromPolygons([tuple(p) for p in sv], sf)
out = kit.shorts(a, -.40 if lefty else -.30, .05 if lefty else .042, (sv, sf), tree) if what == "shorts" else kit.shirt(a, P, lefty, (sv, sf), tree)
pickle.dump(out, open(f"{OUT}/{who}-{what}.pkl", "wb"))
