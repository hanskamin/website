import * as THREE from "three";
import type { Game, Who } from "./game";

type Pose = { time: number; data: Float32Array; ball: THREE.Vector3 };
const frame = (size: number): Pose => ({
  time: 0,
  data: new Float32Array(size * 7),
  ball: new THREE.Vector3(),
});

// Keep a short history of the solved skeletons. Once the ball leaves the
// strings preserve just that swing, even if the ball takes seconds to land.
export function replay(game: Game) {
  const objects = [game.player.rig, game.rival.rig].flatMap((r) => [r.root, ...r.root.children]);
  const recent: Pose[] = [];
  let clip: Pose[] = [];
  const live = frame(objects.length);
  const q = new THREE.Quaternion(),
    p = new THREE.Vector3(),
    centre = new THREE.Vector3();
  const impactPoint = new THREE.Vector3();
  let impact = -10,
    start = -10,
    hitter: Who = "player";
  function save(pose: Pose) {
    pose.time = game.now;
    pose.ball.copy(game.ball.p);
    objects.forEach((o, i) => {
      o.position.toArray(pose.data, i * 7);
      o.quaternion.toArray(pose.data, i * 7 + 3);
    });
  }
  function interpolate(a: Pose, b: Pose, t: number) {
    objects.forEach((o, i) => {
      o.position.fromArray(a.data, i * 7).lerp(p.fromArray(b.data, i * 7), t);
      o.quaternion.fromArray(a.data, i * 7 + 3).slerp(q.fromArray(b.data, i * 7 + 3), t);
    });
  }
  return {
    hit() {
      impact = game.now;
      hitter = game.ball.lastHit;
      impactPoint.copy(game.ball.p);
      clip = recent.slice();
    },
    record() {
      if (game.phase !== "rally" && game.phase !== "toss") {
        recent.length = 0;
        return;
      }
      if (game.now !== impact && recent.length && game.now - recent[recent.length - 1].time < 1 / 100) return;
      const pose = frame(objects.length);
      save(pose);
      if (game.now === impact) {
        pose.ball.copy(impactPoint);
        centre.copy(game[hitter].rig.root.position);
      }
      recent.push(pose);
      while (recent[0].time < game.now - 0.37) recent.shift();
      if (game.now - impact <= 0.5) clip.push(pose);
    },
    begin() {
      if (clip.length < 2 || clip[0].time > impact - 0.1 || clip[clip.length - 1].time < impact + 0.12)
        return false;
      start = game.now;
      return true;
    },
    // Draw once from courtside, then restore the live poses before another
    // simulation step. Input, scoring and the next serve keep their own clock.
    show(camera: THREE.PerspectiveCamera, ball: THREE.Mesh) {
      const age = game.now - start;
      if (game.phase !== "point" || age < 0.28 || age > 2.49 || clip.length < 2) return false;
      const t = impact - 0.325 + (age - 0.28) * 0.365;
      let i = 1;
      while (i < clip.length - 1 && clip[i].time < t) i++;
      const a = clip[i - 1],
        b = clip[i];
      const f = THREE.MathUtils.clamp((t - a.time) / (b.time - a.time), 0, 1);
      save(live);
      interpolate(a, b, f);
      ball.position.lerpVectors(a.ball, b.ball, f);
      ball.scale.setScalar(1.11);
      const near = hitter === "player";
      const side = centre.x < 0 ? 1 : -1;
      const distance = 6.15 - 0.3 * age;
      const angle = near ? 0.95 : 0.38;
      camera.position.set(
        centre.x + side * distance * Math.sin(angle),
        2.08,
        centre.z + distance * Math.cos(angle),
      );
      camera.lookAt(centre.x, 1.18, centre.z);
      camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan(Math.max(2.05, 1.49 / camera.aspect) / 6));
      camera.updateProjectionMatrix();
      return true;
    },
    restore() {
      interpolate(live, live, 0);
    },
  };
}
