import * as THREE from "three";
import { Builder } from "./builder";

const navy = 0x1a2943,
  cream = 0xfaf4e4,
  khaki = 0xd2be96;
type Point = [number, number, number];
const half = Math.PI / 2;
export function officials(b: Builder) {
  function person(
    x: number,
    y: number,
    z: number,
    yaw: number,
    role: "chair" | "line" | "crew",
    skin: number,
    crouch = false,
  ) {
    const crew = role === "crew",
      chair = role === "chair";
    const scale = crew ? 0.915 : 1;
    const basis = new THREE.Matrix4()
      .makeRotationY(yaw)
      .scale(new THREE.Vector3(scale, scale, scale))
      .setPosition(x, y, z);
    b.sub(basis, () => {
      const top = chair ? navy : crew ? navy : 0x99b9d2;
      const pants = crew ? navy : khaki;
      const link = (a: Point, d: Point, from: number, to: number, c: number) => {
        const dir = new THREE.Vector3(...d).sub(new THREE.Vector3(...a));
        const rot = new THREE.Quaternion().setFromUnitVectors(
          new THREE.Vector3(0, 1, 0),
          dir.clone().normalize(),
        );
        const g = new THREE.CylinderGeometry(to, from, dir.length() + 0.021, 9);
        g.applyQuaternion(rot);
        b.add(g, c, [(a[0] + d[0]) / 2, (a[1] + d[1]) / 2, (a[2] + d[2]) / 2]);
      };
      const h = chair ? 0.098 : crouch ? 0.584 : 0.902;
      const lean = crouch ? 0.337 : 0.025;
      for (const s of [-1, 1]) {
        const end: Point = [s * (chair ? 0.123 : 0.245), chair ? -0.274 : 0.074, chair ? 0.478 : s * 0.042];
        const knee: Point = [
          s * (chair ? 0.12 : 0.201),
          chair ? 0.102 : crouch ? 0.39 : 0.48,
          chair ? 0.417 : crouch ? 0.232 : 0.095,
        ];
        link([s * 0.086, h, 0], knee, 0.105, 0.081, pants);
        link(knee, end, 0.078, 0.051, crew ? skin : pants);
        if (crew) link([end[0], 0.197, end[2] + 0.04], end, 0.055, 0.051, cream);
        b.sphere(0.08, crew ? cream : 0x54392a, end[0], end[1], end[2] + 0.043, [0.84, 0.735, 1.68]);
        const elbow: Point = [s * 0.222, h + 0.193, lean + 0.074];
        const sleeve: Point = [s * 0.209, h + 0.281, lean + 0.046];
        const wrist: Point = [
          s * (chair ? 0.089 : 0.163),
          chair ? 0.216 : h - 0.021,
          lean + (chair ? 0.39 : 0.124),
        ];
        link([s * 0.171, h + 0.413, lean], sleeve, 0.079, 0.073, top);
        link(sleeve, elbow, 0.057, 0.048, chair ? navy : skin);
        link(elbow, wrist, 0.052, 0.044, chair ? navy : skin);
        b.sphere(0.05, skin, ...wrist);
      }
      link([0, h, 0], [0, h + 0.427, lean], 0.159, 0.199, top);
      link([0, h - 0.079, 0], [0, h + 0.037, 0.016], 0.147, 0.155, pants);
      link([0, h + 0.403, lean], [0, h + 0.525, lean + 0.024], 0.111, 0.075, cream);
      b.sphere(0.106, skin, 0, h + 0.599, lean + 0.058, [0.912, 1.276, 1.026]);
      b.sphere(0.109, 0x33231e, 0, h + 0.636, lean + 0.014, [0.971, 1.045, 1.033]);
      if (!chair) {
        const col = crew ? navy : cream;
        b.cyl(0.09, 0.119, 0.094, col, 0, h + 0.698, lean + 0.036);
        b.sphere(0.128, col, 0, h + 0.656, lean + 0.112, [0.907, 0.118, 0.98]);
        b.box(0.043, 0.012, 0.015, cream, 0, h + 0.303, lean + 0.172);
      }
    });
  }
  person(-7.72, 2.33, 0, half, "chair", 0xbe8157);
  b.box(0.27, 0.07, 0.81, 0xeae2d1, -7.28, 2.542, 0);
  b.box(0.161, 0.03, 0.285, 0x182d37, -7.28, 2.595, 0.158, [0, 0, -0.17]);
  b.box(0.24, 0.09, 0.79, 0x315443, -7.216, 2.012, 0);
  for (const s of [-1, 1]) {
    person(s * 4.115, 0, -16.457, -s * 0.103, "line", s > 0 ? 0x89523c : 0xecaa76);
    person(s * 7.998, 0, -16.347, -s * 0.318, "crew", s > 0 ? 0xe9a678 : 0x996048);
    person(8.82, 0, s * 6.4, -half, "line", 0xc77e54);
    person(7.326, 0, s * 0.44, -half, "crew", s > 0 ? 0x985a36 : 0xc4916a, true);
  }
}
