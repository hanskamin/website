import * as THREE from "three";
import { MATCH_X, MATCH_Z } from "./constants";
import { PROBES, light, probeTexture } from "./light";

// Development only. tools/light.mjs calls this and saves the result.

const FACE = 16;

/** Height of the terrace above a point, or 0 in front of the wall. */
function terrace(x: number, z: number) {
  const inner = 5.8,
    corner = -14.55;
  const ax = Math.abs(x);
  const out = z > corner ? ax - MATCH_X : ax < inner ? -z - MATCH_Z : Math.hypot(ax - inner, z - corner) - 5;
  if (out <= 0 || out > 14.4 || z > 17.1) return 0;
  const row = Math.min(16, Math.max(0, (out - 0.27 - (out > 8.5 ? 0.54 : 0)) / 0.76));
  return 1.18 + row * 0.387 + (out > 8.5 ? 1.06 + Math.max(0, row - 10) * 0.067 : 0);
}

/** Bounced light at each probe: `bounces` passes over the lit scene. */
export async function bake(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  movers: THREE.Object3D,
  dome: THREE.Object3D,
  opacity: { value: number },
  bounces = 3,
) {
  const [w, h, d] = PROBES.count;
  const total = w * h * d;
  const size = new THREE.Vector3().subVectors(PROBES.max, PROBES.min);
  const step = size.clone().divide(new THREE.Vector3(w - 1, h - 1, d - 1));
  const across = 4096 / FACE;
  const down = Math.ceil((total * 6) / across);
  const atlas = new THREE.WebGLRenderTarget(4096, down * FACE, { type: THREE.FloatType });
  const camera = new THREE.PerspectiveCamera(90, 1, 0.05, 400);
  const looks: [THREE.Vector3, THREE.Vector3][] = [
    [new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(-1, 0, 0), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1)],
    [new THREE.Vector3(0, -1, 0), new THREE.Vector3(0, 0, -1)],
    [new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, 1, 0)],
    [new THREE.Vector3(0, 0, -1), new THREE.Vector3(0, 1, 0)],
  ];
  // Where each texel of each face looks, and its share of the sphere.
  const rays: { dir: THREE.Vector3; weight: number }[][] = looks.map(([forward, up]) => {
    const right = new THREE.Vector3().crossVectors(forward, up);
    const real = new THREE.Vector3().crossVectors(right, forward);
    return Array.from({ length: FACE * FACE }, (_, i) => {
      const u = ((i % FACE) + 0.5) / (FACE / 2) - 1,
        v = (Math.floor(i / FACE) + 0.5) / (FACE / 2) - 1;
      return {
        dir: forward.clone().addScaledVector(right, u).addScaledVector(real, v).normalize(),
        weight: 4 / (FACE * FACE) / (1 + u * u + v * v) ** 1.5,
      };
    });
  });
  const crowd: [THREE.InstancedMesh, THREE.BufferGeometry][] = [];
  const sitter = new THREE.BoxGeometry(0.42, 0.85, 0.4).translate(0, 0.45, 0.05);
  const paint = sitter.attributes.position;
  sitter.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(paint.count * 3).fill(0.32), 3));
  sitter.setAttribute("joint", new THREE.Float32BufferAttribute(new Float32Array(paint.count).fill(4), 1));
  scene.traverse((o) => {
    if (!(o instanceof THREE.InstancedMesh) || !o.geometry.attributes.dye) return;
    crowd.push([o, o.geometry]);
    const box = sitter.clone();
    box.setAttribute("dye", o.geometry.attributes.dye);
    box.setAttribute("pose", o.geometry.attributes.pose);
    o.geometry = box;
  });
  // The banks light the scene already. Their bright faces must not count again.
  const lamps = scene.getObjectByName("lamps");
  if (lamps) lamps.visible = false;
  const shown = { dome: dome.visible, opacity: opacity.value };
  movers.visible = false;
  dome.visible = true;
  opacity.value = 1;
  light.probes.value = probeTexture(new Uint16Array(w * h * d * 6 * 4), w, h, d * 6);

  const at = (i: number) =>
    new THREE.Vector3(i % w, Math.floor(i / w) % h, Math.floor(i / (w * h))).multiply(step).add(PROBES.min);
  const buried = Array.from({ length: total }, (_, i) => {
    const p = at(i);
    const floor = terrace(p.x, p.z);
    return floor > 0 && p.y < floor + 0.18;
  });
  const result = new Float32Array(total * 6 * 3);
  const strip = new Float32Array(4096 * FACE * 4);
  const auto = renderer.autoClear;
  for (let pass = 0; pass < bounces; pass++) {
    renderer.setRenderTarget(atlas);
    renderer.clear();
    renderer.autoClear = false;
    atlas.scissorTest = true;
    for (let i = 0; i < total; i++) {
      if (buried[i]) continue;
      camera.position.copy(at(i));
      for (let f = 0; f < 6; f++) {
        const k = i * 6 + f;
        const x = (k % across) * FACE,
          y = Math.floor(k / across) * FACE;
        atlas.viewport.set(x, y, FACE, FACE);
        atlas.scissor.copy(atlas.viewport);
        camera.up.copy(looks[f][1]);
        camera.lookAt(looks[f][0].clone().add(camera.position));
        renderer.setRenderTarget(atlas);
        renderer.render(scene, camera);
      }
      if (i % 24 === 0) {
        // Wait for the GPU. A long queue makes the browser drop the context.
        renderer.readRenderTargetPixels(atlas, 0, 0, 1, 1, strip.subarray(0, 4));
        await new Promise((r) => setTimeout(r));
      }
    }
    result.fill(0);
    let broken = 0;
    for (let line = 0; line < down; line++) {
      renderer.readRenderTargetPixels(atlas, 0, line * FACE, 4096, FACE, strip);
      for (let c = 0; c < across; c++) {
        const k = line * across + c;
        if (k >= total * 6) break;
        const probe = Math.floor(k / 6);
        if (buried[probe]) continue;
        rays[k % 6].forEach(({ dir, weight }, t) => {
          const from = ((t >> 4) * 4096 + c * FACE + (t & 15)) * 4;
          const rgb = [strip[from], strip[from + 1], strip[from + 2]];
          if (!rgb.every(Number.isFinite)) {
            broken++;
            return;
          }
          // Undo `squash`.
          const back = 1 / Math.max(0.001, 1 - Math.max(...rgb));
          for (let axis = 0; axis < 3; axis++) {
            const cos = dir.getComponent(axis);
            const slot = (probe * 6 + axis * 2 + (cos < 0 ? 1 : 0)) * 3;
            for (let j = 0; j < 3; j++)
              result[slot + j] += Math.min(rgb[j] * back, 40) * weight * Math.abs(cos);
          }
        });
      }
    }
    const mean = result.reduce((a, b) => a + b, 0) / result.length;
    console.info(`bounce ${pass + 1}: mean ${mean.toFixed(3)}, ${broken} broken texels`);
    // Copy light into the buried probes from their neighbours, nearest ones first.
    const known = buried.map((b) => !b);
    for (let round = 0; round < 12 && known.includes(false); round++) {
      const found: number[] = [];
      for (let i = 0; i < total; i++) {
        if (known[i]) continue;
        const x = i % w,
          y = Math.floor(i / w) % h,
          z = Math.floor(i / (w * h));
        let count = 0;
        const sum = new Float32Array(18);
        for (const [ox, oy, oz, share] of [
          [0, 1, 0, 3],
          [1, 0, 0, 1],
          [-1, 0, 0, 1],
          [0, 0, 1, 1],
          [0, 0, -1, 1],
        ]) {
          const nx = x + ox,
            ny = y + oy,
            nz = z + oz;
          if (nx < 0 || ny < 0 || nz < 0 || nx >= w || ny >= h || nz >= d) continue;
          const n = nx + (ny + nz * h) * w;
          if (!known[n]) continue;
          count += share;
          for (let j = 0; j < 18; j++) sum[j] += result[n * 18 + j] * share;
        }
        if (!count) continue;
        found.push(i);
        for (let j = 0; j < 18; j++) result[i * 18 + j] = sum[j] / count;
      }
      found.forEach((i) => (known[i] = true));
    }
    const data = new Uint16Array(total * 6 * 4);
    const one = THREE.DataUtils.toHalfFloat(1);
    for (let i = 0; i < total; i++)
      for (let f = 0; f < 6; f++) {
        const x = i % w,
          y = Math.floor(i / w) % h,
          z = Math.floor(i / (w * h));
        const to = (x + (y + (z + f * d) * h) * w) * 4;
        for (let j = 0; j < 3; j++) data[to + j] = THREE.DataUtils.toHalfFloat(result[(i * 6 + f) * 3 + j]);
        data[to + 3] = one;
      }
    light.probes.value.dispose();
    light.probes.value = probeTexture(data, w, h, d * 6);
  }
  renderer.autoClear = auto;
  renderer.setRenderTarget(null);
  atlas.dispose();
  crowd.forEach(([mesh, geometry]) => (mesh.geometry = geometry));
  movers.visible = true;
  if (lamps) lamps.visible = true;
  dome.visible = shown.dome;
  opacity.value = shown.opacity;
  const four = light.probes.value.image.data as unknown as Uint16Array;
  return Uint16Array.from({ length: total * 6 * 3 }, (_, i) => four[Math.floor(i / 3) * 4 + (i % 3)]);
}
