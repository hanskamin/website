import * as THREE from "three";
import { Builder, canvasFont, canvasTexture, signTexture } from "./builder";
import { randomSource } from "./turf";

const pi = Math.PI,
  half = pi / 2;
const green = 0x134837,
  velvet = 0x0d332c,
  rail = 0xc6d1c7,
  gold = 0xe5c98e,
  purple = 0x513270;
const frame = (x: number, y: number, z: number, yaw = 0) =>
  new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);

// Build a small company of seated extras, each with a different pose, wardrobe,
// complexion and head turn. Reuse their geometry across all the stands.
function audience(group: THREE.Group, random: () => number, target: THREE.Vector3) {
  // Turn each head towards play using the seat's local axes. A single
  // uniform drives the entire crowd, with no per-frame instance uploads.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.sightline = { value: target };
    shader.vertexShader =
      "uniform vec3 sightline;\n" +
      shader.vertexShader.replace(
        "#include <begin_vertex>",
        `
      #include <begin_vertex>
      if (position.y>0.98) {
        vec3 viewLine=normalize(sightline-instanceMatrix[3].xyz);
        float yaw=dot(viewLine,instanceMatrix[0].xyz)*smoothstep(.98,1.07,position.y);
        float c=cos(yaw),s=sin(yaw);
        transformed.xz=mat2(c,-s,s,c)*transformed.xz;
      }`,
      );
  };
  const pick = (a: number[]) => a[Math.floor(random() * a.length)];
  const people = Array.from({ length: 33 }, (_, i) => {
    const b = new Builder();
    const skin = pick([0xe1aa80, 0x994c30, 0xeeb790, 0xb6764e, 0x74432f, 0xf5ccac, 0xd99770]);
    const shirt = pick([
      0xf2eeeb, 0x376791, 0xfffdec, 0xb2c8d2, 0xda8981, 0x444365, 0x6e87a0, 0x5c657f, 0xffd89c, 0xc5bada,
      0xfff8da, 0x342e3e,
    ]);
    const hair = pick([0x382520, 0x503629, 0x26201b, 0xb48d62, 0x75655a, 0xbcb4a6]);
    const pants = pick([0x282934, 0xb3a486, 0x22303e, 0x40414a]);
    const lean = random() * 0.36 - 0.09;
    b.box(0.47, 0.12, 0.45, green, 0, 0.354, 0);
    b.box(0.46, 0.53, 0.092, green, 0, 0.61, -0.21, [-0.16, 0, 0]);
    if (i) {
      for (const s of [-1, 1]) {
        b.box(0.142, 0.138, 0.44, pants, s * 0.1, 0.476, 0.134);
        b.cyl(0.071, 0.042, 0.398, pants, s * 0.109, 0.237, 0.277, [0.21, 0, 0], 5);
      }
      b.sub(new THREE.Matrix4().makeRotationX(lean).setPosition(0, 0.48, 0), () => {
        b.cyl(0.189, 0.158, 0.509, shirt, 0, 0.262, 0, undefined, 7);
        for (const s of [-1, 1]) {
          b.cyl(0.069, 0.043, 0.33, shirt, s * 0.184, 0.336, 0.052, [-0.32, 0, 0], 5);
          b.cyl(0.052, 0.035, 0.235, skin, s * 0.137, 0.164, 0.186, [1.3, s * -0.5, 0], 5);
        }
        b.cyl(0.062, 0.078, 0.126, skin, 0, 0.53, 0, undefined, 6);
        b.sub(frame(0, 0.643, 0.024, random() * 1.7 - 0.85), () => {
          b.add(new THREE.SphereGeometry(0.108, 7, 5), skin, [0, 0, 0], undefined, [0.92, 1.28, 1.01]);
          b.add(new THREE.SphereGeometry(0.111, 7, 4), hair, [0, 0.054, -0.032], undefined, [
            1,
            i % 4 ? 0.91 : 1.58,
            1.06,
          ]);
          if (i % 3 === 0) {
            b.cyl(0.094, 0.126, 0.094, 0xefdfc2, 0, 0.124, 0, undefined, 8);
            b.cyl(0.19, 0.19, 0.023, 0xf7e8ca, 0, 0.09, 0.01, undefined, 9);
          }
          if (i % 4 === 1) b.box(0.16, 0.039, 0.05, 0x2e2520, 0, 0.006, 0.09);
        });
      });
    }
    return { source: b.build(material), poses: [] as THREE.Matrix4[], shades: [] as THREE.Color[] };
  });
  return {
    seat(pose: THREE.Matrix4, shade: number) {
      const idx = random() < 0.036 ? 0 : 1 + Math.floor(random() * (people.length - 1));
      const person = people[idx];
      person.poses.push(pose.scale(new THREE.Vector3(1, 0.91 + random() * 0.15, 1)));
      person.shades.push(new THREE.Color(1, 0.98, 0.98).multiplyScalar(shade * (0.58 + random() * 0.51)));
    },
    finish() {
      for (const { source, poses, shades } of people) {
        const mesh = new THREE.InstancedMesh(source.geometry, source.material, poses.length);
        poses.forEach((matrix, i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, shades[i]);
        });
        mesh.receiveShadow = true;
        group.add(mesh);
      }
    },
  };
}

