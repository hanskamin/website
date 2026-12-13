import * as THREE from "three";
import { canvasTexture } from "./builder";
import { HALF_LEN } from "./constants";

export function randomSource(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

// Broad mowing bands, fine ryegrass and the exposed soil of the second
// Sunday. All noise is seeded so a match has the same footing on reload.
export function lawn() {
  const rnd = randomSource(20080706);
  const tex = canvasTexture(1280, 2304, (c, w, h) => {
    const noise = Float32Array.from({ length: 65536 }, () => rnd() - 0.5);
    function field(x: number, z: number) {
      const i = Math.floor(x),
        j = Math.floor(z);
      const s = x - i,
        t = z - j;
      const a = (i & 255) + ((j & 255) << 8),
        b = (a + 256) & 65535;
      return (
        (1 - t) * (noise[a] * (1 - s) + noise[(a + 1) & 65535] * s) +
        t * (noise[b] * (1 - s) + noise[(b + 1) & 65535] * s)
      );
    }
    const image = c.createImageData(w, h);
    for (let v = 0; v < h; v++) {
      const z = (34 * v) / h - 17;
      const band = Math.cos((z * Math.PI) / 1.49);
      const m = band > 0 ? 4 : -4;
      for (let u = 0; u < w; u++) {
        const x = (u * 19) / w - 9.5;
        const macro = field(x * 1.8, z * 2.7),
          patch = field(x * 12, z * 18),
          grain = rnd() - 0.5;
        const dry = macro * 0.45 + patch * 0.35 + grain * 0.54;
        const behind = Math.abs(z) - HALF_LEN - 0.46 + macro * 0.38 + patch * 0.12;
        const foot = Math.exp(-behind * behind * 0.96 - x * x * 0.05);
        const run = Math.exp(-x * x * 0.108) * Math.exp(-((Math.abs(z) - 9.3) ** 2) * 0.056);
        const wear = THREE.MathUtils.clamp(foot * 1.72 + run * 0.51 + dry * 1.34 - 0.65, 0, 1);
        const pool = Math.max(0, Math.abs(x) - 7.55) * 0.058 + Math.max(0, Math.abs(z) - 14) * 0.039;
        const light = (1 - pool) * (1 + macro * 0.097 + patch * 0.133 + grain * 0.33);
        const i = (v * w + u) * 4;
        image.data[i] = (107 + m + wear * 78 + dry * 21) * light;
        image.data[i + 1] = (141 + m + wear * 7 + dry * 10) * light;
        image.data[i + 2] = (64 + m + wear * 33 + dry * 8) * light;
        image.data[i + 3] = 255;
      }
    }
    c.putImageData(image, 0, 0);
    c.setTransform(w / 19, 0, 0, h / 34, w / 2, h / 2);
    for (let i = 0; i < 2600; i++) {
      const x = (rnd() + rnd() - 1) * 5.5,
        z = (rnd() + rnd() + rnd() - 1.5) * 1.43;
      c.fillStyle = i % 2 ? "#65472a24" : "#efd7a52c";
      c.beginPath();
      c.ellipse(
        x,
        (i % 3 ? 1 : -1) * (HALF_LEN + 0.37 + z),
        0.012 + rnd() * 0.1,
        0.011 + rnd() * 0.032,
        rnd() * 2,
        0,
        Math.PI * 2,
      );
      c.fill();
    }
    c.lineWidth = 0.35;
    c.strokeStyle = "#071e1538";
    c.shadowColor = "#071e15dc";
    c.shadowBlur = 86;
    c.strokeRect(-9.5, -17, 19, 34);
    c.fillStyle = "#071d1599";
    for (const s of [-1, 1]) c.fillRect(-8.98, 4 * s - 1.55, 0.71, 3.1);
    c.fillRect(-8.11, -0.78, 0.88, 1.56);
  });
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(19, 34), new THREE.MeshLambertMaterial({ map: tex }));
  mesh.rotation.x = -Math.PI / 2;
  mesh.receiveShadow = true;
  return mesh;
}
