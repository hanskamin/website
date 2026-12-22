import * as THREE from "three";
import { Builder, canvasFont, canvasTexture, signTexture } from "./builder";
import { glow, lit } from "./light";
import { foliage, growing, petunia } from "./plants";
import { randomSource } from "./turf";

const green = 0x134837,
  rail = 0xc6d1c7,
  gold = 0xe5c98e;
const frame = (x: number, y: number, z: number, yaw = 0) =>
  new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);

function flag(union: boolean) {
  const map = canvasTexture(384, 192, (c, w, h) => {
    c.fillStyle = union ? "#1e3058" : "#134837";
    c.fillRect(0, 0, w, h);
    if (!union) {
      c.fillStyle = "#623b7f";
      c.fillRect(0, 0, w, h * 0.52);
      c.fillStyle = "#f6edd4";
      c.font = canvasFont(69);
      c.textAlign = "center";
      c.fillText("HK", w / 2, 119);
      return;
    }
    for (const white of [true, false]) {
      c.strokeStyle = white ? "#fcf8f0" : "#b42a42";
      c.lineWidth = white ? 31 : 13;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(w, h);
      c.moveTo(0, h);
      c.lineTo(w, 0);
      c.stroke();
    }
    for (const white of [true, false]) {
      c.strokeStyle = white ? "#fcf8f0" : "#b42a42";
      c.lineWidth = white ? 62 : 38;
      c.beginPath();
      c.moveTo(w / 2, 0);
      c.lineTo(w / 2, h);
      c.moveTo(0, h / 2);
      c.lineTo(w, h / 2);
      c.stroke();
    }
  });
  const plane = new THREE.PlaneGeometry(2.37, 1.21, 22, 4).translate(1.185, -0.605, 0);
  return new THREE.Mesh(
    plane,
    lit(new THREE.MeshStandardMaterial({ map, roughness: 0.85, side: THREE.DoubleSide }), {
      key: "flag",
      thin: true,
      // A small light at each pole.
      ambient: "irradiance+=vec3(1.5,1.4,1.2);",
      lamp: `
        RE_Direct(ray,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
        reflectedLight.directDiffuse+=ray.color*material.diffuseColor*max(0.,-dot(geometryNormal,ray.direction))*.13;`,
    }),
  );
}

function bed(
  b: Builder,
  group: THREE.Group,
  rnd: () => number,
  length: number,
  x: number,
  z: number,
  yaw: number,
) {
  const basis = frame(x, 0, z, yaw);
  b.sub(basis, () => {
    b.box(length, 0.34, 0.61, green, 0, 0.18, 0);
    b.box(length, 0.084, 0.65, 0x367459, 0, 0.34, 0);
  });
  // Three plants, turned and scaled, fill the box.
  for (let kind = 0; kind < 3; kind++) {
    const count = Math.floor(length * 5);
    const plants = growing(petunia(rnd), count);
    for (let i = 0; i < count; i++) {
      const size = 1.05 + 0.5 * rnd();
      plants.setMatrixAt(
        i,
        frame(length * ((i + kind / 3) / count - 0.49), 0.36, (kind - 1) * 0.17 + (rnd() - 0.5) * 0.1, rnd() * 6)
          .scale(new THREE.Vector3(size, size * (0.9 + 0.3 * rnd()), size))
          .premultiply(basis),
      );
      // The colours run in drifts along the bed.
      const drift = Math.sin((i / count) * length * 1.7 + kind) + (rnd() - 0.5) * 1.6;
      plants.setColorAt(
        i,
        new THREE.Color(drift > 0.55 ? 0xf6f1ee : drift > -0.35 ? 0x6a2fa6 : [0x8d4fc0, 0xc65a94, 0x4e2a8c][Math.floor(rnd() * 3)]),
      );
    }
    group.add(plants);
  }
}

