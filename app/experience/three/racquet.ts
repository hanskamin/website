import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MOVING_SHADOW, ROUGH_SHADOW, lit } from "./light";
import { BLURRED } from "./motion";
import type { PlayerRig } from "./players";

const pi = Math.PI;
type Station = { x: number; y: number; wide: number; deep: number; z?: number };

/** Sweep a rounded box section along a line in the plane of the strings. */
function beam(line: Station[], closed = false, round = 0.62, sides = 16) {
  const position: number[] = [],
    index: number[] = [];
  const n = line.length;
  line.forEach((s, i) => {
    const a = line[closed ? (i + n - 1) % n : Math.max(0, i - 1)],
      b = line[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = (b.y - a.y) / l,
      ny = -(b.x - a.x) / l;
    for (let j = 0; j < sides; j++) {
      const t = (j / sides) * 2 * pi;
      const c = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** round;
      const d = Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** round;
      position.push(s.x + nx * c * s.wide, s.y + ny * c * s.wide, (s.z ?? 0) + d * s.deep);
      if (i === n - 1 && !closed) continue;
      const k = i * sides + j,
        r = i * sides + ((j + 1) % sides),
        up = ((i + 1) % n) * sides;
      index.push(k, up + j, r, r, up + j, up + ((j + 1) % sides));
    }
  });
  if (!closed)
    for (let j = 1; j < sides - 1; j++) index.push(0, j, j + 1, (n - 1) * sides, (n - 1) * sides + j + 1, (n - 1) * sides + j);
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
const tint = (g: THREE.BufferGeometry, paint: (x: number, y: number, z: number) => THREE.Color) => {
  const p = g.getAttribute("position");
  const colour = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) paint(p.getX(i), p.getY(i), p.getZ(i)).toArray(colour, i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(colour, 3));
  return g;
};

const middle = 0.461,
  half = { x: 0.13, y: 0.172 };

/** A graphite frame, a wrapped handle and a bed of 16 by 19 strings. */
export function racquet(rig: PlayerRig) {
  const { lefty } = rig.look;
  const carbon = new THREE.Color(0x15171a),
    paint = new THREE.Color(lefty ? 0xd9a514 : 0x9c1712),
    guard = new THREE.Color(0x08090a);
  const hoop = Array.from({ length: 96 }, (_, i) => {
    const a = (i / 96) * 2 * pi;
    // The head is a little wider at the top than an ellipse.
    const x = Math.sin(a),
      y = Math.cos(a);
    return {
      x: half.x * Math.sign(x) * Math.abs(x) ** 0.93,
      y: middle + half.y * Math.sign(y) * Math.abs(y) ** 0.97,
      wide: 0.0062,
      deep: 0.0112 + 0.0012 * Math.abs(x),
    };
  });
  const throat = [-1, 1].map((s) => {
    const path = new THREE.CatmullRomCurve3(
      [
        [0.006, 0.118],
        [0.0095, 0.16],
        [0.021, 0.206],
        [0.05, 0.262],
        [0.082, 0.315],
        [0.104, 0.352],
      ].map(([x, y]) => new THREE.Vector3(x * s, y, 0)),
    );
    return beam(
      path.getPoints(28).map((p, i) => ({ x: p.x, y: p.y, wide: 0.0078 - (i / 28) * 0.0018, deep: 0.0118 })),
    );
  });
  const band = (y: number, a: number, b: number) => y > a && y < b;
  const frame = tint(mergeGeometries([beam(hoop, true), ...throat])!, (x, y, z) => {
    const outside = ((x / half.x) ** 2 + ((y - middle) / half.y) ** 2) > 1.03;
    if (y > middle + 0.085 && outside && Math.abs(z) < 0.0075) return guard;
    if (band(y, 0.222, 0.3) || band(y, middle - 0.03, middle + 0.05)) return paint;
    return carbon;
  });
  const cup = beam(
    [
      { x: 0, y: 0.092, wide: 0.0168, deep: 0.0152 },
      { x: 0, y: 0.108, wide: 0.0176, deep: 0.0158 },
      { x: 0, y: 0.13, wide: 0.0168, deep: 0.0142 },
    ],
    false,
    0.8,
  );
  tint(cup, () => guard);
  const shell = mergeGeometries([frame, cup])!;
  const body = new THREE.Mesh(
    shell,
    lit(
      new THREE.MeshPhysicalMaterial({
        vertexColors: true,
        roughness: 0.46,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
      }),
      { key: "frame", range: "play" },
    ),
  );

  // The wrap climbs the handle in one long spiral.
  const turns = 11;
  const rows = 150;
  const handle = beam(
    Array.from({ length: rows }, (_, i) => {
      const t = i / (rows - 1);
      const butt = THREE.MathUtils.smoothstep(0.1 - t, 0, 0.08);
      return { x: 0, y: -0.094 + t * 0.192, wide: 0.0163 + butt * 0.0034, deep: 0.0147 + butt * 0.0034 };
    }),
    false,
    0.8,
    24,
  );
  const p = handle.getAttribute("position");
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getZ(i), p.getX(i)) / (2 * pi);
    const f = (((p.getY(i) / 0.192) * turns + a) % 1 + 1) % 1;
    const k = 1 + 0.045 * (THREE.MathUtils.smoothstep(f, 0, 0.12) - 1) + 0.012 * f;
    p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
  }
  handle.computeVertexNormals();
  tint(handle, (_, y) => (y < -0.088 ? guard : new THREE.Color(0xe9e6dd)));
  const grip = new THREE.Mesh(
    handle,
    lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78 }), { key: "wrap", range: "play" }),
  );

  const strings: THREE.BufferGeometry[] = [];
  const gauge = 0.00085;
  const string = (length: number, across: boolean, at: number, phase: number) => {
    // Each string goes over and under the others.
    const steps = 24;
    const line = Array.from({ length: steps + 1 }, (_, i) => {
      const t = (i / steps - 0.5) * length;
      const z = 0.0007 * Math.sin((t / (across ? 0.0152 : 0.0168)) * pi + phase * pi);
      return across
        ? { x: t, y: middle + at, wide: gauge, deep: gauge, z }
        : { x: at, y: middle + t, wide: gauge, deep: gauge, z };
    });
    strings.push(beam(line, false, 1, 5));
  };
  for (let i = 0; i < 16; i++) {
    const x = (i - 7.5) * 0.0152;
    string(2 * half.y * Math.sqrt(1 - (x / half.x) ** 2), false, x, i % 2);
  }
  for (let i = 0; i < 19; i++) {
    const y = (i - 9) * 0.0168 + 0.004;
    string(2 * half.x * Math.sqrt(1 - (y / half.y) ** 2), true, y, i % 2);
  }
  const bed = new THREE.Mesh(
    mergeGeometries(strings)!,
    lit(new THREE.MeshStandardMaterial({ color: 0xcfcab4, roughness: 0.32 }), { key: "string", range: "play" }),
  );
  strings.forEach((g) => g.dispose());
  const all = [body, grip, bed];
  for (const mesh of all) {
    mesh.layers.enable(BLURRED);
    // The strings are thinner than a point of the shadow map.
    if (mesh !== bed) [MOVING_SHADOW, ROUGH_SHADOW].forEach((layer) => mesh.layers.enable(layer));
    rig.racquet.add(mesh);
  }
  rig.dress({
    dispose() {
      for (const mesh of all) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
        mesh.material.dispose();
      }
    },
  });
}