function clock() {
  const map = canvasTexture(512, 512, (c) => {
    c.translate(256, 256);
    c.fillStyle = "#fbf6de";
    c.beginPath();
    c.arc(0, 0, 254, 0, pi * 2);
    c.fill();
    c.fillStyle = "#142b23";
    for (let i = 0; i < 60; i++) {
      c.fillRect(i % 5 ? -2 : -6, -235, i % 5 ? 4 : 12, i % 5 ? 13 : 36);
      c.rotate(pi / 30);
    }
    c.textAlign = "center";
    c.font = canvasFont(34);
    c.fillText("SW 19", 0, 110);
    for (const [angle, length] of [
      [-1.87, 125],
      [0.84, 190],
    ]) {
      c.save();
      c.rotate(angle);
      c.fillRect(-8, -length, 16, length + 28);
      c.restore();
    }
  });
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.704, 48), new THREE.MeshBasicMaterial({ map }));
  face.position.set(-10.86, 5.45, 0);
  face.rotation.y = half;
  return face;
}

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
  const plane = new THREE.PlaneGeometry(2.37, 1.21, 22, 4).translate(1.185, -0.6, 0);
  return new THREE.Mesh(plane, new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide }));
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
  const sprig = new Builder();
  for (let j = 0; j < 8; j++) {
    const a = j * 2.4;
    sprig.add(
      new THREE.IcosahedronGeometry(0.105, 0),
      j % 2 ? 0x406534 : 0x6e8633,
      [0.182 * Math.sin(a), rnd() * 0.12, 0.175 * Math.cos(a)],
      [0.6, a, 0],
      [1, 1.22, 0.74],
    );
  }
  for (let j = 0; j < 6; j++)
    sprig.add(new THREE.IcosahedronGeometry(0.09, 0), 0xfff4fd, [
      (rnd() - 0.5) * 0.32,
      0.1 + rnd() * 0.16,
      (rnd() - 0.5) * 0.33,
    ]);
  const prototype = sprig.build(),
    count = Math.floor(length * 5);
  const plants = new THREE.InstancedMesh(prototype.geometry, prototype.material, count);
  for (let i = 0; i < count; i++) {
    plants.setMatrixAt(
      i,
      frame(length * (i / count - 0.497), 0.42, (rnd() - 0.5) * 0.26, rnd() * 6).premultiply(basis),
    );
    plants.setColorAt(
      i,
      new THREE.Color([0xbd8ccd, 0x9960cc, 0xfff9ee, 0xd486ac, 0x7f5fb8][Math.floor(rnd() * 5)]),
    );
  }
  plants.receiveShadow = true;
  group.add(plants);
}