// The two cut faces of the miniature have glazed entry doors and climbing
// foliage. Work in the entrance's local frame so the terraces can be mirrored.
function entrance(group: THREE.Group, b: Builder, basis: THREE.Matrix4, rnd: () => number) {
  const stone = 0xddd2b6;
  b.sub(basis, () => {
    b.box(7.85, 2.26, 0.39, green, 0, 1.112, 0.172);
    b.finish("concrete");
    for (let i = 0; i < 4; i++) {
      b.box(3.26, 0.165, 2.45 - i * 0.35, stone, 0, 0.081 + i * 0.158, 0.76 - 0.177 * i);
    }
    for (const s of [-1, 1]) {
      b.finish("window");
      b.box(1.08, 1.87, 0.181, 0x0b201e, s * 0.557, 1.565, 0.432);
      b.finish("paint");
      for (let k = 0; k < 5; k++) b.box(0.025, 1.525, 0.058, rail, s * (0.038 + k * 0.245), 1.584, 0.521);
      for (let k = 0; k < 4; k++) b.box(1.02, 0.029, 0.058, rail, s * 0.55, 0.831 + k * 0.505, 0.521);
      b.cyl(0.104, 0.113, 2.134, stone, s * 1.31, 1.649, 0.722);
      b.box(0.365, 0.26, 0.39, stone, s * 1.31, 0.718, 0.73);
    }
    b.box(3.281, 0.214, 1.211, green, 0, 2.681, 0.455);
    b.box(3.314, 0.065, 1.239, gold, 0, 2.633, 0.462);
    for (let k = -6; k <= 6; k++) b.box(0.25, 0.15, 0.122, k % 2 ? green : stone, k * 0.248, 2.501, 1.023);
    for (const s of [-1, 1]) {
      b.box(2.12, 0.365, 2.35, green, s * 2.79, 0.182, 1.47);
      b.box(2.17, 0.076, 2.4, rail, s * 2.79, 0.396, 1.47);
      b.finish("leaves");
      b.sphere(1, 0x254d27, s * 2.77, 1.16, 1.56, [0.735, 1.315, 0.799]);
      b.finish("paint");
    }
  });
  const clusters = growing(foliage(rnd), 900);
  for (let i = 0; i < clusters.count; i++) {
    const s = i % 2 ? -1 : 1;
    const a = rnd() * Math.PI * 2;
    let x, y, z;
    const ivy = i < 380;
    if (ivy) {
      x = s * (1.47 + rnd() * 2.24);
      y = 0.78 + rnd() * 0.63 + rnd() * (2.55 + 0.34 * x * Math.sign(basis.elements[12]));
      z = 0.29 + rnd() * 0.286;
    } else {
      const f = rnd();
      x = 2.772 * s + Math.cos(a) * (0.84 - f * 0.39);
      z = 1.45 + Math.sin(a) * (0.854 - f * 0.45);
      y = 0.594 + f * 2.112;
    }
    const size = 0.13 + 0.15 * rnd();
    clusters.setMatrixAt(
      i,
      frame(x, y, z, rnd() * 6)
        .scale(new THREE.Vector3(size, size * 1.15, size))
        .premultiply(basis),
    );
    clusters.setColorAt(i, new THREE.Color().setScalar((ivy ? 0.2 : 0.35) + rnd() * 0.8));
  }
  group.add(clusters);
}

export function buildClub() {
  const group = new THREE.Group(),
    pennants = new THREE.Group();
  const b = new Builder(),
    rnd = randomSource(748);
  for (const s of [-1, 1]) {
    b.finish("concrete");
    b.box(14.58, 0.13, 3.42, 0x85977e, s * 18.1, 0, 18.68);
    b.finish("paint");
    entrance(group, b, frame(s * 17.95, 0, 17.14), rnd);
    for (const side of [-1, 1]) {
      bed(b, group, rnd, 4.98, s * 17.95 + side * 4.57, 19.92, 0);
    }
  }
  bed(b, group, rnd, 21.94, 0, 19.92, 0);
  for (const [x, z, union] of [
    [-21.55, 13, 0],
    [-21.55, -10, 1],
    [0, -30.51, 0],
    [21.55, -10, 1],
    [21.55, 13, 0],
  ]) {
    const cloth = flag(!!union);
    b.cyl(0.054, 0.071, 3.8, rail, x, 14.11, z);
    b.sphere(0.081, gold, x, 16.09, z);
    cloth.position.set(x, 15.96, z);
    cloth.rotation.y = 0.52;
    cloth.scale.setScalar(1.27);
    pennants.add(cloth);
  }
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(13, 1.21),
    glow(new THREE.MeshBasicMaterial({ map: signTexture("CENTRE COURT   •   2008", 1536, 147) }), 1.1),
  );
  sign.position.set(0, -0.87, 20.53);
  group.add(sign);
  group.add(b.build());
  return {
    group,
    pennants,
    update(t: number) {
      pennants.children.forEach((f, i) => {
        const p = (f as THREE.Mesh).geometry.attributes.position;
        for (let j = 0; j < p.count; j++) {
          const x = p.getX(j);
          const wave = 0.138 * Math.sin(x * 3.9 - t * 4 + i) + 0.051 * Math.cos(x * 6.6 - t * 4.6 + i);
          p.setZ(j, x * wave * 0.78);
          p.setY(j, -Math.floor(j / 23) * 0.3025 + x * (wave * 0.21 - 0.067));
        }
        p.needsUpdate = true;
      });
    },
  };
}
