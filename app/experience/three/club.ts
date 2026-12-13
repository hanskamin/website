import * as THREE from "three";
import { Builder, canvasTexture } from "./builder";

const pi = Math.PI,
  cream = 0xfff5d9,
  sage = 0x39735b,
  pine = 0x104535,
  gold = 0xf9c56b;

// Local coordinates on the long facade. Positive Z faces the net.
function clubhouse(b: Builder, group: THREE.Group) {
  const facade = new THREE.Matrix4().makeRotationY(pi / 2).setPosition(-13.9, 0, 0);
  b.sub(facade, () => {
    b.box(18.4, 5, 3, 0xe3d8b9, 0, 2.5, 1.5);
    b.box(18.55, 1, 4.3, pine, 0, 0.5, 2.15);
    for (const s of [-1, 1]) {
      // Hipped roof, raised seams and a dormer at each end.
      b.box(18.95, 0.22, 2.45, 0x255346, 0, 5.61, 1.66 + s * 0.99, [s * 0.57, 0, 0]);
      for (let j = -18; j <= 18; j++)
        b.box(0.048, 0.12, 2.44, sage, j * 0.51, 5.73, 1.66 + s, [s * 0.57, 0, 0]);
      b.box(1.48, 1.23, 1.2, cream, s * 6, 5.75, 2.54);
      b.box(1.05, 0.88, 0.1, pine, s * 6, 5.82, 3.16);
      b.box(0.06, 0.92, 0.13, cream, s * 6, 5.82, 3.18);
      b.box(1.7, 0.13, 1.46, sage, s * 6, 6.4, 2.54);
      for (let i = 0; i < 2; i++) {
        b.box(0.96, 1.61, 0.07, 0x305349, s * 9.22, 1.89 + 2 * i, 1.5, [0, pi / 2, 0]);
      }
    }
    b.box(19, 0.2, 0.21, pine, 0, 6.33, 1.66);
    for (const y of [1, 2.9, 5]) {
      b.box(18.95, 0.2, 4.54, cream, 0, y, 2.07);
      b.box(19, 0.07, 4.6, sage, 0, y - 0.14, 2.07);
    }
    for (let i = -5; i <= 5; i++) {
      const x = i * 1.66;
      for (const y of [1.95, 3.98]) {
        b.box(1.43, 1.8, 0.13, cream, x, y, 3.03);
        b.box(1.26, 1.6, 0.12, 0x183833, x, y, 3.11);
        b.box(1.23, 0.5, 0.14, 0x42736a, x, y + 0.5, 3.12);
        for (const s of [-1, 0, 1]) b.box(0.043, 1.62, 0.08, cream, x + s * 0.32, y, 3.2);
        b.box(1.27, 0.055, 0.09, cream, x, y + 0.22, 3.2);
      }
    }
    for (let j = -5; j <= 6; j++) {
      const x = (j - 0.5) * 1.66;
      b.cyl(0.087, 0.113, 4, cream, x, 3, 4.06);
      for (const y of [1.15, 2.77, 3.1, 4.82]) b.box(0.31, 0.22, 0.31, cream, x, y, 4.06);
    }
    for (const y of [1.05, 3.03]) {
      b.box(18.6, 0.11, 0.12, cream, 0, y + 0.59, 4.24);
      b.box(18.6, 0.1, 0.12, cream, 0, y, 4.24);
      for (let i = -46; i <= 46; i++) b.box(0.04, 0.62, 0.05, cream, i * 0.2, y + 0.3, 4.24);
    }
    // Canvas awnings with a scalloped valance.
    for (let i = -21; i <= 21; i++) {
      if (Math.abs(i) < 5) continue;
      const x = i * 0.43,
        color = i % 2 ? cream : 0x308059;
      b.box(0.433, 0.07, 1.66, color, x, 4.72, 3.94, [0.37, 0, 0]);
      b.cyl(0.215, 0.215, 0.065, color, x, 4.4, 4.685, [pi / 2, 0, 0]);
    }
    // Clock tower with a projecting pediment.
    b.box(3.72, 2.13, 2.48, cream, 0, 5.48, 3.11);
    b.box(3.18, 1.85, 0.13, pine, 0, 5.53, 4.4);
    for (const s of [-1, 1]) {
      b.box(0.2, 2.18, 0.22, cream, s * 1.74, 5.58, 4.47);
      b.box(2.47, 0.18, 3.08, pine, s * 1.03, 7.03, 3.3, [0, 0, -s * 0.48]);
      b.box(2.47, 0.09, 3.12, cream, s * 1.03, 6.89, 3.3, [0, 0, -s * 0.48]);
    }
    b.cyl(1.96, 1.96, 2.43, cream, 0, 5.5, 3.1, [pi / 2, 0, 0], 3);
    b.cyl(0.83, 0.83, 0.18, gold, 0, 5.53, 4.58, [pi / 2, 0, 0], 40);
    b.cyl(0.739, 0.739, 0.2, cream, 0, 5.53, 4.6, [pi / 2, 0, 0], 40);
    for (let i = 0; i < 12; i++) {
      const a = (pi * i) / 6;
      b.box(0.041, 0.14, 0.02, pine, 0.6 * Math.sin(a), 5.53 + 0.6 * Math.cos(a), 4.71, [0, 0, -a]);
    }
    b.box(0.067, 0.45, 0.04, pine, -0.16, 5.65, 4.73, [0, 0, 0.92]);
    b.box(0.05, 0.59, 0.04, pine, 0.235, 5.68, 4.76, [0, 0, -1.04]);
    b.sphere(0.073, gold, 0, 5.53, 4.81);
    // Steps to the upper walkway.
    for (let j = 0; j < 5; j++) {
      b.box(3.5, 0.2 * (j + 1), 0.34, cream, 0, 0.1 * (j + 1), 5.84 - j * 0.34);
    }
  });

  const label = canvasTexture(1024, 128, (c) => {
    c.fillStyle = "#0e4337";
    c.fillRect(0, 0, 1024, 128);
    c.fillStyle = "#ffebb4";
    c.textAlign = "center";
    c.font = "bold 76px Georgia, serif";
    c.fillText("C E N T R E   C O U R T", 512, 91);
  });
  const plaque = new THREE.Mesh(
    new THREE.PlaneGeometry(7, 0.875),
    new THREE.MeshBasicMaterial({ map: label }),
  );
  plaque.position.set(10.11, -0.61, 0);
  plaque.rotation.y = pi / 2;
  group.add(plaque);
  for (const s of [-1, 1]) b.sphere(0.075, gold, 10.13, -0.6, 3.36 * s);
}