// A stand is a straight run and a quarter circle of increasing radius.
// Keeping each tier concentric closes the corners without intersecting aisles.
function stand(group: THREE.Group, side: -1 | 0 | 1, target: THREE.Vector3) {
  const rnd = randomSource(78348 + side);
  const crowd = audience(group, rnd, target);
  const b = new Builder();
  const halfLength = side ? 14.75 : 7.25;
  const origin = side ? frame(side * 9.5, 0, 0, -side * half) : frame(0, 0, -17);
  const sign = side < 0 ? -1 : 1;
  const steps = side ? [-11.2, -4.35, 4.35, 11.2] : [-4.35, 4.35];
  function arc(z: number, theta: number, y = 0) {
    return frame(
      sign * (7.25 + (2.25 - z) * Math.sin(theta)),
      y,
      -14.75 - (2.25 - z) * Math.cos(theta),
      -theta * sign,
    );
  }
  function course(length: number, y: number, z: number, h: number, d: number, col: number) {
    b.sub(origin, () => b.box(length, h, d, col, 0, y, z));
    if (!side) return;
    const step = half / 9;
    for (let i = 0; i < 9; i++) {
      const w = 2 * (2.25 - z + d / 2) * Math.tan(step / 2);
      b.sub(arc(z, (i + 0.5) * step), () => b.box(w, h, d, col, 0, y, 0));
    }
  }
  course(halfLength * 2, 1.04, -0.16, 2.08, 0.32, green);
  course(halfLength * 2, 2.1, -0.14, 0.079, 0.42, 0x458061);
  course(halfLength * 2, 2.32, -0.14, 0.032, 0.054, rail);
  b.sub(origin, () => {
    for (let x = -halfLength + 0.3; x < halfLength; x += 1.35) {
      b.box(0.038, 0.264, 0.036, rail, x, 2.22, -0.14);
      b.box(0.031, 2, 0.012, 0x113c33, x, 1, 0.005);
    }
  });
  for (let row = 0; row < 10; row++) {
    const gallery = row >= 6,
      depth = 0.733;
    const y = 1.86 + row * 0.405 + (gallery ? 1.09 + (row - 6) * 0.083 : 0);
    const z = -0.7 - row * depth;
    course(halfLength * 2, y / 2, z, y, depth + 0.004, row % 2 ? 0x183930 : 0x122b26);
    course(halfLength * 2, y - 0.04, z, 0.082, depth + 0.016, 0x436052);
    if (row === 6) {
      for (const [off, h, col] of [
        [-0.56, 0.9, green],
        [-0.82, 0.23, purple],
        [-1, 0.052, gold],
        [0.18, 0.047, rail],
      ]) {
        course(halfLength * 2, y + off, z + 0.37, h, 0.14, col);
      }
    }
    const dim = gallery ? 0.44 - (row - 6) * 0.093 : 0.79 - row * 0.078;
    const n = Math.floor((halfLength * 2) / 0.536);
    for (let i = 0; i < n; i++) {
      const x = ((i + 0.5) * 2 * halfLength) / n - halfLength;
      if (steps.some((step) => Math.abs(step - x) < 0.54)) continue;
      if (!side && row < 3 && Math.abs(x) < 3.62) continue;
      if (side < 0 && row < 6 && Math.abs(x) < 3.68) continue;
      crowd.seat(frame(x, y, z).premultiply(origin), dim);
    }
    if (side) {
      const count = Math.floor(((2.25 - z) * half) / 0.54);
      for (let i = 0; i < count; i++) crowd.seat(arc(z, ((i + 0.5) * half) / count, y), dim);
    }
    b.sub(origin, () => {
      for (const x of steps) {
        b.box(0.94, 0.23, depth / 2, 0x85958b, x, y + 0.115, z - 0.182);
        b.box(0.946, 0.055, depth / 2, 0xabb4a4, x, y + 0.02, z + 0.186);
        for (const s of [-1, 1]) {
          if (row % 2 === 0) b.box(0.041, 0.85, 0.042, rail, x + s * 0.45, y + 0.43, z);
          if (row !== 5 && row !== 9)
            b.box(0.041, 0.038, 0.91, rail, x + s * 0.45, y + 1.06, z - 0.357, [
              gallery ? 0.59 : 0.506,
              0,
              0,
            ]);
        }
      }
    });
  }
  // Open centre, period steel lattice and spectator canopy.
  course(halfLength * 2, 4.44, -7.84, 8.92, 0.19, velvet);
  course(halfLength * 2, 9.04, -6.31, 0.143, 3.71, 0xb2bcb1);
  course(halfLength * 2, 8.957, -4.466, 0.28, 0.17, green);
  course(halfLength * 2, 9.09, -4.438, 0.055, 0.2, rail);
  course(halfLength * 2, 8.53, -4.524, 0.049, 0.069, rail);
  b.sub(origin, () => {
    const divisions = side ? 12 : 6;
    const width = (halfLength * 2) / divisions;
    for (let i = 0; i <= divisions; i++) {
      const x = i * width - halfLength;
      b.box(0.12, 2.44, 0.118, green, x, 7.798, -7.45);
      b.box(0.079, 0.13, 3.45, rail, x, 8.86, -6.23);
      b.box(0.064, 0.085, 3.18, rail, x, 8.235, -6, [-0.24, 0, 0]);
      b.box(0.042, 0.033, 3.57, 0xe0e3d9, x, 9.135, -6.32);
      if (i === divisions) break;
      for (let k = 0; k < 6; k++)
        b.box(0.036, 0.036, 0.603, rail, x + ((k + 0.5) * width) / 6, 8.707, -4.527, [
          half,
          0,
          k % 2 ? 0.81 : -0.81,
        ]);
    }
    if (side === -1) {
      // West enclosure, recessed box, striped pelmet and the club clock.
      b.box(7.54, 2.28, 4.55, velvet, 0, 1.33, -2.66);
      b.box(7.53, 0.48, 0.23, purple, 0, 2.55, -0.39);
      b.box(7.56, 0.06, 0.26, gold, 0, 2.819, -0.38);
      for (let j = 0; j < 3; j++) {
        b.box(7.49, 0.41, 0.79, green, 0, 2.29 + j * 0.38, -1 - j * 0.82);
        for (let i = -6; i <= 6; i++)
          crowd.seat(frame(i * 0.546, 2.5 + j * 0.38, -1 - j * 0.82).premultiply(origin), 0.79);
      }
      for (const s of [-1, 1]) b.cyl(0.05, 0.05, 2.78, rail, s * 3.61, 3.82, -0.92);
      b.box(7.76, 0.22, 4.28, green, 0, 5.07, -2.47, [0.127, 0, 0]);
      b.box(7.85, 0.247, 0.258, 0xf0edd8, 0, 4.8, -0.43);
      for (let i = 0; i < 31; i++)
        b.box(0.25, 0.22, 0.16, i % 2 ? green : 0xe9e7dc, (i - 15) * 0.25, 4.608, -0.39);
      b.box(2.15, 1.69, 1.12, green, 0, 5.46, -1.98);
      b.cyl(0.79, 0.79, 0.097, gold, 0, 5.45, -1.42, [half, 0, 0], 48);
      group.add(clock());
    }
  });
  crowd.finish();
  group.add(b.build());
}

