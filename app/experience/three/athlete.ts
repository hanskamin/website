import * as THREE from "three";
import { Builder } from "./builder";
import { randomSource } from "./turf";

type Ring = [y: number, rx: number, rz: number, z?: number, x?: number];
const pi = Math.PI,
  cotton = 0xf9f8f3,
  trim = 0xdbdcd6,
  shadow = 0xb8b9b4;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

// Profiles run bottom to top. Offset each section independently so calves,
// kneecaps, the back of the skull and the arch of the foot have different
// silhouettes in elevation and in profile.
function shape(b: Builder, color: number, rings: Ring[], folds = 0) {
  const vertices: number[] = [],
    faces: number[] = [];
  const n = folds ? 52 : rings[0][1] < 0.003 ? 6 : 26;
  rings.forEach(([y, rx, rz, z = 0, x = 0], i) => {
    for (let j = 0; j < n; j++) {
      const a = (j * 2 * pi) / n;
      const pleat =
        folds * (Math.sin(a * 9 + y * 6) + 0.5 * Math.cos(a * 13 - y * 13) + 0.45 * Math.sin(4 * a + y * 29));
      const crease =
        folds * (0.59 * Math.sin(71 * y + 3 * Math.sin(2 * a + y * 17)) + 0.44 * Math.sin(a * 5 - y * 56));
      vertices.push(
        x + (rx + pleat + crease) * Math.sin(a),
        y + 0.55 * pleat,
        z + (rz + pleat + crease) * Math.cos(a),
      );
      const k = i * n + j,
        r = i * n + ((j + 1) % n);
      if (i) faces.push(k - n, r - n, k, r - n, r, k);
      if (j > 0 && j < n - 1) {
        if (i === 0) faces.push(0, r, k);
        if (i === rings.length - 1) faces.push(i * n, k, r);
      }
    }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geo.setIndex(faces);
  geo.computeVertexNormals();
  b.add(geo, color, [0, 0, 0]);
}
function tube(b: Builder, color: number, r: number, path: THREE.Vector3[], steps = 10) {
  b.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path), steps, r, 6), color, [0, 0, 0]);
}

// Join both hems to the same waist. Each leg is skinned between the hip
// and the femur so a stride opens the fabric without separating the seams.
function shorts(long: boolean) {
  const n = 40;
  const hem = long ? -0.352 : -0.229;
  const rows = [
    hem,
    hem + 0.009,
    hem + 0.016,
    hem + 0.041,
    (hem - 0.102) / 2,
    -0.121,
    -0.094,
    -0.07,
    -0.047,
    -0.017,
    0.003,
    0.038,
    0.068,
  ];
  const colors: number[] = [],
    faces: number[] = [];
  const local: THREE.Vector3[] = [],
    waist: THREE.Vector3[] = [],
    weights: number[] = [];
  for (const side of [-1, 1]) {
    for (const [i, y] of rows.entries()) {
      const start = local.length;
      for (let j = 0; j < n; j++) {
        const a = (j * 2 * pi) / n;
        const k = start + j,
          next = start + ((j + 1) % n);
        const seam = Math.abs(j - n / 4);
        const w = THREE.MathUtils.smoothstep(-y, 0.024, 0.169);
        const fold =
          0.0033 * Math.sin(7 * a + y * 12) +
          0.0026 * Math.sin(11 * a - y * 13) +
          0.002 * Math.cos(4 * a + y * 56);
        const edge = Math.cos(a);
        const radius = 0.091 + 0.014 * THREE.MathUtils.smoothstep(y, hem, -0.102) + fold;
        local.push(v(side * radius * Math.sin(a), y, (radius + 0.02) * edge - 0.004));
        // Collapse the inside half of each loop onto the shared centre seam.
        const outside = j <= n / 2;
        const u = outside ? a : 2 * pi - a;
        const width = 0.187 - 0.029 * THREE.MathUtils.smoothstep(y, -0.043, 0.057);
        waist.push(
          v(outside ? side * (width + fold) * Math.sin(u) : 0, y, (0.127 + fold) * Math.cos(u) - 0.004),
        );
        weights.push(w);
        const shade =
          (j === n / 4 && i < 8 ? 0.58 : seam === 1 || i === 1 ? 0.78 : 0.94) *
          (0.76 + 0.24 * THREE.MathUtils.smoothstep(y, -0.134, -0.026)) *
          (1 - 0.31 * Math.max(0, -Math.sin(a)));
        colors.push(shade, shade, shade * 0.96);
        if (i) {
          if (side === 1) faces.push(k - n, next - n, k, next - n, next, k);
          else faces.push(k, next - n, k - n, k, next, next - n);
        }
      }
    }
  }
  const geometry = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(local.length * 3), 3).setUsage(
    THREE.DynamicDrawUsage,
  );
  geometry.setAttribute("position", pos);
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(faces);
  const mesh = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide }),
  );
  mesh.frustumCulled = false;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const point = v(0, 0, 0),
    base = v(0, 0, 0);
  function fit(hips: THREE.Object3D, legs: { thigh: THREE.Mesh }[]) {
    for (let i = 0; i < local.length; i++) {
      const leg = legs[i < local.length / 2 ? 0 : 1].thigh;
      point.copy(local[i]).applyQuaternion(leg.quaternion).add(leg.position);
      base.copy(waist[i]).applyQuaternion(hips.quaternion).add(hips.position);
      base.lerp(point, weights[i]);
      pos.setXYZ(i, base.x, base.y, base.z);
    }
    pos.needsUpdate = true;
    geometry.computeVertexNormals();
  }
  return { mesh, fit };
}

