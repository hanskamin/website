import * as THREE from "three";
import { STATIC_SHADOW, lit } from "./light";

type Sprig = { position: number[]; normal: number[]; color: number[]; petal: number[]; index: number[] };
const v = () => new THREE.Vector3();

/** One curved blade: a leaf or a petal. `soft` bends its normals away from the middle of the plant. */
function blade(
  out: Sprig,
  root: THREE.Vector3,
  along: THREE.Vector3,
  face: THREE.Vector3,
  length: number,
  width: number,
  bend: number,
  colour: THREE.Color,
  petal: number,
  rows = 3,
) {
  const across = v().crossVectors(along, face).normalize();
  const up = v().crossVectors(across, along).normalize();
  const base = out.position.length / 3;
  const p = v(),
    n = v();
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const w = petal ? Math.sin(Math.min(1, t * 0.82 + 0.12) * Math.PI) : Math.sin((t * 0.94 + 0.03) * Math.PI) ** 0.8;
    for (const s of [-1, 1]) {
      p.copy(root)
        .addScaledVector(along, t * length)
        .addScaledVector(up, -bend * length * t * t + (petal ? 0 : 0.16) * width * w)
        .addScaledVector(across, s * w * width * 0.5);
      n.copy(up)
        .addScaledVector(along, bend * t)
        .addScaledVector(across, s * (petal ? 0.1 : -0.3))
        .addScaledVector(p, petal ? 0.4 : 2.2)
        .normalize();
      out.position.push(p.x, p.y, p.z);
      out.normal.push(n.x, n.y, n.z);
      const k = petal ? 0.62 + 0.38 * t : 0.55 + 0.45 * t;
      out.color.push(colour.r * k, colour.g * k, colour.b * k);
      out.petal.push(petal);
    }
    if (i) {
      const k = base + i * 2;
      out.index.push(k - 2, k - 1, k, k - 1, k + 1, k);
    }
  }
}
const sprig = (): Sprig => ({ position: [], normal: [], color: [], petal: [], index: [] });
function finish(s: Sprig) {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(s.position, 3));
  g.setAttribute("normal", new THREE.Float32BufferAttribute(s.normal, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(s.color, 3));
  g.setAttribute("petal", new THREE.Float32BufferAttribute(s.petal, 1));
  g.setIndex(s.index);
  return g;
}

/** A petunia: a mound of leaves with open flowers on top. */
export function petunia(rnd: () => number) {
  const s = sprig();
  const root = v(),
    along = v(),
    face = v();
  for (let i = 0; i < 34; i++) {
    const a = i * 2.4 + rnd() * 0.5,
      h = rnd();
    along.set(Math.sin(a), 0.75 - 0.9 * h, Math.cos(a)).normalize();
    const reach = 0.05 + 0.1 * rnd();
    root.set(Math.sin(a) * reach, 0.02 + 0.2 * (1 - h), Math.cos(a) * reach);
    face.set(0, 1, 0).addScaledVector(along, -along.y);
    const c = new THREE.Color(0x3f6b25).lerp(new THREE.Color(0x7c9a3a), rnd());
    blade(s, root, along, face, 0.07 + 0.05 * rnd(), 0.034 + 0.018 * rnd(), 0.35 + 0.4 * rnd(), c, 0);
  }
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < 10; i++) {
    const a = i * 2.4 + 0.7,
      tilt = 0.15 + 0.85 * Math.sqrt(i / 10);
    const axis = v()
      .set(Math.sin(a) * tilt, 1.1 - 0.5 * tilt, Math.cos(a) * tilt + 0.2)
      .normalize();
    const centre = v().set(Math.sin(a) * 0.145 * tilt, 0.19 + 0.09 * (1 - tilt) + 0.03 * rnd(), Math.cos(a) * 0.145 * tilt);
    const side = v().set(axis.y, -axis.x, 0.01).normalize(),
      other = v().crossVectors(axis, side);
    const size = 0.034 + 0.01 * rnd();
    for (let j = 0; j < 5; j++) {
      const b = (j / 5) * 2 * Math.PI + i;
      along
        .copy(side)
        .multiplyScalar(Math.cos(b))
        .addScaledVector(other, Math.sin(b))
        .addScaledVector(axis, 0.42)
        .normalize();
      blade(s, centre, along, axis, size, size * 1.15, 0.28, white, 1, 2);
    }
  }
  return finish(s);
}

/** A ball of leaves with a radius of one. Hedges and ivy use many of them. */
export function foliage(rnd: () => number, leaves = 46) {
  const s = sprig();
  const root = v(),
    along = v(),
    face = v();
  for (let i = 0; i < leaves; i++) {
    const y = 1 - (2 * (i + 0.5)) / leaves,
      a = i * 2.39996,
      r = Math.sqrt(1 - y * y);
    face.set(Math.sin(a) * r, y, Math.cos(a) * r);
    along
      .set(rnd() - 0.5, -0.35 - rnd() * 0.5, rnd() - 0.5)
      .addScaledVector(face, -along.dot(face) + 0.35)
      .normalize();
    root.copy(face).multiplyScalar(0.62 + rnd() * 0.3).addScaledVector(along, -0.2);
    const c = new THREE.Color(0x47682a).lerp(new THREE.Color(0x86a045), rnd() ** 2);
    blade(s, root, along, face, 0.52 + 0.24 * rnd(), 0.36 + 0.14 * rnd(), 0.25, c, 0, 2);
  }
  return finish(s);
}

/** Leaves and petals let the sun through. */
export function growing(geometry: THREE.BufferGeometry, count: number) {
  const material = lit(
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, side: THREE.DoubleSide }),
    {
      key: "growing",
      range: "far",
      vertexHead: "attribute float petal; varying float vPetal;",
      fragmentHead: "varying float vPetal;",
      vertex: `
        vPetal=petal;
        #ifdef USE_INSTANCING_COLOR
          vColor.rgb=petal>.5?color*instanceColor:color*(.62+.5*instanceColor.g);
        #endif`,
      sun: `
        irradiance*=.8;
        RE_Direct(ray,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
        float thin_=saturate(-dot(geometryNormal,ray.direction))*.8+.1;
        vec3 glow_=mix(vec3(1.05,1.2,.45),vec3(1.),vPetal);
        reflectedLight.directDiffuse+=ray.color*thin_*glow_*material.diffuseColor*RECIPROCAL_PI*.75;`,
    },
  );
  const mesh = new THREE.InstancedMesh(geometry, material, count);
  mesh.layers.enable(STATIC_SHADOW);
  return mesh;
}
