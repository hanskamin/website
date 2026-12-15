import * as THREE from "three";
import { canvasTexture } from "./builder";
import type { Game } from "./game";

// Overcast light above the uncovered court.
export function park() {
  const map = canvasTexture(16, 512, (ctx, w, h) => {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, "#749ab2");
    sky.addColorStop(0.68, "#f3ebdd");
    sky.addColorStop(1, "#bac9bc");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, h);
  });
  const sky = new THREE.Mesh(
    new THREE.PlaneGeometry(192, 88),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  sky.renderOrder = -1;
  sky.position.set(0, 8, -46);
  return sky;
}

// A tapered ribbon follows the last few centimetres of fast shots.
// The history follows the actual path, so the streak bends at a bounce.
export function matchEffects() {
  const group = new THREE.Group();
  const count = 14;
  const points = Array.from({ length: count }, () => new THREE.Vector3());
  const trailGeo = new THREE.PlaneGeometry(1, 1, 1, count - 1);
  const positions = trailGeo.attributes.position;
  const trail = new THREE.Mesh(
    trailGeo,
    new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexShader: `
      varying vec2 coord;
      void main(){
        coord=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }
    `,
      fragmentShader: `
      varying vec2 coord;
      void main(){
        float strength=1.-abs(coord.x*2.-1.);
        gl_FragColor=vec4(.99,1.,.45,.52*strength*coord.y*coord.y);
        #include <colorspace_fragment>
      }
    `,
    }),
  );
  trail.frustumCulled = false;
  const across = new THREE.Vector3(),
    sight = new THREE.Vector3();
  let active = false;
  const impact = new THREE.InstancedMesh(
    new THREE.BoxGeometry(0.011, 0.007, 0.03),
    new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    14,
  );
  const blade = new THREE.Object3D();
  const movement = new THREE.Vector3();
  impact.frustumCulled = false;
  for (let i = 0; i < impact.count; i++)
    impact.setColorAt(i, new THREE.Color([0x827049, 0x9c995d, 0xbda679, 0x6c793a][i % 4]));
  let age = 1;

  group.add(trail, impact);
  return {
    group,
    bounce(p: THREE.Vector3, velocity: THREE.Vector3) {
      movement.set(velocity.x, 0, velocity.z).multiplyScalar(0.065);
      impact.position.set(p.x, 0.035, p.z);
      age = 0;
    },
    update(dt: number, ball: Game["ball"], camera: THREE.Camera) {
      age += dt;
      impact.visible = age < 0.32;
      if (impact.visible) {
        impact.material.opacity = Math.max(0, 1 - age / 0.32);
        for (let i = 0; i < impact.count; i++) {
          const a = i * 2.399;
          blade.position
            .set(Math.sin(a) * 0.76, 1.47 - 0.33 * Math.cos(a * 3) - 4.9 * age, 0.68 * Math.cos(a))
            .add(movement)
            .multiplyScalar(age);
          blade.rotation.set(a * age * 3, a, 4 * age);
          blade.updateMatrix();
          impact.setMatrixAt(i, blade.matrix);
        }
        impact.instanceMatrix.needsUpdate = true;
      }
      trail.visible = ball.state === "live";
      // Sample a short, fixed interval of flight even on a slow display.
      // Each pair of vertices is perpendicular to the camera and the path.
      const spacing = 0.047 / count;
      if (!active || !trail.visible) points.forEach((p) => p.copy(ball.p));
      active = trail.visible;
      if (!active || dt <= 0) return;
      for (let i = count - 1; i >= 1; i--) {
        const sample = i - dt / spacing;
        if (sample <= 0) points[i].lerpVectors(ball.p, points[0], (i * spacing) / dt);
        else {
          const j = Math.floor(sample);
          points[i].lerpVectors(points[j], points[j + 1], sample - j);
        }
      }
      points[0].copy(ball.p);
      for (let i = 0; i < count; i++) {
        const p = points[i];
        across.subVectors(points[Math.min(i + 1, count - 1)], points[Math.max(i - 1, 0)]);
        across.cross(sight.subVectors(p, camera.position)).setLength(0.05 * (1 - i / count));
        positions.setXYZ(i * 2, p.x - across.x, p.y - across.y, p.z - across.z);
        positions.setXYZ(i * 2 + 1, p.x + across.x, p.y + across.y, p.z + across.z);
      }
      positions.needsUpdate = true;
    },
    dispose() {
      impact.dispose();
      impact.geometry.dispose();
      impact.material.dispose();
      trail.geometry.dispose();
      trail.material.dispose();
    },
  };
}
