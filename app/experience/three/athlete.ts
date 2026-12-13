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
  const n = folds ? 32 : 18;
  rings.forEach(([y, rx, rz, z = 0, x = 0], i) => {
    for (let j = 0; j < n; j++) {
      const a = (j * 2 * pi) / n;
      const pleat =
        folds * (Math.sin(a * 9 + y * 6) + 0.5 * Math.cos(a * 13 - y * 13) + 0.45 * Math.sin(4 * a + y * 29));
      vertices.push(x + (rx + pleat) * Math.sin(a), y + 0.34 * pleat, z + (rz + pleat) * Math.cos(a));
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

export function athlete(lefty: boolean) {
  const skin = lefty ? 0xbd7548 : 0xcf906b,
    shade = lefty ? 0x9a5635 : 0xb47556;
  const hair = lefty ? 0x34241e : 0x281f1f;
  const accent = lefty ? 0x879690 : 0xb59a64;
  const b = new Builder();
  const finish = () => b.build(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.76 }));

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
      [-0.048, 0.175, 0.123],
      [-0.013, 0.183, 0.132],
      [0.017, 0.173, 0.133],
      [0.047, 0.178, 0.119],
      [0.081, 0.161, 0.117],
      [0.118, 0.166, 0.102],
      [0.159, 0.148, 0.107],
      [0.26, 0.162, 0.112],
      [0.371, 0.19, 0.132, 0.014],
      [0.428, 0.191, 0.121, 0.009],
      [0.474, 0.178, 0.097],
      [0.504, 0.091, 0.085],
    ],
    0.0048,
  );
  shape(
    b,
    trim,
    [
      [-0.047, 0.18, 0.127],
      [-0.036, 0.181, 0.127],
    ],
    0.0028,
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
      v(0.168 * s, -0.018, -0.044),
      v(0.139 * s, 0.188, -0.05),
      v(0.168 * s, 0.365, -0.063),
      v(0.15 * s, 0.466, -0.055),
    ]);
    tube(b, trim, 0.005, [v(0.171 * s, 0.43, -0.062), v(0.122 * s, 0.437, -0.092), v(0, 0.436, -0.115)]);
  }
  b.box(0.036, 0.013, 0.004, accent, 0, 0.472, -0.101);
  const body = finish();
  shape(
    b,
    0xedece6,
    [
      [-0.093, 0.112, 0.083, -0.009],
      [-0.059, 0.162, 0.127, -0.014],
      [0.009, 0.163, 0.118],
      [0.065, 0.16, 0.113],
    ],
    0.003,
  );
  const hips = finish();

  // Original faces. The headband sits over separate swept locks and the
  // tied ends trail behind it when the player turns.
  shape(b, skin, [
    [-0.121, 0.038, 0.043, 0.05],
    [-0.1, 0.064, 0.069, 0.024],
    [-0.072, 0.078, 0.087, 0.012],
    [-0.022, 0.084, 0.101, 0.003],
    [0.027, 0.085, 0.098],
    [0.086, 0.082, 0.09, -0.006],
    [0.132, 0.049, 0.067, -0.01],
  ]);
  for (const s of [-1, 1]) {
    b.sphere(0.023, skin, s * 0.083, -0.017, -0.004, [0.65, 1.42, 0.89]);
    b.sphere(0.013, shade, s * 0.084, -0.014, -0.004, [0.7, 1.51, 0.72]);
    b.sphere(0.009, 0xeadac7, s * 0.034, 0.001, 0.095, [1.65, 0.59, 0.48]);
    b.sphere(0.0053, hair, s * 0.032, 0.001, 0.099);
    tube(
      b,
      hair,
      0.0045,
      [v(s * 0.014, 0.014, 0.099), v(s * 0.036, 0.02, 0.094), v(s * 0.057, 0.016, 0.079)],
      5,
    );
  }
  shape(b, skin, [
    [-0.041, 0.014, 0.014, 0.101],
    [-0.032, 0.014, 0.02, 0.101],
    [0.007, 0.007, 0.008, 0.095],
  ]);
  b.sphere(0.012, 0x7c4536, 0, -0.068, 0.101, [1.8, 0.256, 0.315]);
  b.sphere(0.103, hair, 0, 0.058, -0.019, [0.994, 1.008, 1.093]);
  b.sphere(0.092, hair, 0, -0.003, -0.06, [0.96, 1.06, 0.84]);
  const rnd = randomSource(lefty ? 244 : 344);
  for (let i = 0; i < 34; i++) {
    const a = (i * pi * 2) / 34;
    const length = 0.067 + (1 - Math.cos(a)) * 0.062 + rnd() * 0.047;
    const lock = (t: number, r: number, y: number) =>
      v(Math.sin(a + t) * r, y, Math.cos(a + t) * r * 1.12 - 0.015);
    tube(
      b,
      [hair, hair, 0x50342a, 0x3e2924][i % 4],
      0.012 + rnd() * 0.009,
      [
        lock(-0.76, 0.036, 0.142),
        lock(-0.22, 0.079, 0.104),
        lock(0, 0.09, 0.039),
        lock(0.11, 0.092, 0.101 - length * 0.81),
        lock(0.21, 0.08, 0.089 - length),
      ],
      9,
    );
  }
  shape(
    b,
    cotton,
    [
      [0.023, 0.111, 0.123, -0.011],
      [0.036, 0.113, 0.126, -0.011],
      [0.059, 0.113, 0.125, -0.01],
      [0.068, 0.109, 0.12, -0.009],
    ],
    0.001,
  );
  b.sphere(0.023, cotton, 0, 0.038, -0.133, [1.6, 0.87, 0.91]);
  for (const s of [-1, 1])
    b.box(0.032, 0.108, 0.014, 0xe7e6e2, s * 0.024, -0.006, -0.149, [0.265, 0, s * 0.44]);
  const head = finish();

  function leg(s: number) {
    shape(b, skin, [
      [-0.473, 0.045, 0.05],
      [-0.44, 0.062, 0.068, 0.008],
      [-0.398, 0.067, 0.067],
      [-0.319, 0.078, 0.085],
      [-0.205, 0.094, 0.108],
      [-0.106, 0.099, 0.11],
      [0.002, 0.082, 0.09],
    ]);
    const end = lefty ? -0.383 : -0.236;
    shape(
      b,
      cotton,
      [
        [end, 0.108, 0.127],
        [end + 0.022, 0.109, 0.131],
        [end + 0.084, 0.099, 0.123],
        [-0.106, 0.113, 0.135],
        [-0.062, 0.101, 0.13, -0.007],
        [0.009, 0.063, 0.087],
      ],
      0.0049,
    );
    shape(
      b,
      trim,
      [
        [end, 0.109, 0.132],
        [end + 0.011, 0.109, 0.133],
      ],
      0.003,
    );
    tube(b, trim, 0.006, [v(0.084 * s, 0, 0), v(0.112 * s, -0.134, 0), v(0.111 * s, end, 0.001)]);
    tube(b, accent, 0.003, [
      v(0.11 * s, -0.12, -0.045),
      v(0.108 * s, -0.148, -0.014),
      v(0.11 * s, -0.182, 0.038),
    ]);
    const thigh = finish();
    shape(b, skin, [
      [-0.436, 0.032, 0.042],
      [-0.329, 0.038, 0.045, -0.014],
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
    const shin = finish();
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
    b.box(0.098, 0.018, 0.013, accent, 0, -0.018, -0.065);
    tube(b, accent, 0.006, [
      v(s * 0.048, 0.016, -0.026),
      v(s * 0.06, -0.036, 0.039),
      v(s * 0.05, -0.039, 0.136),
    ]);
    return { thigh, shin, shoe: finish() };
  }
  function arm() {
    shape(b, skin, [
      [-0.342, 0.038, 0.036],
      [-0.313, 0.046, 0.046],
      [-0.257, 0.047, 0.045],
      [-0.177, 0.064, 0.069, 0.008],
      [-0.094, 0.058, 0.066],
      [-0.045, 0.075, 0.073],
      [0.01, 0.071, 0.07],
      [0.054, 0.049, 0.049],
      [0.068, 0.02, 0.022],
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
          [0.048, 0.058, 0.058],
          [0.06, 0.034, 0.031],
        ],
        0.003,
      );
      shape(b, accent, [
        [-0.192, 0.085, 0.088],
        [-0.185, 0.085, 0.088],
      ]);
    }
    const upper = finish();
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
    b.sphere(0.046, skin, 0, -0.292, 0, [0.91, 1.48, 0.923]);
    for (let i = 0; i < 4; i++) b.sphere(0.013, skin, 0, -0.323 + 0.017 * i, 0.029, [2.6, 0.83, 1]);
    return { upper, lower: finish() };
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
  return { body, head, hips, legs: [leg(-1), leg(1)], arms: [arm(), arm()], racquet };
}