// The two cut faces of the miniature have glazed entry doors and climbing
// foliage. Work in the entrance's local frame so the terraces can be mirrored.
function entrance(group: THREE.Group, b: Builder, basis: THREE.Matrix4, rnd: () => number) {
  const stone = 0xddd2b6;
  b.sub(basis, () => {
    b.box(7.85, 2.26, 0.39, green, 0, 1.112, 0.172);
    for (let i = 0; i < 4; i++) {
      b.box(3.26, 0.165, 2.45 - i * 0.35, stone, 0, 0.081 + i * 0.158, 0.76 - 0.177 * i);
    }
    for (const s of [-1, 1]) {
      b.box(1.08, 1.87, 0.181, 0x0b201e, s * 0.557, 1.565, 0.432);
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
      b.sphere(1, 0x254d27, s * 2.77, 1.16, 1.56, [0.735, 1.315, 0.799]);
    }
  });
  const clusters = new THREE.InstancedMesh(
    new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshLambertMaterial(),
    660,
  );
  for (let i = 0; i < clusters.count; i++) {
    const s = i % 2 ? -1 : 1;
    const a = rnd() * Math.PI * 2;
    let x, y, z;
    const ivy = i < 330;
    if (ivy) {
      x = s * (1.47 + rnd() * 2.24);
      y = 0.78 + rnd() * 0.63 + rnd() * (2.17 - 0.49 * x * (basis.elements[0] > 0.5 ? 1 : -1));
      z = 0.29 + rnd() * 0.286;
    } else {
      const f = rnd();
      x = 2.772 * s + Math.cos(a) * (0.84 - f * 0.39);
      z = 1.45 + Math.sin(a) * (0.854 - f * 0.45);
      y = 0.594 + f * 2.112;
    }
    const size = 0.108 + 0.191 * rnd();
    clusters.setMatrixAt(
      i,
      frame(x, y, z, rnd() * 6)
        .scale(new THREE.Vector3(size, size * 1.38, size))
        .premultiply(basis),
    );
    clusters.setColorAt(i, new THREE.Color(ivy ? 0x5c8138 : 0x6d8b32).multiplyScalar(0.27 + rnd() * 0.83));
  }
  clusters.castShadow = true;
  clusters.receiveShadow = true;
  group.add(clusters);
}