function gardens(group: THREE.Group, b: Builder, low: boolean) {
  // Reproducible planting plan. Round clusters share one draw call.
  let seed = 821;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const clumps: { matrix: THREE.Matrix4; color: THREE.Color }[] = [];
  const o = new THREE.Object3D();
  function leaf(x: number, y: number, z: number, r: number, col: number, h = 1, d = 1, light = 1) {
    o.position.set(x, y, z);
    o.scale.set(r, h * r, d * r);
    o.rotation.y = rand() * pi;
    o.updateMatrix();
    clumps.push({
      matrix: o.matrix.clone(),
      color: new THREE.Color(col).multiplyScalar(light * (0.81 + rand() * 0.34)),
    });
  }
  function tree(x: number, z: number, h: number, slim = false) {
    const r = slim ? 0.87 : 1.58;
    const color = (slim ? [0x337344, 0x217051, 0x447530] : [0x669c37, 0x96b839, 0x4d902d, 0x7caa39])[
      Math.floor(rand() * (slim ? 3 : 4))
    ];
    const cy = 0.85 + h * 0.5,
      ry = h * 0.48;
    b.cyl(0.105, 0.2, h * 0.72, 0x795331, x, h * 0.36, z);
    leaf(x, cy, z, r * 0.96, color, ry / r, 1, 0.77);
    for (let j = 0; j < (low ? 43 : 62); j++) {
      const a = j * 2.4,
        t = rand() * 2 - 1,
        rad = Math.sqrt(1 - t * t) * r * 0.83;
      leaf(
        x + Math.cos(a) * rad,
        cy + t * ry * 0.87,
        z + Math.sin(a) * rad,
        r * (0.19 + 0.23 * rand()),
        color,
        slim ? 1.94 : 1.13,
        1,
        1 + t * 0.4,
      );
    }
  }
  function border(x: number, y: number, z: number, len: number, alongZ: boolean, flowers = true) {
    b.box(alongZ ? 0.64 : len, 0.46, alongZ ? len : 0.64, 0x295626, x, y + 0.19, z);
    const count = Math.round(len * (low ? 4 : 5));
    for (let i = 0; i < count; i++) {
      const t = (i / count - 0.5) * len,
        k = (rand() - 0.5) * 0.49;
      const px = x + (alongZ ? k : t),
        pz = z + (alongZ ? t : k);
      leaf(px, y + 0.38, pz, 0.22 + rand() * 0.19, rand() < 0.5 ? 0x4d872c : 0x779e2f);
      if (!flowers) continue;
      const col = [0x9775fd, 0x7550d0, 0xcc96ff, 0xfff7ed, 0xef81ae][Math.floor(rand() * 5)];
      for (let j = 0; j < 3; j++)
        leaf(
          px + rand() * 0.26 - 0.13,
          y + 0.56 + rand() * 0.24,
          pz + rand() * 0.27 - 0.135,
          0.085 + rand() * 0.085,
          col,
        );
    }
  }
  for (const s of [-1, 1]) {
    tree(-12, s * 11, 6.5, true);
    tree(-11.48, s * 13.83, 4.44);
    tree(-12.4, s * 16.42, 6.1);
    tree(-9.81, s * 16.3, 4.14, true);
    border(-9.79, 0, s * 13.12, 6.3, true);
    border(-9.49, 2.76, s * 5.79, 6.1, true);
    border(-9.45, 0.74, s * 5.73, 6.46, true);
    tree(8.34 * s, -17.17, 5.21);
    tree(5.96 * s, -17.48, 6.6, true);
    tree(4.44 * s, -17.43, 4.8, true);
    border(6.65 * s, 1.76, -17.1, 5.92, false);
    border(9.56, 0, s * 10.54, 12.25, true);
    border(9.56, 0, s * 2.87, 2.72, true);
  }
  border(-1.6, 0, 17.64, 22.4, false);
  border(0, 1.84, -17.64, 7.4, false, false);
  tree(8.49, 17.19, 2.87, true);
  const leaves = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 1),
    new THREE.MeshLambertMaterial(),
    clumps.length,
  );
  clumps.forEach(({ matrix, color }, i) => {
    leaves.setMatrixAt(i, matrix);
    leaves.setColorAt(i, color);
  });
  leaves.castShadow = leaves.receiveShadow = true;
  group.add(leaves);
}

