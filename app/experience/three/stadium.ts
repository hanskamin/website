import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import * as K from "./constants";
import { Builder, canvasTexture } from "./builder";

export function plinth() {
  const b = new Builder();
  const base = (w: number, h: number, d: number, y: number, color: number, r: number) => {
    b.add(new RoundedBoxGeometry(w, h, d, 3, r), color, [0, y, -6.75]);
  };
  base(51.3, 1.8, 54.5, -0.96, 0x104538, 0.38);
  base(51.38, 0.1, 54.58, -1.56, 0xe7bd69, 0.045);
  base(51.4, 0.218, 54.6, -0.201, 0x337458, 0.1);
  base(51.33, 0.12, 54.53, -0.108, 0x193b31, 0.05);
  return b.build();
}

export function shadow() {
  const map = canvasTexture(1024, 1024, (c) => {
    for (const [blur, alpha] of [
      [60, 0.31],
      [18, 0.25],
      [5, 0.19],
    ]) {
      c.shadowColor = "rgba(34,49,22," + alpha + ")";
      c.shadowBlur = blur;
      c.shadowOffsetX = 1024;
      c.fillRect(-880, 144, 736, 736);
    }
  });
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(71.5, 75.9),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  m.position.set(0, -1.88, -6.75);
  m.rotation.x = -Math.PI / 2;
  return m;
}

export function net() {
  const post = K.NET_POST_X;
  const group = new THREE.Group();
  const cell = canvasTexture(32, 32, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(18,22,18,0.9)";
    ctx.lineWidth = 2.5;
    ctx.strokeRect(0, 0, w, h);
  });
  cell.wrapS = cell.wrapT = THREE.RepeatWrapping;
  cell.repeat.set(2 * post * 25, 23);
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
    const x = s * post;
    b.cyl(0.048, 0.054, 1.095, 0xac7943, x, 0.556, 0, undefined, 20);
    b.cyl(0.088, 0.104, 0.085, 0x133629, x, 0.044, 0);
    b.cyl(0.053, 0.055, 0.023, 0xc99c56, x, 1.092, 0);
    b.sphere(0.046, 0xe0bc7d, x, 1.11, 0, [1, 0.52, 1]);
    b.box(0.042, 0.15, 0.068, 0x584738, x + s * 0.049, 0.81, 0);
    b.cyl(0.022, 0.022, 0.09, 0xbd9258, x + s * 0.061, 0.78, 0.061, [Math.PI / 2, 0, 0]);
    b.box(0.016, 0.019, 0.214, 0xe4dbc7, x, 0.991, 0);
  }
  group.add(b.build());
  return group;
}

export function netHeightAt(x: number) {
  const t = Math.min(1, Math.abs(x) / K.NET_POST_X);
  return K.NET_H + (K.NET_POST_H - K.NET_H) * t * t;
}
