import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import * as K from "./constants";
import { Builder, canvasTexture } from "./builder";
import { lawn } from "./turf";
import { officials } from "./officials";
import type { GameSnapshot } from "./game";
import { buildClub } from "./club";

const pine = 0x115344,
  trim = 0x337458,
  ivory = 0xfff8da,
  brass = 0xe7bd69;
const halfPi = Math.PI / 2;

function shadow() {
  const map = canvasTexture(768, 1024, (c) => {
    for (const [blur, alpha] of [
      [60, 0.31],
      [18, 0.25],
      [5, 0.19],
    ]) {
      c.shadowColor = "rgba(34,49,22," + alpha + ")";
      c.shadowBlur = blur;
      c.shadowOffsetX = 1000;
      c.fillRect(-864, 142, 496, 750);
    }
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(42, 59),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  m.position.set(-3.5, -1.65, -3.6);
  m.rotation.x = -halfPi;
  return m;
}
function courtLines() {
  const pos: number[] = [];
  const y = 0.012;
  const quad = (x0: number, z0: number, x1: number, z1: number) => {
    pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
  };
  const t = 0.069;
  const bt = 0.103;
  for (const s of [-1, 1]) {
    // Baselines.
    quad(-K.HALF_W, s * K.HALF_LEN - bt / 2, K.HALF_W, s * K.HALF_LEN + bt / 2);
    // Service lines.
    quad(-K.SINGLES_W, s * K.SERVICE_Z - t / 2, K.SINGLES_W, s * K.SERVICE_Z + t / 2);
    // Centre marks.
    quad(-t / 2, s * K.HALF_LEN - (s > 0 ? 0.2 : 0), t / 2, s * K.HALF_LEN + (s > 0 ? 0 : 0.2));
    // Sidelines (doubles and singles).
    quad(s * K.HALF_W - t / 2, -K.HALF_LEN, s * K.HALF_W + t / 2, K.HALF_LEN);
    quad(s * K.SINGLES_W - t / 2, -K.HALF_LEN, s * K.SINGLES_W + t / 2, K.HALF_LEN);
  }
  // Centre service line.
  quad(-t / 2, -K.SERVICE_Z, t / 2, K.SERVICE_Z);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshLambertMaterial({
    color: K.COLORS.line,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.renderOrder = 1;
  return mesh;
}

export function net(singles = false) {
  const post = singles ? K.SINGLES_W + 0.914 : K.NET_POST_X;
  const group = new THREE.Group();
  const cell = canvasTexture(32, 32, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(18,22,18,0.9)";
    ctx.lineWidth = singles ? 2.5 : 3.3;
    ctx.strokeRect(0, 0, w, h);
  });
  cell.wrapS = cell.wrapT = THREE.RepeatWrapping;
  cell.repeat.set(2 * post * (singles ? 25 : 19), singles ? 23 : 18);
  const segs = 24;
  const geo = new THREE.PlaneGeometry(2 * post, 1, segs, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const top = netHeightAt(x);
    p.setY(i, p.getY(i) > 0 ? top : 0.02);
  }
  const mesh = new THREE.Mesh(
    geo,
    new THREE.MeshBasicMaterial({
      map: cell,
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  );
  mesh.renderOrder = 2;
  group.add(mesh);

  // White tape along the top.
  const tapePos: number[] = [];
  for (let i = 0; i < segs; i++) {
    const x0 = -post + (i / segs) * 2 * post;
    const x1 = -post + ((i + 1) / segs) * 2 * post;
    const y0 = netHeightAt(x0);
    const y1 = netHeightAt(x1);
    tapePos.push(x0, y0 - 0.068, 0, x1, y1 - 0.068, 0, x1, y1, 0, x0, y0 - 0.068, 0, x1, y1, 0, x0, y0, 0);
  }
  const tapeGeo = new THREE.BufferGeometry();
  tapeGeo.setAttribute("position", new THREE.Float32BufferAttribute(tapePos, 3));
  const white = new THREE.MeshBasicMaterial({ color: 0xf4f2e8, side: THREE.DoubleSide });
  group.add(new THREE.Mesh(tapeGeo, white));
  const strap = new THREE.Mesh(new THREE.PlaneGeometry(0.06, K.NET_H), white);
  strap.position.set(0, K.NET_H / 2, 0);
  group.add(strap);

  const b = new Builder();
  for (const s of [-1, 1]) {
    if (singles) {
      const x = s * post;
      b.cyl(0.048, 0.054, 1.095, 0xac7943, x, 0.556, 0, undefined, 20);
      b.cyl(0.088, 0.104, 0.085, 0x133629, x, 0.044, 0);
      b.cyl(0.053, 0.055, 0.023, 0xc99c56, x, 1.092, 0);
      b.sphere(0.046, 0xe0bc7d, x, 1.11, 0, [1, 0.52, 1]);
      b.box(0.042, 0.15, 0.068, 0x584738, x + s * 0.049, 0.81, 0);
      b.cyl(0.022, 0.022, 0.09, 0xbd9258, x + s * 0.061, 0.78, 0.061, [Math.PI / 2, 0, 0]);
      b.box(0.016, 0.019, 0.214, 0xe4dbc7, x, 0.991, 0);
    } else b.cyl(0.085, 0.085, K.NET_POST_H + 0.02, 0x2a2a26, s * post, K.NET_POST_H / 2, 0);
  }
  group.add(b.build());
  return group;
}

export function netHeightAt(x: number) {
  const t = Math.min(1, Math.abs(x) / (K.SINGLES_W + 0.914));
  return K.NET_H + (K.NET_POST_H - K.NET_H) * t * t;
}

// The board doubles as a live score display during a match.
function scoreboard(b: Builder) {
  const map = canvasTexture(1024, 448, () => {});
  const c = map.image.getContext("2d")!;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 2.89), new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(0, 3.89, -16.83);
  b.box(7.1, 3.4, 0.45, pine, 0, 3.89, -17.1);
  b.box(6.85, 3.1, 0.46, brass, 0, 3.89, -17.1);
  b.box(7.35, 0.13, 0.64, trim, 0, 5.6, -17.1);
  for (const x of [-2.8, 2.8]) b.box(0.22, 2, 0.18, pine, x, 1, -17.15);
  function draw({ mode, games, labels }: GameSnapshot) {
    const match = mode === "match";
    c.fillStyle = "#0d312b";
    c.fillRect(0, 0, 1024, 448);
    c.fillStyle = "#fff9df";
    c.textAlign = "center";
    c.font = "bold 60px Georgia, serif";
    c.fillText("C E N T R E   C O U R T", 512, 86);
    c.fillStyle = "#c7ac6b";
    c.fillRect(40, 125, 944, 4);
    for (let i = 0; i < 2; i++) {
      const y = 244 + i * 135;
      c.fillStyle = "#fffce4";
      c.textAlign = "left";
      c.font = "bold 70px sans-serif";
      c.fillText(i ? (match ? "YOU" : "HOME") : match ? "CPU" : "AWAY", 55, y);
      c.font = "bold 80px monospace";
      c.textAlign = "center";
      [
        i ? 6 : 4,
        i ? 6 : 4,
        i ? 6 : 7,
        i ? 6 : 7,
        i ? games.player : games.rival,
        i ? labels.player : labels.rival,
      ].forEach((n, j) => {
        c.fillStyle = j === 5 ? "#edff76" : "#f8db93";
        c.fillText(String(n), 448 + j * 95, y);
      });
    }
    map.needsUpdate = true;
  }
  return { mesh, draw };
}

function furnishings(b: Builder) {
  for (const s of [-1, 1]) {
    const z = s * 4;
    // Slatted park benches and leather kit bags.
    for (let j = 0; j < 5; j++) {
      b.box(0.12, 0.08, 3.2, ivory, -8.83 + j * 0.145, 0.51, z);
      if (j < 4) b.box(0.08, 0.11, 3.2, ivory, -8.94, 0.68 + j * 0.15, z);
    }
    for (const l of [-1, 1]) {
      b.box(0.12, 1.13, 0.12, pine, -8.99, 0.56, z + l * 1.24);
      b.box(0.12, 0.5, 0.12, pine, -8.26, 0.25, z + l * 1.24);
      b.box(0.81, 0.1, 0.12, pine, -8.61, 0.46, z + l * 1.24);
    }
    b.add(new RoundedBoxGeometry(0.52, 0.48, 1.15, 2, 0.19), s > 0 ? 0x292929 : 0xb33122, [-7.8, 0.24, z]);
    for (const l of [-1, 1]) b.box(0.53, 0.485, 0.024, ivory, -7.8, 0.245, z + 0.25 * l);
    for (const x of [-7.92, -7.68]) {
      b.add(
        new THREE.TorusGeometry(0.142, 0.017, 6, 20, Math.PI),
        0x232929,
        [x, 0.47, z],
        [0, Math.PI / 2, 0],
        [1, 0.63, 1],
      );
    }
    for (const i of [-1, 0, 1]) {
      b.cyl(0.049, 0.046, 0.212, 0x87afaf, -8.46, 0.651, z + i * 0.14);
      b.cyl(0.027, 0.041, 0.048, 0xb1cfd1, -8.46, 0.773, z + i * 0.14);
      b.cyl(0.024, 0.024, 0.024, 0x387495, -8.46, 0.809, z + i * 0.14);
    }
    b.cyl(0.22, 0.22, 0.64, ivory, -8.55, 0.32, z + 2 * s);
    b.cyl(0.21, 0.21, 0.12, trim, -8.55, 0.67, z + 2 * s);
  }
  // Umpire's ladder and sunshade.
  for (const s of [-1, 1]) {
    for (const l of [-1, 1])
      b.box(0.09, 2.35, 0.09, ivory, -7.72 + s * 0.4, 1.13, l * 0.59, [-l * 0.21, 0, 0]);
    for (let j = 0; j < 6; j++)
      b.box(0.86, 0.075, 0.13, ivory, -7.72, 0.25 + j * 0.33, s * (0.79 - 0.069 * j));
  }
  b.box(1, 0.16, 1, pine, -7.72, 2.25, 0);
  b.box(0.16, 0.72, 1, pine, -8.15, 2.68, 0);
  b.cyl(0.045, 0.045, 2.1, ivory, -8.23, 3, 0);
  b.cyl(0.23, 1.17, 0.45, trim, -8.02, 3.97, 0);
  b.cyl(1.17, 1.17, 0.13, ivory, -8.02, 3.685, 0);
  for (const s of [-1, 1]) {
    b.cyl(0.096, 0.096, 0.085, brass, s * K.NET_POST_X, 1.1, 0);
    b.cyl(0.16, 0.16, 0.09, pine, s * K.NET_POST_X, 0.045, 0);
  }
}

export function buildStadium() {
  const group = new THREE.Group();
  const b = new Builder();
  const base = (w: number, h: number, d: number, y: number, color: number, r: number) => {
    b.add(new RoundedBoxGeometry(w, h, d, 3, r), color, [-3.65, y, -3.8]);
  };
  base(27.9, 1.55, 43.5, -0.84, 0x104538, 0.38);
  base(27.98, 0.082, 43.58, -1.315, brass, 0.038);
  base(28, 0.218, 43.6, -0.164, trim, 0.1);
  base(27.93, 0.12, 43.53, -0.065, 0x3c673a, 0.05);
  for (const sign of [-1, 1]) {
    b.cyl(0.021, 0.021, 1.069, ivory, sign * 5.029, 0.534, 0);
  }
  const board = scoreboard(b);
  furnishings(b);
  officials(b);
  const club = buildClub();
  const moving = new THREE.Group();
  moving.add(net(), board.mesh, club.pennants);
  group.add(shadow(), lawn(), courtLines(), b.build(), club.group);
  return {
    group,
    moving,
    border: club.border,
    setScore: board.draw,
    update: club.update,
    eastStand: club.eastStand,
    dispose() {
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