export function buildClub() {
  const group = new THREE.Group(),
    pennants = new THREE.Group();
  const target = new THREE.Vector3();
  stand(group, 0, target);
  stand(group, -1, target);
  const b = new Builder(),
    rnd = randomSource(748);
  const border = new THREE.Group(),
    edge = new Builder();
  bed(edge, border, rnd, 34.36, 9.793, 0, half);
  entrance(border, edge, frame(7.25, 0, -20.95, half), rnd);
  border.add(edge.build());
  group.add(border);
  entrance(group, b, frame(-13.45, 0, 14.75), rnd);

  bed(b, group, rnd, 19.24, 0, 17.31, 0);
  for (const [x, z, union] of [
    [-15.93, -11, 0],
    [-15.93, 0, 1],
    [-15.93, 11, 0],
    [0, -23.51, 1],
    [6.1, -23.51, 0],
  ]) {
    const cloth = flag(!!union);
    b.cyl(0.033, 0.052, 3.13, rail, x, 10.69, z);
    b.sphere(0.081, gold, x, 12.31, z);
    cloth.position.set(x, 12.21, z);
    cloth.rotation.y = 0.96;
    pennants.add(cloth);
  }
  for (const [x, y, z, yaw, width, text] of [
    [10.32, -0.742, 0, half, 10.4, "CENTRE COURT   •   2008"],
    [-9.462, 1.47, 0, half, 5.95, "THE CHAMPIONSHIPS"],
    [0, 1.05, -16.984, 0, 4.87, "WIMBLEDON   2008"],
  ] as const) {
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(width, width * 0.093),
      new THREE.MeshBasicMaterial({ map: signTexture(text, 1536, 147) }),
    );
    sign.position.set(x, y, z);
    sign.rotation.y = yaw;
    group.add(sign);
  }
  group.add(b.build());
  return {
    group,
    pennants,
    border,
    eastStand() {
      const east = new THREE.Group();
      stand(east, 1, target);
      return east;
    },
    update(t: number, ball: THREE.Vector3 | null, dt: number) {
      if (ball) target.lerp(ball, 1 - Math.exp(-dt * 7));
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