export function buildClub(low: boolean) {
  const group = new THREE.Group(),
    b = new Builder();
  clubhouse(b, group);
  gardens(group, b, low);
  // Floodlight arrays.
  for (const z of [-14.76, 14.76]) {
    const x = -9.65;
    b.cyl(0.074, 0.13, 7.8, 0x244a3a, x, 3.9, z);
    b.sub(new THREE.Matrix4().makeRotationY(z < 0 ? 0.75 : 2.39).setPosition(x, 7.74, z), () => {
      b.box(2.31, 1.25, 0.22, pine, 0, 0, 0);
      for (let i = -2; i <= 2; i++)
        for (const s of [-1, 1]) {
          b.cyl(0.204, 0.214, 0.16, 0x97a69a, i * 0.436, s * 0.271, 0.14, [pi / 2, 0, 0]);
          b.cyl(0.162, 0.162, 0.17, cream, i * 0.436, s * 0.271, 0.16, [pi / 2, 0, 0]);
        }
    });
  }
  const pennants = new THREE.Group();
  const flags = [0, -8, 8].map((z, i) => {
    const top = i ? 8.4 : 10.22;
    b.cyl(0.034, 0.06, top - 5, cream, -11.92, (top + 5) / 2, z);
    b.sphere(0.104, gold, -11.92, top, z);
    const geo = new THREE.PlaneGeometry(2, 1, 20, 3);
    geo.translate(1, -0.5, 0);
    const flag = new THREE.Mesh(
      geo,
      new THREE.MeshLambertMaterial({ color: i ? 0x218461 : 0x8261bf, side: THREE.DoubleSide }),
    );
    flag.position.set(-11.92, top - 0.16, z);
    flag.rotation.y = 0.55;
    pennants.add(flag);
    return geo;
  });
  group.add(b.build());
  return {
    group,
    pennants,
    update(t: number) {
      flags.forEach((g, i) => {
        const p = g.attributes.position;
        for (let j = 0; j < p.count; j++) {
          const x = p.getX(j);
          p.setZ(j, 0.18 * x * Math.sin(4.2 * x - t * 4 + i + p.getY(j) * 0.49));
        }
        p.needsUpdate = true;
        g.computeVertexNormals();
      });
    },
  };
}