export function athlete(lefty: boolean) {
  const skin = lefty ? 0xbd7548 : 0xcf906b,
    shade = lefty ? 0x9a5635 : 0xb47556;
  const hair = lefty ? 0x34241e : 0x281f1f;
  const accent = lefty ? 0x879690 : 0xb59a64;
  const b = new Builder();
  // Local contact shade survives motion and software rendering. Keep the
  // knitted fabric a little cooler than the skin in the folds.
  const finish = (occlude?: (x: number, y: number, z: number) => number) => {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84 });
    const mesh = b.build(mat);
    const { position, color, normal } = mesh.geometry.attributes;
    for (let i = 0; i < position.count; i++) {
      const x = position.getX(i),
        y = position.getY(i),
        z = position.getZ(i);
      const ambient = occlude?.(x, y, z) ?? 1;
      const cloth = color.getZ(i) > 0.52;
      const light =
        ambient *
        (1 + 0.105 * normal.getY(i)) *
        (cloth ? 0.96 + 0.034 * Math.sin(y * 168 + x * 97 + z * 47) : 1);
      color.setXYZ(
        i,
        color.getX(i) * light,
        color.getY(i) * light,
        color.getZ(i) * light * (cloth ? 1.035 : 1),
      );
    }
    return mesh;
  };
  const recess = (v: number, width: number) => Math.exp(-((v / width) ** 2));

  // The neck, clavicles and shirt move together. Leave enough cloth below
  // the belt to cover the separate shorts through the whole shoulder turn.
  shape(b, shade, [
    [0.427, 0.083, 0.077],
    [0.536, 0.065, 0.068],
    [0.619, 0.069, 0.069, 0.014],
  ]);
  shape(
    b,
    cotton,
    [
      [-0.038, 0.139, 0.094],
      [-0.009, 0.152, 0.102],
      [0.017, 0.173, 0.133],
      [0.047, 0.178, 0.119],
      [0.063, 0.173, 0.119],
      [0.081, 0.161, 0.117],
      [0.094, 0.169, 0.12],
      [0.118, 0.166, 0.102],
      [0.137, 0.157, 0.111],
      [0.159, 0.154, 0.11],
      [0.197, 0.159, 0.107],
      [0.22, 0.156, 0.11],
      [0.26, 0.162, 0.112],
      [0.292, 0.172, 0.118, 0.005],
      [0.321, 0.182, 0.121, 0.012],
      [0.35, 0.187, 0.128, 0.014],
      [0.371, 0.19, 0.132, 0.014],
      [0.405, 0.192, 0.128, 0.012],
      [0.428, 0.191, 0.121, 0.009],
      [0.474, 0.178, 0.097],
      [0.504, 0.091, 0.085],
    ],
    0.0054,
  );
  shape(b, trim, [
    [0.493, 0.102, 0.087],
    [0.514, 0.086, 0.077],
  ]);
  if (!lefty) {
    shape(b, cotton, [
      [0.435, 0.137, 0.117, 0.012],
      [0.521, 0.088, 0.087],
      [0.542, 0.082, 0.079],
    ]);
    shape(b, accent, [
      [0.531, 0.086, 0.086],
      [0.538, 0.085, 0.084],
    ]);
    tube(b, trim, 0.011, [v(0, 0.347, 0.148), v(0, 0.438, 0.14), v(0, 0.503, 0.105)]);
    for (let j = 0; j < 3; j++) b.sphere(0.006, accent, 0, 0.363 + j * 0.033, 0.159 - j * 0.006);
  }
  for (const s of [-1, 1]) {
    tube(b, trim, 0.004, [
      v(0.15 * s, 0.01, -0.044),
      v(0.139 * s, 0.188, -0.05),
      v(0.168 * s, 0.365, -0.063),
      v(0.15 * s, 0.466, -0.055),
    ]);

    if (lefty)
      tube(b, trim, 0.008, [
        v(0.14 * s, 0.484, -0.053),
        v(0.156 * s, 0.444, -0.069),
        v(0.177 * s, 0.373, -0.044),
        v(0.165 * s, 0.31, 0.018),
      ]);
  }
  b.box(0.026, 0.009, 0.005, accent, 0, 0.463, -0.104);
  const body = finish(
    (x, y, z) =>
      1 -
      0.3 * recess(y - 0.495, 0.054) -
      0.18 * recess(y - 0.056, 0.044) -
      0.31 * recess(Math.abs(x) - 0.184, 0.057) * recess(y - 0.372, 0.106) -
      0.116 * recess(z + 0.109, 0.061) * recess(x, 0.052),
  );
  const hips = new THREE.Group();
  const kit = shorts(lefty);

  // Headband over swept locks, with a pair of creased cloth tails.
  // Model the orbital recesses, cheeks and bridge in one surface. This
  // keeps the lighting continuous through the close courtside shots.
  const face: Ring[] = [
    [-0.123, 0.033, 0.039, 0.052],
    [-0.112, 0.047, 0.052, 0.045],
    [-0.094, 0.062, 0.071, 0.028],
    [-0.076, 0.071, 0.083, 0.016],
    [-0.068, 0.072, 0.09, 0.012],
    [-0.055, 0.075, 0.092, 0.01],
    [-0.04, 0.079, 0.096, 0.008],
    [-0.025, 0.083, 0.099, 0.004],
    [-0.011, 0.083, 0.101, 0.002],
    [0.001, 0.084, 0.099, 0],
    [0.014, 0.085, 0.102, 0],
    [0.024, 0.085, 0.102, 0],
    [0.045, 0.084, 0.097, 0],
    [0.087, 0.081, 0.088, -0.006],
    [0.132, 0.049, 0.065, -0.01],
  ];
  const vertices: number[] = [],
    triangles: number[] = [];
  const slices = 64;
  face.forEach(([y, width, depth, centre = 0], i) => {
    for (let j = 0; j < slices; j++) {
      const a = (j * 2 * pi) / slices;
      const x = width * Math.sin(a) * (lefty ? 1.02 : 0.98);
      const cheek = recess(Math.abs(x) - 0.05, 0.024) * recess(y + 0.029, 0.022);
      const eye = recess(Math.abs(x) - 0.033, 0.021) * recess(y, 0.013);
      const bridge = recess(x, 0.012) * recess(y + 0.023, 0.034);
      const relief = 0.006 * cheek - 0.006 * eye + 0.011 * bridge;
      vertices.push(x, y, centre + depth * Math.cos(a) + relief * Math.max(0, Math.cos(a)));
      const k = i * slices + j,
        r = i * slices + ((j + 1) % slices);
      if (i) triangles.push(k - slices, r - slices, k, r - slices, r, k);
    }
  });
  const skull = new THREE.BufferGeometry();
  skull.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  skull.setIndex(triangles);
  skull.computeVertexNormals();
  b.add(skull, skin, [0, 0, 0]);
  for (const s of [-1, 1]) {
    b.sphere(0.021, skin, s * 0.082, -0.018, -0.004, [0.61, 1.44, 0.9]);
    b.sphere(0.012, shade, s * 0.087, -0.016, -0.004, [0.63, 1.56, 0.83]);
    b.sphere(0.0078, 0xdac0ac, s * 0.032, 0.001, 0.088, [1.68, 0.57, 0.51]);
    b.sphere(0.0047, hair, s * 0.031, 0.001, 0.091);
    tube(
      b,
      shade,
      0.0028,
      [v(s * 0.018, 0.003, 0.098), v(s * 0.032, 0.006, 0.092), v(s * 0.046, 0.003, 0.081)],
      6,
    );
    tube(
      b,
      hair,
      0.004,
      [v(s * 0.015, 0.014, 0.103), v(s * 0.037, 0.02, 0.095), v(s * 0.058, 0.016, 0.076)],
      7,
    );
    b.sphere(0.006, shade, s * 0.009, -0.042, 0.111, [1.11, 0.44, 0.92]);
  }
  shape(b, skin, [
    [-0.045, 0.012, 0.009, 0.104],
    [-0.033, 0.012, 0.017, 0.104],
    [-0.014, 0.008, 0.009, 0.103],
    [0.007, 0.004, 0.005, 0.099],
  ]);
  tube(b, 0x894e41, 0.0027, [v(-0.021, -0.069, 0.098), v(0, -0.066, 0.103), v(0.021, -0.069, 0.098)], 9);
  tube(b, shade, 0.0032, [v(-0.014, -0.072, 0.099), v(0, -0.071, 0.102), v(0.014, -0.072, 0.099)], 8);
  b.sphere(0.103, hair, 0, 0.058, -0.019, [0.994, 1.008, 1.093]);
  b.sphere(0.092, hair, 0, -0.003, -0.06, [0.96, 1.06, 0.84]);
  const rnd = randomSource(lefty ? 244 : 344);
  // Swept, tapered locks. Short sideburns leave the ears exposed.
  for (let i = 0; i < 96; i++) {
    const a = (2 * pi * i) / 96;
    const back = (1 - Math.cos(a)) * 0.5;
    const length = 0.071 + back ** 2 * (lefty ? 0.181 : 0.107) + rnd() * 0.033;
    const r = 0.091 + rnd() * 0.013;
    const twist = 0.14 + rnd() * 0.24;
    const strand = (t: number, width: number): Ring => {
      const angle = a - twist * (1 - t) + 0.076 * Math.sin(5 * t + 2 * a);
      const radius = r * (0.44 + 0.56 * Math.sin(1.88 * t));
      return [
        0.148 - length * t,
        width,
        width,
        Math.cos(angle) * radius * 1.16 - 0.016,
        Math.sin(angle) * radius,
      ];
    };
    shape(b, [hair, 0x39261e, 0x442e23, 0x2e211c, 0x52392a][i % 5], [
      strand(1, 0.001),
      strand(0.88, 0.007),
      strand(0.68, 0.012),
      strand(0.48, 0.011),
      strand(0.31, 0.012),
      strand(0.15, 0.013),
      strand(0, 0.007),
    ]);
  }
  shape(
    b,
    cotton,
    [
      [0.023, 0.116, 0.135, -0.011],
      [0.036, 0.118, 0.138, -0.011],
      [0.059, 0.118, 0.137, -0.01],
      [0.068, 0.114, 0.131, -0.009],
    ],
    0.001,
  );
  b.sphere(0.023, cotton, 0, 0.038, -0.145, [1.6, 0.87, 0.91]);
  for (const s of [-1, 1]) {
    shape(
      b,
      cotton,
      [
        [-0.074 + s * 0.013, 0.016, 0.004, -0.155, s * 0.045],
        [-0.044, 0.017, 0.005, -0.167, s * 0.035],
        [0.011, 0.014, 0.006, -0.154, s * 0.017],
        [0.041, 0.013, 0.005, -0.134, 0],
      ],
      0.0009,
    );
  }
  const head = finish(
    (x, y, z) =>
      1 -
      0.28 * recess(y + 0.106, 0.036) -
      0.2 * recess(y - 0.013, 0.011) -
      0.23 * recess(z + 0.112, 0.032) -
      Math.max(0, z / 0.11) *
        (0.29 * recess(Math.abs(x) - 0.035, 0.024) * recess(y, 0.018) +
          0.22 * recess(x, 0.017) * recess(y + 0.045, 0.01) +
          0.18 * recess(y + 0.081, 0.009) * recess(x, 0.031) +
          0.18 * recess(Math.abs(x) - 0.06, 0.018) * recess(y + 0.061, 0.024)),
  );

  function leg(s: number) {
    if (!lefty)
      shape(b, skin, [
        [-0.473, 0.045, 0.05],
        [-0.44, 0.062, 0.068, 0.008],
        [-0.398, 0.067, 0.067],
        [-0.319, 0.078, 0.085],
        [-0.205, 0.078, 0.099],
      ]);
    if (lefty)
      shape(b, skin, [
        [-0.476, 0.041, 0.047],
        [-0.446, 0.061, 0.068, 0.009],
        [-0.393, 0.067, 0.07],
        [-0.326, 0.072, 0.078],
      ]);
    const thigh = finish((x, y) => 1 - 0.27 * recess(y, 0.093) - 0.25 * recess(x + 0.08 * s, 0.05));
    shape(b, skin, [
      [-0.307, 0.036, 0.044, -0.012],
      [-0.245, 0.056, 0.058, -0.016],
      [-0.16, 0.068, 0.074, -0.023],
      [-0.087, 0.064, 0.069, -0.014],
      [-0.032, 0.055, 0.06],
      [0.005, 0.062, 0.068, 0.004],
      [0.05, 0.045, 0.046],
    ]);
    shape(
      b,
      cotton,
      [
        [-0.468, 0.042, 0.047],
        [-0.401, 0.046, 0.054],
        [-0.372, 0.045, 0.05],
        [-0.36, 0.052, 0.058, -0.009],
        [-0.344, 0.051, 0.058, -0.013],
        [-0.324, 0.051, 0.061, -0.013],
        [-0.253, 0.062, 0.067, -0.014],
        [-0.224, 0.063, 0.068, -0.014],
      ],
      0.0016,
    );
    shape(b, trim, [
      [-0.265, 0.064, 0.069, -0.014],
      [-0.259, 0.062, 0.065, -0.013],
    ]);
    shape(b, accent, [
      [-0.244, 0.066, 0.071, -0.014],
      [-0.237, 0.066, 0.071, -0.014],
    ]);
    const shin = finish((_, y) => 1 - 0.26 * recess(y + 0.409, 0.049) - 0.26 * recess(y, 0.057));
    // The ankle is 84mm above the pitch. Rock the toe, never the heel,
    // through the end of a stride.
    shape(b, shadow, [
      [-0.084, 0.056, 0.134, 0.065],
      [-0.076, 0.064, 0.144, 0.065],
    ]);
    shape(b, cotton, [
      [-0.078, 0.064, 0.144, 0.065],
      [-0.05, 0.065, 0.146, 0.065],
      [-0.023, 0.062, 0.136, 0.062],
      [-0.004, 0.054, 0.087, 0.021],
      [0.041, 0.048, 0.063, -0.008],
    ]);
    for (let i = 0; i < 5; i++) b.box(0.065, 0.007, 0.009, trim, 0, 0.023 - i * 0.011, 0.077 + 0.019 * i);
    shape(b, trim, [
      [-0.048, 0.062, 0.141, 0.061],
      [-0.039, 0.063, 0.144, 0.064],
    ]);
    for (const sign of [-1, 1]) {
      tube(b, accent, 0.0037, [
        v(sign * 0.049, 0.004, -0.019),
        v(sign * 0.06, -0.018, 0.065),
        v(sign * 0.05, -0.031, 0.135),
      ]);
      for (let j = 0; j < 4; j++)
        tube(
          b,
          cotton,
          0.003,
          [
            v(sign * 0.034, 0.022 - j * 0.009, 0.071 + j * 0.018),
            v(0, 0.022 - j * 0.009, 0.083 + j * 0.018),
            v(-sign * 0.03, 0.014 - j * 0.009, 0.092 + j * 0.018),
          ],
          4,
        );
    }
    tube(b, accent, 0.008, [v(-0.044, -0.017, -0.051), v(0, -0.022, -0.071), v(0.044, -0.017, -0.051)]);
    tube(b, accent, 0.006, [
      v(s * 0.048, 0.016, -0.026),
      v(s * 0.06, -0.036, 0.039),
      v(s * 0.05, -0.039, 0.136),
    ]);
    return { thigh, shin, shoe: finish((x, y) => 1 - 0.38 * recess(y + 0.084, 0.029)) };
  }
  // The free hand opens from the knuckles. Its local +Z runs along the
  // fingers, +Y points out of the palm towards the ball during the toss.
  const thumb = lefty ? -1 : 1;
  b.sphere(0.044, skin, 0, 0, 0, [1, 0.47, 1.25]);
  b.sphere(0.028, skin, 0.021 * thumb, 0.004, -0.009, [0.79, 0.74, 1.35]);
  tube(b, skin, 0.012, [
    v(thumb * 0.02, 0.007, -0.014),
    v(thumb * 0.046, 0.019, 0.005),
    v(thumb * 0.052, 0.033, 0.027),
    v(thumb * 0.044, 0.042, 0.044),
  ]);
  b.sphere(0.011, skin, thumb * 0.044, 0.042, 0.044);
  const palm = finish((x, y) => 1 - 0.21 * recess(x, 0.023) * recess(y - 0.02, 0.018));
  for (let i = 0; i < 4; i++) {
    const x = thumb * (1.5 - i) * 0.019;
    const length = [0.082, 0.089, 0.081, 0.067][i];
    const r = 0.0102 - i * 0.00053;
    tube(
      b,
      skin,
      r,
      [
        v(x * 0.89, 0, -0.018),
        v(x, 0, 0),
        v(x * 1.32, 0.002, length * 0.51),
        v(x * 1.47, 0.009, length * 0.81),
        v(x * 1.5, 0.019, length),
      ],
      6,
    );
    b.sphere(r, skin, x * 1.5, 0.019, length);
  }
  const fingers = finish((x, y, z) => 1 - 0.18 * recess(z, 0.019));

  function arm(holding: boolean) {
    shape(b, skin, [
      [-0.342, 0.038, 0.036],
      [-0.313, 0.046, 0.046],
      [-0.257, 0.047, 0.045],
      [-0.177, 0.064, 0.069, 0.008],
      [-0.094, 0.058, 0.066],
      [-0.045, 0.075, 0.073],
      [0.01, 0.071, 0.07],
      [lefty ? 0.054 : 0.035, 0.045, 0.046],
      [lefty ? 0.068 : 0.045, 0.019, 0.021],
    ]);
    if (!lefty) {
      shape(
        b,
        cotton,
        [
          [-0.199, 0.082, 0.084],
          [-0.16, 0.086, 0.089],
          [-0.097, 0.083, 0.09],
          [-0.017, 0.087, 0.09],
          [0.041, 0.071, 0.073],
          [0.067, 0.041, 0.04],
          [0.073, 0.017, 0.018],
        ],
        0.003,
      );
      shape(b, accent, [
        [-0.192, 0.085, 0.088],
        [-0.185, 0.085, 0.088],
      ]);
    }
    const upper = finish((_, y) => 1 - 0.2 * recess(y + 0.312, 0.062) - 0.13 * recess(y, 0.053));
    shape(b, skin, [
      [-0.269, 0.028, 0.027],
      [-0.224, 0.034, 0.033],
      [-0.154, 0.04, 0.042],
      [-0.087, 0.051, 0.052],
      [-0.053, 0.053, 0.054],
      [0.006, 0.046, 0.043],
      [0.032, 0.032, 0.032],
    ]);
    shape(
      b,
      cotton,
      [
        [-0.25, 0.04, 0.039],
        [-0.234, 0.044, 0.043],
        [-0.182, 0.046, 0.045],
        [-0.155, 0.047, 0.047],
      ],
      0.001,
    );
    if (holding) {
      b.sphere(0.046, skin, 0, -0.292, 0, [0.91, 1.48, 0.923]);
      for (let i = 0; i < 4; i++) b.sphere(0.013, skin, 0, -0.323 + 0.017 * i, 0.029, [2.6, 0.83, 1]);
      b.sphere(0.017, skin, 0.021, -0.287, -0.026, [1, 1.95, 1]);
    } else {
      b.sphere(0.031, skin, 0, -0.266, 0, [1, 1.24, 0.9]);
    }
    return { upper, lower: finish((_, y) => 1 - 0.21 * recess(y + 0.26, 0.022) - 0.15 * recess(y, 0.037)) };
  }
  // Racquet local +Y runs up the grip. Closed graphite hoop, split throat,
  // protective strip, overgrip and individual mains and crosses.
  const carbon = 0x24282a,
    paint = lefty ? 0xe6bb3c : 0xb03431;
  b.cyl(0.018, 0.02, 0.202, 0xeee7dc, 0, 0.024, 0);
  for (let i = 0; i < 11; i++) b.cyl(0.02, 0.02, 0.003, 0xc6bca9, 0, -0.066 + 0.016 * i, 0, [0.08, 0, 0]);
  b.cyl(0.023, 0.022, 0.016, carbon, 0, -0.076, 0);
  b.cyl(0.017, 0.023, 0.073, carbon, 0, 0.147, 0);
  for (const s of [-1, 1]) {
    tube(b, carbon, 0.011, [v(s * 0.006, 0.159, 0), v(s * 0.027, 0.228, 0), v(s * 0.101, 0.342, 0)]);
    tube(b, paint, 0.012, [v(s * 0.024, 0.219, 0), v(s * 0.05, 0.265, 0), v(s * 0.089, 0.324, 0)]);
  }
  const hoop = (a: number) => v(0.136 * Math.sin(a), 0.461 + 0.178 * Math.cos(a), 0);
  tube(
    b,
    carbon,
    0.012,
    Array.from({ length: 49 }, (_, i) => hoop((i * pi) / 24)),
    48,
  );
  for (const s of [-1, 1])
    tube(b, paint, 0.0126, [hoop(s * 0.47), hoop(s * 0.94), hoop(s * 1.48), hoop(s * 1.78)]);
  for (let i = -8; i <= 8; i++)
    b.box(0.0021, 0.354 * Math.sqrt(1 - (i / 9) ** 2), 0.0021, trim, i * 0.015, 0.461, 0);
  for (let j = -10; j <= 10; j++)
    b.box(0.271 * Math.sqrt(1 - (j / 11) ** 2), 0.0021, 0.0021, trim, 0, 0.461 + j * 0.016, 0);
  const racquet = finish();
  return {
    body,
    head,
    hips,
    kit,
    legs: [leg(-1), leg(1)],
    arms: [arm(!lefty), arm(lefty)],
    palm,
    fingers,
    racquet,
  };
}
