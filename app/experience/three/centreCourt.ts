import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { Builder, canvasFont, canvasTexture, type Finish } from "./builder";
import { MATCH_X, MATCH_Z, NET_POST_X } from "./constants";
import { gallery } from "./gallery";
import { BANKS, glow, lit } from "./light";
import { matchLawn, randomSource } from "./turf";
import { net, plinth, shadow } from "./stadium";
import { buildClub } from "./club";
import type { GameSnapshot } from "./game";

const pine = 0x114134,
  deep = 0x092f27,
  recess = 0x061915,
  steel = 0x92a39e,
  ivory = 0xecece1;
const pi = Math.PI,
  half = pi / 2;
const frame = (x: number, y: number, z: number, yaw = 0) =>
  new THREE.Matrix4().makeRotationY(yaw).setPosition(x, y, z);

/** Racks of lamps on the inner edge of the roof, turned to the court. */
function floodlights(b: Builder) {
  const lenses = new Builder();
  for (const at of BANKS) {
    const yaw = Math.atan2(-at.x, -at.z * 0.55);
    const rack = frame(at.x, at.y - 0.25, at.z, yaw).multiply(new THREE.Matrix4().makeRotationX(0.42));
    b.sub(rack, () => {
      b.finish("steel");
      for (const y of [-0.62, 0, 0.62]) b.box(4.5, 0.05, 0.07, steel, 0, y, -0.2);
      for (const x of [-2.1, -0.7, 0.7, 2.1]) b.box(0.06, 1.7, 0.07, steel, x, 0, -0.26);
      b.finish("plastic");
      for (let i = 0; i < 24; i++) {
        const x = ((i % 8) - 3.5) * 0.55,
          y = (Math.floor(i / 8) - 1) * 0.62;
        b.cyl(0.21, 0.13, 0.2, 0x191d1e, x, y, -0.08, [half, 0, 0], 14);
        lenses.sub(rack, () => lenses.cyl(0.18, 0.18, 0.02, 0xffffff, x, y, 0.03, [half, 0, 0], 14));
      }
    });
  }
  const lit = lenses.build(glow(new THREE.MeshBasicMaterial({ color: new THREE.Color(1, 0.965, 0.88) }), 46));
  lit.name = "lamps";
  lit.layers.set(0);
  return lit;
}

