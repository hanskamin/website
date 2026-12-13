import * as THREE from "three";
import { athlete } from "./athlete";

export type AnimName = "toss" | "serveHit" | "fh" | "bh";
const { clamp, smoothstep, lerp, damp } = THREE.MathUtils;
const down = new THREE.Vector3(0, -1, 0),
  up = new THREE.Vector3(0, 1, 0);
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const pi = Math.PI;

// A two-segment limb with a preferred elbow/knee direction. Project that
// direction onto the circle of possible joints for the requested endpoint.
function solve(
  upper: THREE.Mesh,
  lower: THREE.Mesh,
  start: THREE.Vector3,
  end: THREE.Vector3,
  pole: THREE.Vector3,
  a: number,
  b: number,
) {
  const axis = end.clone().sub(start);
  const length = clamp(axis.length(), Math.abs(a - b) + 0.001, a + b - 0.0002);
  axis.normalize();
  const along = (a * a + length * length - b * b) / (2 * length);
  const offset = Math.sqrt(Math.max(0, a * a - along * along));
  const joint = pole
    .addScaledVector(axis, -pole.dot(axis))
    .normalize()
    .multiplyScalar(offset)
    .addScaledVector(axis, along)
    .add(start);
  end.copy(start).addScaledVector(axis, length);
  upper.position.copy(start);
  upper.quaternion.setFromUnitVectors(down, axis.subVectors(joint, start).normalize());
  lower.position.copy(joint);
  lower.quaternion.setFromUnitVectors(down, axis.subVectors(end, joint).normalize());
}

type Key = [t: number, x: number, y: number, z: number];
// Smooth cubic interpolation with the incoming and outgoing tangent shared
// at each key, so the racquet keeps its velocity through the impact frame.
function curve(time: number, frames: Key[]) {
  const last = frames.length - 1;
  let i = 0;
  while (i + 1 < last && time > frames[i + 1][0]) i++;
  const a = frames[Math.max(i - 1, 0)],
    b = frames[i],
    c = frames[i + 1],
    d = frames[Math.min(i + 2, last)];
  const h = c[0] - b[0],
    u = clamp((time - b[0]) / h, 0, 1);
  function value(n: number) {
    return (
      lerp(b[n], c[n], u * u * (3 - 2 * u)) +
      h * u * (1 - u) * (((1 - u) * (c[n] - a[n])) / (c[0] - a[0]) - (u * (d[n] - b[n])) / (d[0] - b[0]))
    );
  }
  return vec(value(1), value(2), value(3));
}

const strokeTime = { fh: 0.3, bh: 0.3, toss: 0.3, serveHit: 0.14 };
export class PlayerRig {
  readonly root = new THREE.Group();
  readonly look: { lefty: boolean };
  private readonly model: ReturnType<typeof athlete>;
  private readonly hand: number;
  private readonly offHand = vec();
  private readonly hit = vec();
  private struck = false;
  private onContact = false;
  private action: AnimName | null = null;
  private reactionAt = -10;
  private wonPoint = false;
  private age = 0;
  private rate = 1;
  private time = 0;
  private cycle = 0;
  private effort = 0;
  private rotation = 0;
  private gaze = 0;
  private pitch = 0;
  private readonly feet = [vec(), vec()];
  private readonly lift = [0, 0];
  private initialized = false;

  constructor(lefty: boolean) {
    this.look = { lefty };
    this.hand = lefty ? 1 : -1;
    this.model = athlete(lefty);
    const { head, body, hips, arms, legs, racquet } = this.model;
    this.root.add(body, head, hips, racquet);
    arms.forEach((a) => this.root.add(a.upper, a.lower));
    legs.forEach((l) => this.root.add(l.thigh, l.shin, l.shoe));
  }
  static contactTime(name: AnimName, speed = 1) {
    return strokeTime[name] / speed;
  }
  react(won: boolean) {
    this.reactionAt = this.time;
    this.wonPoint = won;
  }
  play(name: AnimName, speed = 1) {
    this.action = name;
    this.age = 0;
    this.rate = speed;
    this.struck = false;
  }
  stop() {
    this.action = null;
    this.struck = false;
  }
  contact(position: THREE.Vector3) {
    if (!this.action) return;
    this.hit.copy(position);
    this.struck = true;
    this.age = strokeTime[this.action];
    this.onContact = true;
  }
  offHandPosition(out: THREE.Vector3) {
    return out.copy(this.offHand).applyMatrix4(this.root.matrixWorld);
  }
  dispose() {
    this.root.traverse((o) => {
      if (o instanceof THREE.Mesh) {
        o.geometry.dispose();
        o.material.dispose();
      }
    });
  }

