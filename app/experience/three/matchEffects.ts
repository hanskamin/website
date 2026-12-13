import * as THREE from "three";
import { canvasTexture, Builder } from "./builder";
import type { Game } from "./game";

// Soft layers of parkland extend beyond the edges of the tabletop in play.
export function park() {
  const map = canvasTexture(2048, 1024, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h * 0.52);
    sky.addColorStop(0, "#77bbdc");
    sky.addColorStop(1, "#ffefd2");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
    for (let layer = 0; layer < 5; layer++) {
      const y = 458 + layer * 67;
      ctx.fillStyle = ["#aec59e", "#92ad86", "#688f6b", "#457766", "#346659"][layer];
      for (let x = 0; x < w + 30; x += 6) {
        const top =
          y +
          28 * Math.sin(x * 0.012 + layer * 3) +
          14 * Math.sin(x * 0.03 + layer * 5) +
          9 * Math.sin(x * 0.21);
        ctx.beginPath();
        ctx.arc(x, top, 12 + layer * 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(x - 9, top, 18, h);
      }
    }
  });
  const m = new THREE.Mesh(new THREE.PlaneGeometry(166, 83), new THREE.MeshBasicMaterial({ map }));
  m.position.set(0, -13, -50);
  return m;
}

// A tapered ribbon follows the last few centimetres of fast shots.
// The history follows the actual path, so the streak bends at a bounce.
export function matchEffects() {
  const group = new THREE.Group();
  const points = Array.from({ length: 12 }, () => new THREE.Vector3());
  const trail = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.29, depthWrite: false, color: 0xfaff83 }),
    points.length,
  );
  trail.frustumCulled = false;
  const impact = new THREE.Mesh(
    new THREE.RingGeometry(0.8, 1, 48),
    new THREE.MeshBasicMaterial({ transparent: true, color: 0xeaff88, depthWrite: false }),
  );
  impact.rotation.x = -Math.PI / 2;
  let age = 1;
  const transform = new THREE.Matrix4();
  group.add(trail, impact);
  return {
    group,
    bounce(p: THREE.Vector3) {
      impact.position.set(p.x, 0.035, p.z);
      age = 0;
    },
    update(dt: number, ball: Game["ball"]) {
      age += dt;
      impact.visible = age < 0.32;
      impact.material.opacity = Math.max(0, 1 - age / 0.32);
      impact.scale.setScalar(0.15 + age * 1.6);
      trail.visible = ball.state === "live";
      for (let i = points.length - 1; i >= 0; i--) {
        const p = points[i];
        if (!trail.visible || p.distanceToSquared(ball.p) > 20) p.copy(ball.p);
        else p.lerp(points[i - 1] ?? ball.p, Math.min(1, dt * 90));
        const r = 0.083 * (1 - i / points.length);
        trail.setMatrixAt(i, transform.makeScale(r, r, r).setPosition(p));
      }
      trail.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      impact.geometry.dispose();
      impact.material.dispose();
      trail.geometry.dispose();
      trail.material.dispose();
      trail.dispose();
    },
  };
}

// Seating outside the miniature's footprint, seen from the baseline.
export function grandstand() {
  const b = new Builder();
  const white = 0xfff6d9;
  const shirts = [0xf8edd8, 0x547b89, 0xed996c, 0x284a3a, 0xfbda87, 0x9386bf, 0xffffff];
  const skin = [0x8d5236, 0xe8a26e, 0xffcb90, 0x713c29];
  let seed = 164;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pick = (colors: number[]) => colors[Math.floor(random() * colors.length)];
  for (let i = 0; i < 5; i++) {
    const x = 10.62 + i * 1.04,
      y = 0.56 + i * 0.54;
    b.box(1.06, y, 32, 0x15543d, x, y / 2, -1);
    b.box(1.1, 0.11, 32, 0x42745b, x, y, -1);
    for (let j = -16; j <= 9; j++) {
      if (j % 8 === 0) continue;
      const z = j * 1.02;
      b.box(0.59, 0.39, 0.81, 0x103d31, x, y + 0.23, z);
      b.box(0.08, 0.73, 0.76, 0x236049, x + 0.27, y + 0.61, z);
      if (random() < 0.18) continue;
      const shirt = pick(shirts),
        face = pick(skin);
      b.cyl(0.19, 0.235, 0.53, shirt, x - 0.06, y + 0.72, z, undefined, 9);
      b.sphere(0.159, face, x - 0.1, y + 1.126, z, [1, 1.12, 0.99]);
      const hat = random() < 0.54;
      const color = hat ? pick([white, 0xdbc68a, 0xefebe1]) : pick([0x4d3020, 0x1b150d, 0xb46531]);
      b.sphere(0.17, color, x - 0.075, y + 1.217, z, [1, 0.71, 1]);
      if (hat) b.cyl(0.254, 0.25, 0.031, color, x - 0.12, y + 1.2, z);
      for (const s of [-1, 1]) {
        b.cyl(0.061, 0.053, 0.41, face, x - 0.195, y + 0.63, z + s * 0.207, [0, 0, -0.56], 6);
        b.cyl(0.095, 0.084, 0.204, shirt, x - 0.124, y + 0.826, z + s * 0.194, [0, 0, -0.35], 6);
        b.box(0.42, 0.16, 0.165, 0x293b48, x - 0.33, y + 0.49, z + s * 0.114);
        b.box(0.15, 0.4, 0.164, 0x293b48, x - 0.5, y + 0.28, z + s * 0.114);
      }
    }
  }
  for (const z of [-14, -8, -2, 4]) {
    b.cyl(0.048, 0.048, 3.5, white, 14.61, 4.27, z);
    for (let i = 0; i < 12; i++) {
      const color = i % 2 ? 0x196848 : white;
      b.add(new THREE.CylinderGeometry(0.06, 2.32, 0.76, 2, 1, true, (i * Math.PI) / 6, Math.PI / 6), color, [
        14.61,
        5.9,
        z,
      ]);
      b.add(new THREE.CylinderGeometry(2.32, 2.32, 0.2, 2, 1, true, (i * Math.PI) / 6, Math.PI / 6), color, [
        14.61,
        5.42,
        z,
      ]);
    }
  }
  const mesh = b.build(new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.castShadow = false;
  return mesh;
}
