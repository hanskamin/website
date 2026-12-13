import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import * as K from "./constants";
import { Builder, canvasTexture } from "./builder";
import { buildClub } from "./club";

const pine = 0x115344,
  trim = 0x337458,
  ivory = 0xfff8da,
  brass = 0xe7bd69;
const halfPi = Math.PI / 2;

function lawn() {
  const tex = canvasTexture(1024, 2048, (c, w, h) => {
    for (let i = 0; i < 16; i++) {
      c.fillStyle = i % 2 ? "#70ad4b" : "#86bd54";
      c.fillRect(0, (i * h) / 16, w, h / 16);
    }
    c.fillStyle = "#174a2d2b";
    c.fillRect(0, 0, w, h);
    c.fillStyle = "#94d45642";
    c.fillRect(w / 2 - (5.5 * w) / 19, h / 2 - (11.885 * h) / 34, (11 * w) / 19, (23.77 * h) / 34);
    const img = c.getImageData(0, 0, w, h);
    for (let i = 0; i < img.data.length; i += 4) {
      const n = (Math.random() - 0.5) * 26;
      for (let j = 0; j < 3; j++) img.data[i + j] += n;
    }
    c.putImageData(img, 0, 0);
    // Contact shadows in the turf along the retaining walls and benches.
    c.scale(w / 19, h / 34);
    c.translate(9.5, 17);
    c.strokeStyle = "#071e15";
    c.lineWidth = 0.4;
    c.shadowColor = "#072416";
    c.shadowBlur = 66;
    c.strokeRect(-9.5, -17, 19, 34);
    for (const s of [-1, 1]) {
      c.fillStyle = "#102611ad";
      c.fillRect(-8.9, s * 4 - 1.55, 0.65, 3.1);
    }
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(19, 34), new THREE.MeshLambertMaterial({ map: tex }));
  mesh.rotation.x = -halfPi;
  mesh.receiveShadow = true;
  return mesh;
}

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
    new THREE.PlaneGeometry(37, 50),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  m.position.set(-1.95, -1.65, 0.2);
  m.rotation.x = -halfPi;
  return m;
}
function courtLines() {
  const pos: number[] = [];
  const y = 0.012;
  const quad = (x0: number, z0: number, x1: number, z1: number) => {
    pos.push(x0, y, z0, x0, y, z1, x1, y, z1, x0, y, z0, x1, y, z1, x1, y, z0);
  };
  const t = 0.108;
  const bt = 0.14;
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
  const mat = new THREE.MeshBasicMaterial({
    color: K.COLORS.line,
    polygonOffset: true,
    polygonOffsetFactor: -4,
    polygonOffsetUnits: -4,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;
  return mesh;
}

function net() {
  const group = new THREE.Group();
  const cell = canvasTexture(32, 32, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(18,22,18,0.9)";
    ctx.lineWidth = 5;
    ctx.strokeRect(0, 0, w, h);
  });
  cell.wrapS = cell.wrapT = THREE.RepeatWrapping;
  cell.repeat.set(2 * K.NET_POST_X * 14, 12);
  const segs = 24;
  const geo = new THREE.PlaneGeometry(2 * K.NET_POST_X, 1, segs, 1);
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
    const x0 = -K.NET_POST_X + (i / segs) * 2 * K.NET_POST_X;
    const x1 = -K.NET_POST_X + ((i + 1) / segs) * 2 * K.NET_POST_X;
    const y0 = netHeightAt(x0);
    const y1 = netHeightAt(x1);
    tapePos.push(x0, y0 - 0.1, 0, x1, y1 - 0.1, 0, x1, y1, 0, x0, y0 - 0.1, 0, x1, y1, 0, x0, y0, 0);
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
    b.cyl(0.085, 0.085, K.NET_POST_H + 0.02, 0x2a2a26, s * K.NET_POST_X, K.NET_POST_H / 2, 0);
  }
  group.add(b.build());
  return group;
}

export function netHeightAt(x: number) {
  const t = Math.min(1, Math.abs(x) / K.NET_POST_X);
  return K.NET_H + (K.NET_POST_H - K.NET_H) * t * t;
}

// The board doubles as a live score display during a match.
function scoreboard(b: Builder) {
  const map = canvasTexture(1024, 448, () => {});
  const c = map.image.getContext("2d")!;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(6.6, 2.89), new THREE.MeshBasicMaterial({ map }));
  mesh.position.set(0, 3.45, -16.83);
  b.box(7.1, 3.4, 0.45, pine, 0, 3.45, -17.1);
  b.box(6.85, 3.1, 0.46, brass, 0, 3.45, -17.1);
  b.box(7.35, 0.13, 0.64, trim, 0, 5.16, -17.1);
  for (const x of [-2.8, 2.8]) b.box(0.22, 2, 0.18, pine, x, 1, -17.15);
  function draw(player: string, rival: string, match: boolean) {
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
      [i ? 6 : 4, i ? 6 : 4, i ? 6 : 7, i ? 6 : 7, i ? 8 : 7, i ? player : rival].forEach((n, j) => {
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
    b.add(new RoundedBoxGeometry(0.52, 0.48, 1.15, 2, 0.19), s > 0 ? 0xe58143 : 0x504383, [-7.8, 0.24, z]);
    for (const l of [-1, 1]) b.box(0.53, 0.485, 0.045, ivory, -7.8, 0.245, z + 0.25 * l);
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
  b.box(0.16, 0.86, 1, pine, -8.15, 2.68, 0);
  b.cyl(0.045, 0.045, 2.1, ivory, -8.23, 3, 0);
  b.cyl(0.23, 1.17, 0.45, trim, -8.02, 3.97, 0);
  b.cyl(1.17, 1.17, 0.13, ivory, -8.02, 3.685, 0);
  for (const s of [-1, 1]) {
    b.cyl(0.096, 0.096, 0.085, brass, s * K.NET_POST_X, 1.1, 0);
    b.cyl(0.16, 0.16, 0.09, pine, s * K.NET_POST_X, 0.045, 0);
  }
}

export function buildStadium({ lowPower }: { lowPower: boolean }) {
  const group = new THREE.Group();
  const b = new Builder();
  const base = (w: number, h: number, d: number, y: number, color: number, r: number) => {
    b.add(new RoundedBoxGeometry(w, h, d, 3, r), color, [-2, y, 0]);
  };
  base(24.2, 1.55, 36.8, -0.84, 0x104538, 0.38);
  base(24.23, 0.09, 36.83, -1.15, brass, 0.043);
  base(24.32, 0.28, 36.92, -0.2, trim, 0.12);
  base(24.18, 0.12, 36.78, -0.065, 0x638843, 0.05);
  for (const s of [-1, 1]) {
    const h = s < 0 ? 1.96 : 0.62;
    b.box(23.55, h, 0.35, pine, -2, h / 2, s * 17.17);
    b.box(23.6, 0.1, 0.45, trim, -2, h, s * 17.17);
    b.box(0.33, 0.64, 34.2, pine, s * 9.63, 0.31, 0);
    b.box(0.43, 0.11, 34.35, trim, s * 9.63, 0.65, 0);
    for (let i = -8; i <= 8; i++) b.box(0.36, 0.65, 0.08, trim, s * 9.63, 0.31, i * 2);
  }
  const board = scoreboard(b);
  furnishings(b);
  const club = buildClub(lowPower);
  const moving = new THREE.Group();
  moving.add(net(), board.mesh, club.pennants);
  group.add(shadow(), lawn(), courtLines(), b.build(), club.group);
  return {
    group,
    moving,
    setScore: board.draw,
    update: club.update,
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