export function centreCourt(renderer: THREE.WebGLRenderer, fine: boolean, invalidate: () => void) {
  const group = new THREE.Group(),
    moving = new THREE.Group();
  const b = new Builder(),
    rnd = randomSource(617);
  const people = gallery(group, invalidate);
  const club = buildClub();
  moving.add(net(), club.pennants);
  const lawn = matchLawn(renderer, fine);
  group.add(lawn.group, plinth(), shadow(), club.group);
  const sections = [
    { length: 11.6, basis: frame(0, 0, -MATCH_Z), curve: false },
    ...[-1, 1].flatMap((s) => [
      { length: half, basis: frame(s * 5.8, 0, -14.55, (-s * pi) / 4), curve: true },
      { length: 31.55, basis: frame(s * MATCH_X, 0, 1.225, -s * half), curve: false },
    ]),
  ];
  function panel(w: number, h: number, basis: THREE.Matrix4, map: THREE.Texture, dynamic = false) {
    const material = map === wall ? canvas : glow(new THREE.MeshBasicMaterial({ map }), 1.3);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    face.applyMatrix4(basis);
    (dynamic ? moving : group).add(face);
  }
  const wall = canvasTexture(1024, 1024, (c, w, h) => {
    const fold = c.createLinearGradient(0, 0, w, 0);
    for (const [x, col] of [
      [0, "#071f1a"],
      [0.018, "#10362c"],
      [0.12, "#12382e"],
      [0.62, "#10322b"],
      [0.975, "#0c2b25"],
      [1, "#051d17"],
    ] as const)
      fold.addColorStop(x, col);
    c.fillStyle = fold;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 130; i++) {
      const x = rnd() * w,
        y = rnd() * h;
      c.strokeStyle = i % 2 === 0 ? "#02151118" : "#6e91850b";
      c.lineWidth = rnd() * 5;
      c.beginPath();
      c.moveTo(x, y);
      c.quadraticCurveTo(x + 20, y + 51, x + 3, y + rnd() * 290);
      c.stroke();
    }
    const fade = c.createLinearGradient(0, 0, 0, h);
    fade.addColorStop(0, "#031b17b0");
    fade.addColorStop(0.09, "#031b1700");
    fade.addColorStop(0.78, "#031b1700");
    fade.addColorStop(1, "#021611a1");
    c.fillStyle = fade;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 8; i++) {
      c.fillStyle = "#305146";
      c.fillRect(11, 41 + i * 130, 8, 10);
      c.fillRect(1004, 41 + i * 130, 8, 10);
    }
  });
  const canvas = lit(new THREE.MeshStandardMaterial({ map: wall, roughness: 0.6 }), {
    key: "canvas",
    surface: "diffuseColor.rgb*=1.75;",
  });
  for (const [section, { length, basis, curve }] of sections.entries()) {
    const at = (u: number, y: number, d: number) => {
      if (!curve) return frame(u, y, -d).premultiply(basis);
      const r = 5 + d;
      return frame(r * Math.sin(u), y, -r * Math.cos(u), -u).premultiply(basis);
    };
    const width = (d: number) => (curve ? length * (5 + d) : length);
    const run = (y: number, d: number, h: number, depth: number, col: number, coat: Finish = "paint") => {
      b.finish(coat);
      const pieces = curve ? 12 : 1;
      for (let j = 0; j < pieces; j++) {
        const p = at(length * ((j + 0.5) / pieces - 0.5), y, d);
        const span = curve ? 2 * (5 + d + depth / 2) * Math.tan(half / (2 * pieces)) : length;
        b.sub(p, () => b.box(span + 0.005, h, depth, col, 0, 0, 0));
      }
    };
    const back = section === 0;
    const height = back ? 2.84 : 1.42;
    run(height / 2, 0.134, height, 0.25, deep);
    run(height + 0.016, 0.105, 0.069, 0.312, pine);
    run(height + 0.05, 0.057, 0.018, 0.208, 0x3e6654);
    const panels = Math.ceil(width(0) / 1.68);
    for (let j = 0; j < panels; j++) {
      const u = length * ((j + 0.5) / panels - 0.5);
      panel(width(0) / panels + 0.04, height, at(u, height / 2, -0.012), wall);
      b.finish("steel");
      b.sub(at(u, height, 0.055), () => {
        b.box(0.023, 0.26, 0.028, steel, 0, 0.135, 0);
        b.box(width(0) / panels + 0.043, 0.024, 0.029, steel, 0, 0.264, 0);
      });
    }
    for (let row = 0; row < 17; row++) {
      const high = row >= 10,
        d = 0.65 + row * 0.76 + (high ? 0.54 : 0);
      const y = 1.18 + row * 0.387 + (high ? 1.06 + (row - 10) * 0.067 : 0);
      run(y - 0.32, d, 0.64, 0.777, 0x2b3a34, "concrete");
      run(y - 0.035, d, 0.069, 0.782, 0x59665c, "concrete");
      if (!curve && !back) {
        const end = Math.sign(basis.elements[12]) * length * 0.5;
        b.sub(at(end, y / 2, d), () => {
          b.box(0.16, y, row === 10 ? 1.85 : 0.78, pine, 0, 0, 0);
          b.box(0.18, 0.1, 0.78, 0x588574, 0, y / 2, 0);
        });
      }
      if (row === 10) {
        run(y - 0.67, d - 0.55, 1.35, 0.3, deep);
        run(y - 0.32, d - 0.71, 0.26, 0.036, 0x433453);
        run(y - 0.08, d - 0.53, 0.079, 0.45, 0x627567);
        run(y + 0.18, d - 0.55, 0.029, 0.033, steel, "steel");
      }
      const n = Math.floor(width(d) / 0.522);
      const aisles = curve ? [0] : back ? [-4.21, 4.21] : [-11, -4, 4, 11];
      for (let j = 0; j < n; j++) {
        const u = length * ((j + 0.5) / n - 0.5);
        if (aisles.some((x) => Math.abs(x - u) < (curve ? 0.54 / (5 + d) : 0.54))) continue;
        if (back && row < 4) continue;
        if (back && row < 8 && Math.abs(u) < 1.63) continue;
        if (rnd() < 0.019) continue;
        people.seat(at(u, y, d));
      }
      for (const u of aisles) {
        b.finish("concrete");
        b.sub(at(u, y, d), () => {
          b.box(0.87, 0.18, 0.401, 0x70776a, 0, 0.083, -0.19);
          b.box(0.87, 0.037, 0.39, 0x737d71, 0, 0.015, 0.189);
          b.finish("steel");
          for (const s of [-1, 1]) {
            b.box(0.026, 0.78, 0.026, steel, s * 0.432, 0.399, 0);
            b.box(0.032, 0.031, 0.932, steel, s * 0.432, 0.79, 0, [high ? 0.54 : 0.476, 0, 0]);
          }
        });
      }
    }
    run(6.15, 14.1, 12.3, 0.28, recess);
    run(12.18, 10, 0.17, 8.7, 0xa4b4ab);
    run(12.18, 5.72, 0.48, 0.24, deep);
    run(12.42, 5.68, 0.076, 0.32, steel, "steel");
    run(11.55, 5.88, 0.073, 0.077, 0x7c8c84, "steel");
    run(12.27, 14.28, 0.17, 0.19, steel, "steel");
    run(11.82, 14.26, 0.34, 0.24, pine);
    run(8.79, 14.24, 0.18, 0.31, 0x8e9f8d);
    run(5.85, 14.24, 0.31, 0.29, pine);
    run(1.12, 14.24, 2.24, 0.17, deep);
    b.finish("paint");
    const bays = Math.round(width(6) / 2.31);
    for (let j = 0; j < bays; j++) {
      const u = length * ((j + 0.5) / bays - 0.5);
      b.sub(at(u, 0, 14.28), () => {
        const w = width(14.28) / bays;
        b.box(0.094, 0.081, 8.33, 0xd5dcd3, 0, 12.3, 4.21);
        b.box(0.21, 11.72, 0.27, 0x255949, 0, 5.86, 0);
        for (const y of [4.08, 7.34, 10.33]) {
          b.finish("window");
          b.box(w * 0.7, 1.95, 0.12, 0x264a4d, 0, y, -0.033);
          b.finish("paint");
          b.box(w * 0.76, 0.12, 0.21, 0x779788, 0, y - 1, -0.082);
          b.box(w * 0.7, 0.069, 0.16, pine, 0, y + 0.43, -0.089);
        }
      });
      b.sub(at(u, 12, 5.88), () => {
        b.box(0.11, 0.108, 8.34, steel, 0, 0, -4.17);
        b.box(0.066, 0.08, 8.52, 0x526c60, 0, -0.82, -4.16, [-0.1, 0, 0]);
        b.box(0.12, 3.16, 0.16, pine, 0, -1.45, -7.89);
        for (let k = 0; k < 6; k++) {
          b.box(0.038, 0.7, 0.035, 0x6d8478, (k - 2.5) * 0.39, -0.21, 0, [0, 0, k % 2 ? 0.746 : -0.746]);
        }
      });
    }
  }
  group.add(floodlights(b));
  b.finish("paint");
  b.box(11.62, 1.09, 1.86, deep, 0, 3.14, -20.52);
  b.box(11.69, 0.076, 1.92, 0x214737, 0, 3.72, -20.4);
  b.box(3.4, 2, 2.48, recess, 0, 4.33, -22.17);
  for (let j = -4; j <= 4; j++) {
    b.box(1.05, 0.541, 0.16, recess, j * 1.25, 3.29, -19.627);
    b.box(1.07, 0.045, 0.22, 0x35514a, j * 1.25, 3.59, -19.59);
    if (j % 3 === 0) {
      b.finish("plastic");
      b.box(0.45, 0.25, 0.51, 0x202522, j * 1.25, 3.23, -19.47);
      b.cyl(0.109, 0.122, 0.28, 0x080f12, j * 1.25, 3.23, -19.14, [half, 0, 0]);
      b.finish("glass");
      b.cyl(0.074, 0.073, 0.012, 0x273a46, j * 1.25, 3.23, -18.99, [half, 0, 0]);
      b.finish("paint");
    }
  }
  const score = canvasTexture(1536, 480, () => {});
  b.box(6.26, 2.15, 0.56, deep, 0, 4.76, -20.15);
  b.box(6.12, 2.02, 0.14, 0x54634f, 0, 4.76, -19.84);
  panel(6, 1.875, frame(0, 4.76, -19.757), score, true);
  function setScore(s: GameSnapshot) {
    const c = score.image.getContext("2d")!;
    c.fillStyle = "#061813";
    c.fillRect(0, 0, 1536, 480);
    c.fillStyle = "#f0eacf";
    c.font = canvasFont(50);
    c.textAlign = "center";
    c.fillText("C E N T R E    C O U R T", 768, 77);
    c.fillStyle = "#406355";
    c.fillRect(48, 111, 1440, 6);
    for (const [i, name] of (["rival", "player"] as const).entries()) {
      const y = 257 + i * 164;
      c.textAlign = "left";
      c.fillStyle = "#eceee9";
      c.font = canvasFont(85);
      c.fillText(s.mode === "match" ? (i ? "YOU" : "CPU") : (i ? "HOME" : "AWAY"), 67, y);
      c.textAlign = "center";
      c.font = canvasFont(104);
      [i ? 6 : 4, i ? 6 : 4, i ? 6 : 7, i ? 6 : 7, s.games[name], s.labels[name]].forEach((value, k) => {
        c.fillStyle = k === 5 ? "#d2f787" : "#f2cf77";
        c.fillText(String(value), 579 + k * 163, y);
      });
    }
    score.needsUpdate = true;
  }
  const speed = canvasTexture(640, 256, () => {});
  function serve(mps: number) {
    const c = speed.image.getContext("2d")!;
    c.fillStyle = "#081b15";
    c.fillRect(0, 0, 640, 256);
    c.textAlign = "center";
    c.font = canvasFont(46);
    c.fillStyle = "#eeeeeb";
    c.fillText("SPEED OF SERVE", 320, 66);
    c.font = canvasFont(125);
    c.fillStyle = "#f5db85";
    c.fillText(mps ? String(Math.round(mps * 2.237)) : "–", 256, 202);
    c.font = canvasFont(51);
    c.fillText("MPH", 472, 202);
    speed.needsUpdate = true;
  }
  serve(0);
  const display = frame(8.82, 0.64, -17.35, -pi / 4);
  b.sub(display, () => b.box(2.78, 1.21, 0.39, deep, 0, 0, -0.21));
  panel(2.61, 1.044, display, speed, true);
  const clock = canvasTexture(512, 512, (c) => {
    c.fillStyle = "#0d3227";
    c.fillRect(0, 0, 512, 512);
    c.translate(256, 256);
    c.beginPath();
    c.arc(0, 0, 224, 0, 2 * pi);
    c.fillStyle = "#eed68d";
    c.fill();
    c.beginPath();
    c.arc(0, 0, 212, 0, 2 * pi);
    c.fillStyle = "#edeadb";
    c.fill();
    c.fillStyle = "#122d24";
    for (let j = 0; j < 60; j++) {
      c.fillRect(j % 5 ? -3 : -6, -198, j % 5 ? 6 : 12, j % 5 ? 14 : 32);
      c.rotate(pi / 30);
    }
    // Ten past nine: the final ended a few minutes later.
    for (const [angle, l] of [
      [-1.483, 106],
      [1.047, 166],
    ]) {
      c.save();
      c.rotate(angle);
      c.fillRect(-8, -l, 16, l + 18);
      c.restore();
    }
  });
  panel(1.49, 1.49, frame(-4.92, 4.54, -19.68), clock);
  b.box(1.61, 1.62, 0.55, pine, -4.92, 4.53, -20);
  for (const sign of [-1, 1]) {
    b.box(0.032, 2.64, 0.036, 0x0c211c, sign * 1.86, 1.32, -19.495);
    b.box(0.18, 0.028, 0.054, 0x385047, sign * 1.72, 1.31, -19.49);
    b.box(0.11, 0.034, 0.082, 0x685e45, sign * 1.75, 0.23, -19.485);
  }
  for (const s of [-1, 1]) {
    people.seat(frame(s * 4.115, 0, -18.84, -s * 0.12), s < 0 ? 20 : 21);
    people.seat(frame(s * 6.83, 0, -18.33, -s * 0.31), 22);
    people.seat(frame(-10.19, 0, s * 6.4, half), 21);
    people.seat(frame(10.19, 0, s * 11.88, -half), 20);
    people.seat(frame(-9.93, 0, s * 0.51, half), 22);
    for (const side of [-1, 1]) {
      b.box(0.077, 2.35, 0.077, pine, 6.46 + side * 0.381, 1.16, s * 0.58, [-s * 0.177, 0, 0]);
      b.box(0.081, 0.51, 0.073, pine, 6.46 + side * 0.381, 2.48, s * 0.38);
    }
    for (let j = 0; j < 7; j++) {
      b.box(0.79, 0.06, 0.135, 0x356352, 6.46, 0.25 + j * 0.29, s * (0.751 - 0.052 * j));
    }
    b.box(0.94, 0.06, 0.079, pine, 6.46, 2.717, s * 0.38);
    const z = s * 3.4;
    b.finish("cloth");
    b.add(new RoundedBoxGeometry(0.57, 0.39, 1.45, 3, 0.17), s === 1 ? 0x242c33 : 0xa33832, [7.13, 0.218, z]);
    b.finish("timber");
    b.box(1.01, 0.071, 3.22, pine, 9.24, 0.44, z);
    b.box(0.067, 0.28, 3.22, 0x275343, 9.65, 0.78, z);
    for (let j = 0; j < 5; j++) b.box(0.14, 0.031, 3.24, 0x235445, 8.91 + 0.162 * j, 0.488, z);
    for (const k of [-1, 1]) {
      b.finish("cloth");
      b.add(new RoundedBoxGeometry(0.575, 0.403, 0.046, 2, 0.021), ivory, [7.13, 0.217, z + k * 0.316]);
      b.add(
        new THREE.TorusGeometry(0.229, 0.016, 7, 22, pi),
        0x161b1d,
        [7.13 + k * 0.065, 0.413, z],
        [0, half, 0],
        [1, 0.6, 1],
      );
      b.finish("timber");
      b.box(0.057, 0.96, 0.059, pine, 9.65, 0.48, z + k * 1.4);
      b.box(0.057, 0.44, 0.059, pine, 8.89, 0.22, z + k * 1.4);
      b.finish("glass");
      b.cyl(0.046, 0.045, 0.23, 0x86adac, 8.72, 0.115, z + k * 0.116);
      b.cyl(0.027, 0.044, 0.046, 0xc2d4ca, 8.72, 0.25, z + k * 0.116);
      b.cyl(0.024, 0.024, 0.021, 0x3970ac, 8.72, 0.281, z + k * 0.116);
    }
    b.finish("cloth");
    for (let j = 0; j < 3; j++)
      b.add(new RoundedBoxGeometry(0.54, 0.062, 0.74, 2, 0.03), j === 1 ? 0x514567 : ivory, [
        9.12,
        0.519 + j * 0.063,
        z + 0.33,
      ]);
  }
  b.finish("timber");
  b.box(0.49, 0.071, 0.8, deep, 6.26, 1.93, 0);
  b.box(0.96, 0.113, 0.93, pine, 6.49, 2.29, 0);
  b.box(0.095, 0.72, 0.92, deep, 6.89, 2.63, 0);
  b.box(0.35, 0.065, 0.84, ivory, 6.018, 2.676, 0);
  b.box(0.24, 0.042, 0.312, 0x15252c, 6.08, 2.78, 0, [0, 0, 0.43]);
  people.seat(frame(6.47, 1.96, 0, -half), 23);
  const ao = canvasTexture(128, 128, (c) => {
    const gradient = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    gradient.addColorStop(0, "#03160bc1");
    gradient.addColorStop(0.42, "#05100788");
    gradient.addColorStop(1, "#05100700");
    c.fillStyle = gradient;
    c.fillRect(0, 0, 128, 128);
  });
  const shadeMaterial = glow(
    new THREE.MeshBasicMaterial({ map: ao, transparent: true, depthWrite: false, opacity: fine ? 0.4 : 0.8 }),
  );
  function shade(x: number, z: number, w: number, d: number) {
    const patch = new THREE.Mesh(new THREE.PlaneGeometry(w, d), shadeMaterial);
    patch.position.set(x, 0.009, z);
    patch.rotation.x = -half;
    group.add(patch);
  }
  shade(6.46, 0, 2.4, 2.92);
  for (const s of [-1, 1]) {
    shade(9.24, s * 3.4, 2.42, 5.31);
    shade(7.13, s * 3.4, 0.99, 2.32);
    shade(-10.19, s * 6.4, 0.98, 1.08);
    shade(10.19, s * 11.88, 0.98, 1.08);
    shade(s * 4.115, -18.84, 1.19, 0.94);
    shade(s * 6.83, -18.33, 1.06, 0.83);
    shade(-9.93, s * 0.51, 1.01, 0.96);
    shade(s * NET_POST_X, 0, 0.45, 0.46);
  }
  group.add(b.build());
  const crowd = people.fill().catch(() => {});
  return {
    group,
    moving,
    crowd,
    setScore,
    serve,
    cheer: people.cheer,
    follow: lawn.follow,
    update(time: number, ball: THREE.Vector3, dt: number) {
      club.update(time);
      people.update(time, ball, dt);
    },
    dispose() {
      people.dispose();
      lawn.dispose();
      group.add(moving);
      group.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.geometry.dispose();
          o.material.map?.dispose();
          o.material.dispose();
          if (o instanceof THREE.InstancedMesh) o.dispose();
        }
      });
    },
  };
}