  update(dt: number, x: number, z: number, vx: number, vz: number, face: 1 | -1, ball: THREE.Vector3) {
    const { body, hips, head, legs, arms, racquet } = this.model;
    const h = this.hand;
    this.root.position.set(x, 0, z);
    this.root.rotation.y = face < 0 ? pi : 0;
    this.time += dt;
    if (!this.onContact) this.age += dt * this.rate;
    this.onContact = false;
    const action = this.action,
      t = this.age;
    if (action && action !== "toss" && t > 0.79) this.stop();
    const speed = Math.hypot(vx, vz);
    this.effort = damp(this.effort, smoothstep(speed, 0.12, 5.55), 17, dt);
    const run = this.effort;
    const dx = (face * vx) / (speed || 1),
      dz = (face * vz) / (speed || 1);
    const stride = clamp(speed * 0.115, 0, 0.46);
    this.cycle = (this.cycle + dt * clamp(speed * 1.45, 0, 1.55 + run * 1.07)) % 1;
    const pulse = Math.sin(this.cycle * 2 * pi);
    const breath = Math.sin(this.time * 4.3);
    const since = this.time - this.reactionAt;
    const relax = smoothstep(since, 0.12, 0.48) * (1 - smoothstep(since, 1.16, 1.76));
    const cheer = this.wonPoint ? relax : 0;
    const swing = action === "fh" || action === "bh";
    const side = action === "bh" ? -h : h;
    const toss = action === "toss",
      serve = action === "serveHit";
    const load = toss ? smoothstep(t, 0.024, 0.46) : serve ? 1 - smoothstep(t, 0, 0.132) : 0;
    const extend = serve ? Math.sin(pi * smoothstep(t, 0.017, 0.288)) : 0;
    const drive = swing ? Math.sin(pi * smoothstep(t, 0, 0.566)) : 0;
    const set = swing ? smoothstep(t, 0, 0.172) * (1 - smoothstep(t, 0.155, 0.344)) : 0;
    const finish = swing ? smoothstep(t, 0.218, 0.414) * (1 - smoothstep(t, 0.45, 0.706)) : 0;
    const land = serve ? smoothstep(t, 0.151, 0.313) * (1 - smoothstep(t, 0.36, 0.701)) : 0;
    const offset = side * drive * 0.111;
    const shift = 0.089 * run * Math.cos(this.cycle * 4 * pi);
    const pelvisY =
      0.899 +
      0.012 * breath +
      shift * 0.5 -
      0.065 * run -
      0.071 * load +
      0.249 * extend -
      0.105 * land -
      0.059 * drive;
    const twist = side * (set * 1.1 - finish * 0.995) + h * (load * 0.975 - land * 0.754);
    this.rotation = damp(this.rotation, dx * run * 1.08, 11, dt);
    const heading = this.rotation * (1 - drive * 0.8);
    hips.position.set(offset, pelvisY, 0.043 * drive + 0.155 * land + 0.154 * extend);
    hips.rotation.set(0.02, heading * 0.78 + twist * 0.48, -offset * 0.47, "YXZ");
    body.position.copy(hips.position);
    body.rotation.set(
      0.234 - cheer * 0.232 + run * 0.133 - load * 0.389 - extend * 0.228 + land * 0.47 + 0.098 * drive,
      heading * 0.71 + twist,
      -offset * 1.11 - h * load * 0.342 + h * extend * 0.227 + dx * run * 0.091,
      "YXZ",
    );
    const onTorso = (xx: number, yy: number, zz = 0) =>
      vec(xx, yy, zz).applyQuaternion(body.quaternion).add(body.position);
    head.position.copy(onTorso(0, 0.644, 0.035));
    const look = vec((ball.x - x) * face, ball.y - head.position.y, (ball.z - z) * face);
    this.gaze = damp(this.gaze, clamp(Math.atan2(look.x, Math.max(0.3, look.z)), -1, 1), 12, dt);
    this.pitch = damp(
      this.pitch,
      clamp(-Math.atan2(look.y, Math.max(0.59, Math.hypot(look.x, look.z))), -1.03, 0.51),
      11,
      dt,
    );
    head.rotation.set(
      lerp(this.pitch + 0.04, this.wonPoint ? -0.26 : 0.43, relax),
      this.gaze + twist * 0.16,
      -offset * 0.66,
      "YXZ",
    );

    for (let i = 0; i < 2; i++) {
      const s = i * 2 - 1,
        leg = legs[i];
      const phase = (this.cycle + i * 0.5) % 1;
      const step = phase > 0.39 ? smoothstep(phase, 0.39, 1) : 0;
      const spread = 0.228 - run * 0.095 + drive * 0.078;
      const turn = heading * 0.85 + s * (0.22 - run * 0.135) + twist * 0.34;
      const ankle = this.feet[i];
      const swingHeight = Math.sin(pi * step);
      const base = vec(
        s * spread,
        0,
        s * (-0.083 - h * load * 0.179 + side * drive * 0.11 - h * land * 0.24),
      ).applyAxisAngle(up, heading * 0.81);
      // During stance retain the foot's world position as the root travels
      // over it. Move the unloaded foot past it to the next plant.
      const along = phase <= 0.39 ? stride * (1 - (2 * phase) / 0.39) : stride * (2 * step - 1);
      const target = vec(
        base.x + dx * along,
        0.084 + run * swingHeight * 0.242 + extend * (s === h ? 0.273 : 0.206),
        base.z + dz * along,
      );
      if (!this.initialized) ankle.copy(target);
      else {
        ankle.x -= vx * face * dt;
        ankle.z -= vz * face * dt;
        const planted = phase <= 0.39 && speed > 0.35 && Math.abs(along) < 0.42;
        ankle.lerp(target, 1 - Math.exp(-dt * (planted ? 3 : 24 + 27 * run)));
        if (ankle.distanceToSquared(target) > 0.16) ankle.copy(target);
      }
      this.lift[i] = damp(this.lift[i], target.y, 32, dt);
      ankle.y = Math.max(0.084, this.lift[i]);
      const pivot = vec(0.101 * s, 0, 0)
        .applyQuaternion(hips.quaternion)
        .add(hips.position);
      const solved = ankle.clone();
      solve(
        leg.thigh,
        leg.shin,
        pivot,
        solved,
        vec(Math.sin(turn) + 0.28 * s, 0, Math.cos(turn)),
        0.444,
        0.439,
      );
      leg.shoe.position.copy(solved);
      leg.shoe.rotation.set(clamp((solved.y - 0.084) * 3.9, 0, 0.95) * (1 - step), turn, 0, "YXZ");
    }
    this.initialized = true;

    // Hand targets are in the player's frame, facing +Z. The grip and the
    // hoop follow separate tracks to retain wrist lag on the forward swing.
    const ready = vec(h * 0.274, pelvisY + 0.164, 0.503);
    const balance = vec(-h * 0.066, pelvisY + 0.21, 0.53);
    const neutral = vec(h * 0.202, 0.563, 0.714);
    const grip = ready.clone(),
      axis = neutral.clone(),
      free = balance.clone();
    const active =
      swing || serve ? smoothstep(t, 0.003, 0.12) * (1 - smoothstep(t, 0.464, 0.72)) : toss ? 1 : 0;
    const pump = run * (1 - active);
    grip.x += pump * h * 0.135;
    grip.y += pulse * pump * 0.143;
    grip.z -= pump * (0.32 + 0.214 * pulse);
    free.x -= pump * h * 0.119;
    free.y -= pulse * pump * 0.145;
    free.z -= pump * (0.33 - 0.254 * pulse);
    axis.x += pump * h * 0.568;
    axis.y -= pump * (0.38 + 0.4 * pulse);

    if (swing) {
      const bh = action === "bh";
      const both = bh && this.look.lefty;
      const weight = 1 - smoothstep(t, 0.48, 0.71);
      const reach = curve(t, [
        [0, ready.x, ready.y, ready.z],
        [0.155, side * 0.47, 1.13, bh ? 0.162 : -0.275],
        [0.236, side * 0.495, 0.874, 0.06],
        [0.3, side * (bh ? 0.333 : 0.506), 1.014, 0.467],
        [0.382, -side * 0.091, 1.352, 0.584],
        [0.492, -side * 0.415, 1.546, 0.175],
        [0.72, ready.x, ready.y, ready.z],
      ]);
      const aim = curve(t, [
        [0, neutral.x, neutral.y, neutral.z],
        [0.149, side * 0.61, 0.65, -0.79],
        [0.215, side * 0.687, -0.37, -0.854],
        [0.3, side, 0.035, 0.067],
        [0.372, side * 0.21, 0.615, 0.81],
        [0.497, -side * 0.796, 0.48, -0.642],
        [0.72, neutral.x, neutral.y, neutral.z],
      ]).normalize();
      const incoming = this.struck ? this.hit : ball;
      const tracking = smoothstep(t, 0.169, 0.297) * (1 - smoothstep(t, 0.302, 0.404));
      const toBall = vec((incoming.x - x) * face, incoming.y, (incoming.z - z) * face).divideScalar(
        this.root.scale.x,
      );
      const hoop = reach.clone().addScaledVector(aim, 0.461);
      const adjustment = toBall.sub(hoop).clampLength(0, 0.847).multiplyScalar(tracking);
      // For a low ball, drop the racquet head first. Extend the arm for
      // the remaining distance, limited by the elbow solver below.
      aim.addScaledVector(adjustment, 0.98).normalize();
      reach.copy(hoop).add(adjustment).addScaledVector(aim, -0.461);
      grip.lerp(reach, weight);
      axis.lerp(aim, weight);
      if (both) free.lerp(grip.clone().addScaledVector(aim, 0.095), active);
      else
        free.lerp(
          curve(t, [
            [0, balance.x, balance.y, balance.z],
            [0.146, side * 0.183, 1.394, 0.602],
            [0.312, -side * 0.552, 1.178, 0.102],
            [0.46, -side * 0.292, 1.19, -0.157],
            [0.71, balance.x, balance.y, balance.z],
          ]),
          weight,
        );
    } else if (toss || serve) {
      const uncoil = toss ? smoothstep(t, 0.016, 0.462) : 1;
      const winding = vec(0.422 * h, 1.445, -0.351);
      const point = vec(-0.197 * h, 1.94, 0.227);
      const backswing = vec(0.031 * h, 0.504, -0.966);
      if (toss) {
        grip.lerp(winding, uncoil);
        axis.lerp(backswing, uncoil);
        free.copy(
          curve(t, [
            [0, balance.x, balance.y, balance.z],
            [0.112, -h * 0.18, 1.04, 0.6],
            [0.3, -h * 0.08, 1.733, 0.49],
            [0.46, point.x, point.y, point.z],
          ]),
        );
      } else {
        grip.copy(
          curve(t, [
            [0, winding.x, winding.y, winding.z],
            [0.068, h * 0.384, 1.75, -0.254],
            [0.14, h * 0.16, 2.133, 0.296],
            [0.229, -h * 0.17, 1.547, 0.663],
            [0.357, -h * 0.375, 0.911, 0.302],
            [0.735, ready.x, ready.y, ready.z],
          ]),
        );
        axis.copy(
          curve(t, [
            [0, backswing.x, backswing.y, backswing.z],
            [0.068, 0.62 * h, 0.144, -0.91],
            [0.14, 0.072 * h, 0.979, 0.192],
            [0.213, -h * 0.44, 0.139, 0.98],
            [0.357, -h * 0.452, -0.949, 0.221],
            [0.735, neutral.x, neutral.y, neutral.z],
          ]),
        );
        free.copy(
          curve(t, [
            [0, point.x, point.y, point.z],
            [0.122, -h * 0.354, 1.344, 0.167],
            [0.34, -h * 0.291, 1.033, -0.062],
            [0.735, balance.x, balance.y, balance.z],
          ]),
        );
      }
    }
    axis.normalize();
    if (serve) {
      const hit = smoothstep(t, 0.085, 0.139) * (1 - smoothstep(t, 0.14, 0.202));
      const contact = this.struck ? this.hit : ball;
      const point = vec((contact.x - x) * face, contact.y, (contact.z - z) * face).divideScalar(
        this.root.scale.x,
      );
      const reach = point
        .clone()
        .sub(onTorso(h * 0.189, 0.431))
        .normalize();
      axis.lerp(reach, hit).normalize();
      grip.lerp(point.addScaledVector(reach, -0.461), hit);
    }
    // Let the racquet fall to the side between points. A short pull of
    // the free arm follows a winner, after the stroke has finished.
    if (relax > 0) {
      const pump = smoothstep(since, 0.56, 0.77);
      free.lerp(vec(-h * 0.294, 0.78 + cheer * (0.945 - pump * 0.344), 0.19 + cheer * 0.217), relax);
      grip.lerp(vec(h * 0.372, 0.848, 0.163), relax);
      axis.lerp(vec(0.246 * h, -0.79, 0.54), relax).normalize();
    }
    const desired = grip.clone().addScaledVector(axis, 0.461);
    for (let i = 0; i < 2; i++) {
      const s = i * 2 - 1,
        arm = arms[i],
        target = s === h ? grip : free;
      const shoulder = onTorso(s * 0.189, 0.431, 0.004);
      const elbow = vec(s * (0.72 + run * 0.1), -0.9 + load, -0.695);
      solve(arm.upper, arm.lower, shoulder, target, elbow, 0.31, 0.299);
    }
    this.offHand.copy(free).add(vec(0, 0.072, 0.035));
    racquet.position.copy(grip);
    axis.lerp(desired.sub(grip).normalize(), drive).normalize();
    racquet.quaternion.setFromUnitVectors(up, axis);
    racquet.rotateY(-0.19 * h + set * 0.54 * h - finish * h * 0.88);
  }
}

export function createPlayers() {
  return { player: new PlayerRig(true), rival: new PlayerRig(false) };
}
