import * as THREE from "three";
import { athlete, type Model } from "./athlete";

export type Stroke = "fh" | "bh" | "slice" | "fhVolley" | "bhVolley" | "smash";
export type AnimName = "toss" | "serveHit" | Stroke;
const { clamp, smoothstep, lerp, damp } = THREE.MathUtils;
const down = new THREE.Vector3(0, -1, 0),
  forward = new THREE.Vector3(0, 0, 1),
  up = new THREE.Vector3(0, 1, 0);
const vec = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const pi = Math.PI;
const right = vec(1);
const identity = new THREE.Quaternion();
const gripToCentre = 0.461;

class ArmMotion {
  private readonly frame = new THREE.Quaternion();
  private flex = 0;

  update(
    dt: number,
    arm: Model["arms"][number],
    torso: THREE.Object3D,
    side: number,
    hand: THREE.Vector3,
    power: number,
    load: number,
  ) {
    const { upper, lower } = arm;
    const a = 0.31,
      b = 0.299;
    const shoulder = upper.position
      .set(side * 0.189, 0.431, 0.004)
      .applyQuaternion(torso.quaternion)
      .add(torso.position);
    const reach = hand.clone().sub(shoulder).applyQuaternion(torso.quaternion.clone().invert());
    const across = smoothstep(-side * reach.x, 0, 0.32);
    const inFront = smoothstep(reach.z - side * reach.x, -0.12, 0.14);
    const clearance = 1 - smoothstep(reach.y, 0.27, 0.47);
    const space = 0.19 + 0.094 * smoothstep(reach.y, 0, 0.15);
    reach.z += Math.max(0, space - reach.z) * inFront * clearance;
    reach.x += side * Math.max(0, 0.105 - side * reach.x) * (1 - inFront) * clearance;
    const length = clamp(reach.length(), 0.222, 0.605);
    reach.normalize().applyQuaternion(torso.quaternion);
    const first = this.flex === 0;
    const response = first ? 1 : lerp(1 - Math.exp(-40 * dt), 1, power);
    const step = first ? pi : (11 + power * 11) * dt;
    const turn = new THREE.Quaternion().setFromUnitVectors(down.clone().applyQuaternion(this.frame), reach);
    const angle = turn.angleTo(identity);
    if (angle > 0) turn.slerp(identity, 1 - Math.min(response, step / angle));
    this.frame.premultiply(turn);

    const pole = vec(side * (0.9 + across * 0.5), -1 + load * 0.85, -0.46 + across * 1.1)
      .applyQuaternion(torso.quaternion)
      .applyQuaternion(this.frame.clone().invert());
    const swivel = Math.atan2(-pole.x, -pole.z);
    const limit = first ? pi : 13 * dt * smoothstep(Math.hypot(pole.x, pole.z), 0, 0.42);
    const roll = clamp(first ? swivel : damp(0, swivel, 24, dt), -limit, limit);
    this.frame.multiply(turn.setFromAxisAngle(up, roll)).normalize();

    const bend = Math.acos((length * length - a * a - b * b) / (2 * a * b));
    this.flex += clamp((bend - this.flex) * response, -step, step);
    const lift = Math.atan2(b * Math.sin(this.flex), a + b * Math.cos(this.flex));
    upper.quaternion.copy(this.frame).multiply(turn.setFromAxisAngle(right, lift));
    lower.quaternion.copy(this.frame).multiply(turn.setFromAxisAngle(right, lift - this.flex));
    lower.position.set(0, -a, 0).applyQuaternion(upper.quaternion).add(shoulder);
    hand.set(0, -b, 0).applyQuaternion(lower.quaternion).add(lower.position);
  }

  /** Move the hand to an exact place. The elbow stays on the same side. */
  static place({ upper, lower }: Model["arms"][number], hand: THREE.Vector3) {
    const start = upper.position;
    const pole = lower.position.clone().sub(start);
    const parts = [upper, lower].map((part) => ({ part, from: down.clone().applyQuaternion(part.quaternion) }));
    const joint = bend(start, hand, pole, 0.31, 0.299);
    [joint.clone().sub(start), hand.clone().sub(joint)].forEach((to, i) => {
      const { part, from } = parts[i];
      part.quaternion.premultiply(new THREE.Quaternion().setFromUnitVectors(from, to.normalize())).normalize();
    });
    lower.position.copy(joint);
  }
}

/** The joint of a two-segment limb. Moves `end` if it is out of reach. */
function bend(start: THREE.Vector3, end: THREE.Vector3, pole: THREE.Vector3, a: number, b: number) {
  const axis = end.clone().sub(start);
  const length = clamp(axis.length(), Math.max(0.222, Math.abs(a - b) + 0.001), a + b - 0.0002);
  axis.normalize();
  const along = (a * a + length * length - b * b) / (2 * length);
  const offset = Math.sqrt(Math.max(0, a * a - along * along));
  end.copy(start).addScaledVector(axis, length);
  return pole
    .addScaledVector(axis, -pole.dot(axis))
    .normalize()
    .multiplyScalar(offset)
    .addScaledVector(axis, along)
    .add(start);
}

// A two-segment limb with a preferred elbow/knee direction. Project that
// direction onto the circle of possible joints for the requested endpoint.
function solve(
  upper: THREE.Object3D,
  lower: THREE.Object3D,
  start: THREE.Vector3,
  end: THREE.Vector3,
  pole: THREE.Vector3,
  a: number,
  b: number,
) {
  const joint = bend(start, end, pole, a, b);
  upper.position.copy(start);
  upper.quaternion.setFromUnitVectors(down, joint.clone().sub(start).normalize());
  lower.position.copy(joint);
  lower.quaternion.setFromUnitVectors(down, end.clone().sub(joint).normalize());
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
    const from = a === b ? 0 : (c[n] - a[n]) / (c[0] - a[0]);
    const to = c === d ? 0 : (d[n] - b[n]) / (d[0] - b[0]);
    return lerp(b[n], c[n], u * u * (3 - 2 * u)) + h * u * (1 - u) * ((1 - u) * from - u * to);
  }
  return vec(value(1), value(2), value(3));
}

export type Wear = {
  fit?: (model: Model, root: THREE.Object3D, dt: number) => void;
  dispose: () => void;
};

const strokeTime = {
  fh: 0.3,
  bh: 0.3,
  slice: 0.3,
  fhVolley: 0.126,
  bhVolley: 0.126,
  smash: 0.234,
  toss: 0.3,
  serveHit: 0.14,
};
export class PlayerRig {
  readonly root = new THREE.Group();
  readonly look: { lefty: boolean };
  private readonly model: Model;
  private wear: Wear[] = [];
  private readonly hand: number;
  private readonly offHand = vec();
  private readonly hit = vec();
  private readonly armMotion = [new ArmMotion(), new ArmMotion()];
  private readonly contactLocal = vec();
  private struck = false;
  private onContact = false;
  private action: AnimName | null = null;
  private splitAt = -10;
  private serving = 0;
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
  private load = 0;
  private hold = 0;
  /** The forehand of the left-hander ends above the head, not across the chest. */
  private lasso = false;
  private readonly feet = [vec(), vec()];
  private readonly lift = [0, 0];
  private initialized = false;

  constructor(lefty: boolean) {
    this.look = { lefty };
    this.hand = lefty ? 1 : -1;
    this.model = athlete();
    const { head, body, hips, arms, legs, racquet } = this.model;
    this.root.add(body, head, hips, racquet, this.model.palm, this.model.fingers);
    arms.forEach((a) => this.root.add(a.upper, a.lower));
    legs.forEach((l) => this.root.add(l.thigh, l.shin, l.shoe));
  }
  static contactTime(name: AnimName, speed = 1) {
    return strokeTime[name] / speed;
  }
  splitStep() {
    this.splitAt = this.time;
  }
  /** Add something visible that follows the parts of the rig. */
  dress(wear: Wear) {
    this.wear.push(wear);
  }
  /** Move the visible figure to the current pose. */
  fit(dt: number) {
    for (const w of this.wear) w.fit?.(this.model, this.root, dt);
  }
  get racquet() {
    return this.model.racquet;
  }
  get shoes() {
    return this.model.legs.map((leg) => leg.shoe);
  }
  react(won: boolean) {
    this.reactionAt = this.time;
    this.wonPoint = won;
  }
  play(name: AnimName, speed = 1) {
    this.reactionAt = -10;
    this.action = name;
    this.age = 0;
    this.rate = speed;
    this.struck = false;
  }
  stop() {
    this.onContact = false;
    this.action = null;
    this.struck = false;
  }
  contact(position: THREE.Vector3) {
    if (!this.action) return;
    this.hit.copy(position);
    this.lasso = this.look.lefty && this.action === "fh" && (position.y < 1.2 || this.effort > 0.45);
    this.struck = true;
    this.age = strokeTime[this.action];
    this.rate = 1;
    this.onContact = true;
  }
  offHandPosition(out: THREE.Vector3) {
    return out.copy(this.offHand).applyMatrix4(this.root.matrixWorld);
  }
  dispose() {
    for (const w of this.wear) w.dispose();
    this.wear = [];
  }

  update(
    dt: number,
    x: number,
    z: number,
    vx: number,
    vz: number,
    face: 1 | -1,
    ball: THREE.Vector3,
    waiting = false,
    awaitingContact = false,
  ) {
    const { body, hips, head, legs, arms, racquet } = this.model;
    const h = this.hand;
    this.root.position.set(x, 0, z);
    this.root.rotation.set(0, face < 0 ? pi : 0, 0, "YXZ");
    this.time += dt;
    this.serving = damp(this.serving, waiting ? 1 : 0, 9, dt);
    if (this.onContact) {
      this.contactLocal
        .set((this.hit.x - x) * face, this.hit.y, (this.hit.z - z) * face)
        .divideScalar(this.root.scale.x);
    } else {
      this.age += dt * this.rate;
      if (this.action && this.age >= strokeTime[this.action]) {
        if (awaitingContact) this.age = strokeTime[this.action];
        this.rate = 1;
      }
    }
    this.onContact = false;
    const action = this.action,
      t = this.age;
    if (action && action !== "toss" && t > 0.79) this.stop();
    const speed = Math.hypot(vx, vz);
    this.effort = damp(this.effort, smoothstep(speed, 0.12, 5.55), 17, dt);
    const run = this.effort;
    const dx = (face * vx) / (speed || 1),
      dz = (face * vz) / (speed || 1);
    const cadence = clamp(speed * 1.48, 0, (this.look.lefty ? 1.88 : 1.69) + run * 0.82);
    const stride = Math.min(0.45, (0.18 * speed) / Math.max(0.55, cadence));
    this.cycle = (this.cycle + dt * cadence) % 1;
    const pulse = Math.sin(this.cycle * 2 * pi);
    const breath = Math.sin(this.time * 4.3);
    const settle = this.serving * Math.sin(this.time * 2.14);
    const since = this.time - this.reactionAt;
    const relax = smoothstep(since, 0.12, 0.48) * (1 - smoothstep(since, 1.16, 1.76));
    const cheer = this.wonPoint ? relax : 0;
    const slice = action === "slice";
    const swing = action === "fh" || action === "bh" || slice;
    const volley = action === "fhVolley" || action === "bhVolley";
    const smash = action === "smash";
    const back = action === "bh" || action === "bhVolley" || slice;
    const single = slice || (action === "bh" && !this.look.lefty);
    const two = action === "bh" && !single;
    const side = back ? -h : h;
    const toss = action === "toss",
      serve = action === "serveHit";
    const strike = action ? strokeTime[action] : 0;
    const impact = action && !toss ? 1 - smoothstep(Math.abs(t - strike), 0.01, 0.105) : 0;
    const point = this.struck
      ? this.contactLocal.clone()
      : vec((ball.x - x) * face, ball.y, (ball.z - z) * face).divideScalar(this.root.scale.x);
    const splitTime = this.time - this.splitAt;
    const hop = Math.sin(pi * smoothstep(splitTime, 0, 0.192)) * (1 - run);
    const sink = smoothstep(splitTime, 0.128, 0.213) * (1 - smoothstep(splitTime, 0.22, 0.435)) * (1 - run);
    const load = toss
      ? smoothstep(t, 0.024, 0.46)
      : serve
        ? 1 - smoothstep(t, 0, 0.132)
        : smash
          ? smoothstep(t, 0, 0.106) * (1 - smoothstep(t, 0.114, 0.224))
          : damp(this.load, 0, 12, dt);
    this.load = load;
    const extend = serve
      ? Math.sin(pi * smoothstep(t, 0.017, 0.288))
      : smash
        ? 0.91 * Math.sin(pi * smoothstep(t, 0.088, 0.383))
        : 0;
    const drive = swing
      ? Math.sin(pi * smoothstep(t, 0, 0.566))
      : volley
        ? Math.sin(pi * smoothstep(t, 0, 0.304))
        : 0;
    const set = swing
      ? smoothstep(t, 0, 0.162) * (1 - (single ? smoothstep(t, 0.2, 0.56) : smoothstep(t, 0.17, 0.328)))
      : volley
        ? smoothstep(t, 0, 0.075) * (1 - smoothstep(t, 0.087, 0.238)) * 0.56
        : 0;
    const finish = swing
      ? smoothstep(t, 0.24, 0.425) * (1 - smoothstep(t, 0.495, 0.736))
      : volley
        ? 0.28 * smoothstep(t, 0.102, 0.198) * (1 - smoothstep(t, 0.21, 0.38))
        : 0;
    const land = serve
      ? smoothstep(t, 0.151, 0.313) * (1 - smoothstep(t, 0.36, 0.701))
      : smash
        ? smoothstep(t, 0.244, 0.406) * (1 - smoothstep(t, 0.423, 0.655))
        : 0;
    const brace = single ? smoothstep(t, 0.049, 0.255) * (1 - smoothstep(t, 0.518, 0.71)) : 0;
    const plant = single ? 0.218 * brace : volley ? 0.19 * drive : 0;
    const lean = swing ? impact * smoothstep(side * point.x, 0.74, 1.1) : 0;
    const close = 1 - smoothstep(Math.abs(point.x), 0.39, 0.85);
    const turnIn = action === "fh" ? close * smoothstep(t, 0.15, 0.3) * (1 - smoothstep(t, 0.3, 0.46)) : 0;
    const offset = side * (drive * (volley ? 0.163 : single ? 0.06 : 0.102) + lean * 0.125) + settle * 0.026;
    const shift = 0.028 * run * Math.cos((this.cycle - 0.17) * 4 * pi);
    const pelvisY =
      (this.look.lefty ? 0.881 : 0.9) +
      0.009 * breath +
      shift -
      0.064 * run -
      0.078 * load +
      (smash ? 0.339 : 0.25) * extend -
      0.105 * land -
      (this.look.lefty ? 0.092 : 0.062) * drive +
      0.056 * hop -
      0.07 * sink +
      0.036 * this.serving;
    const twist =
      side * (set * (single ? 1.5 : 1.14) - finish * (single ? 0.3 : 1.046)) +
      h * (load * 0.975 - land * 0.754 + this.serving * 0.43);
    this.rotation = damp(this.rotation, dx * run * 1.08, 11, dt);
    const heading = this.rotation * (1 - drive * 0.8);
    const centre = vec(offset, pelvisY, 0.043 * drive + 0.57 * plant + 0.155 * land + 0.154 * extend);
    if (this.initialized) hips.position.add(centre.sub(hips.position).clampLength(0, dt * 5));
    else hips.position.copy(centre);
    hips.rotation.set(0.02, heading * 0.78 + twist * 0.48, -offset * 0.47, "YXZ");
    body.position.copy(hips.position);
    const torso = new THREE.Euler(
      0.234 -
        this.serving * 0.108 +
        0.05 * settle -
        cheer * 0.232 +
        run * 0.133 -
        load * 0.389 -
        extend * 0.228 +
        land * 0.47 +
        0.098 * drive,
      heading * 0.71 + twist + side * turnIn,
      -offset * 1.11 - h * load * 0.342 + h * extend * 0.227 + dx * run * 0.091,
      "YXZ",
    );
    body.quaternion.rotateTowards(new THREE.Quaternion().setFromEuler(torso), this.initialized ? dt * 17 : pi);
    const onTorso = (xx: number, yy: number, zz = 0) =>
      vec(xx, yy, zz).applyQuaternion(body.quaternion).add(body.position);
    head.position.copy(onTorso(0, 0.644, 0.035));
    const focus = this.struck && action && t < strokeTime[action] + 0.128 ? this.hit : ball;
    const look = vec((focus.x - x) * face, focus.y - head.position.y, (focus.z - z) * face);
    this.gaze = damp(this.gaze, clamp(Math.atan2(look.x, Math.max(0.3, look.z)), -1, 1), 12, dt);
    this.pitch = damp(
      this.pitch,
      clamp(-Math.atan2(look.y, Math.max(0.59, Math.hypot(look.x, look.z))), -1.03, 0.51),
      11,
      dt,
    );
    head.rotation.set(
      lerp(this.pitch * (1 - 0.47 * this.serving) + 0.04, this.wonPoint ? -0.26 : 0.43, relax),
      this.gaze * (1 - 0.64 * this.serving) + twist * 0.16,
      -offset * 0.66,
      "YXZ",
    );

    for (let i = 0; i < 2; i++) {
      const s = i * 2 - 1,
        leg = legs[i];
      const phase = (this.cycle + i * 0.5) % 1;
      const step = phase > 0.39 ? smoothstep(phase, 0.39, 1) : 0;
      const spread =
        0.22 +
        brace * 0.078 -
        run * 0.084 +
        drive * (this.look.lefty ? 0.115 : 0.058) +
        0.081 * sink -
        0.065 * this.serving;
      const turn = heading * 0.85 + s * (0.22 - run * 0.135) + twist * 0.34;
      const ankle = this.feet[i];
      const swingHeight = Math.sin(pi * step);
      const heel = s === -h ? brace * finish : 0;
      const base = vec(
        s * spread,
        0,
        s *
          (-h * (0.049 + 0.127 * this.serving + 0.17 * load + 0.21 * land) +
            (back ? h : -h) * plant +
            side * drive * 0.054),
      ).applyAxisAngle(up, heading * 0.81);
      // During stance retain the foot's world position as the root travels
      // over it. Move the unloaded foot past it to the next plant.
      const along = phase <= 0.39 ? stride * (1 - (2 * phase) / 0.39) : stride * (2 * step - 1);
      const target = vec(
        base.x + dx * along * (1 - brace),
        0.084 +
          0.065 * heel +
          (0.052 * Math.min(1, speed) + run * 0.197) * swingHeight * (1 - brace) +
          extend * ((s === h ? 0.32 : 0.216) + (smash ? 0.092 : 0)) +
          hop * 0.057 +
          (s === h ? 0.134 * land : 0),
        base.z + dz * along * (1 - brace),
      );
      if (!this.initialized) ankle.copy(target);
      else {
        ankle.x -= vx * face * dt;
        ankle.z -= vz * face * dt;
        const planted =
          brace < 0.1 && phase <= 0.39 && speed > 0.35 && ankle.distanceToSquared(target) < 0.034;
        if (!planted) ankle.lerp(target, 1 - Math.exp(-dt * (18 + 28 * run)));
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
      leg.shoe.rotation.set(
        Math.max(0.34 * heel, clamp((solved.y - 0.084) * 3.9, 0, 0.95) * (1 - step)),
        turn,
        0,
        "YXZ",
      );
    }

    // Hand targets are in the player's frame, facing +Z. The grip and the
    // hoop follow separate tracks to retain wrist lag on the forward swing.
    const ready = vec(h * 0.206, pelvisY + 0.166, 0.507).lerp(vec(h * 0.34, 0.944, 0.306), this.serving);
    const balance = vec(-h * 0.034, pelvisY + 0.237, 0.562).lerp(
      vec(-h * 0.158, 0.979 - 0.086 * settle, 0.49),
      this.serving,
    );
    const neutral = vec(-h * 0.36, 0.601, 0.693).lerp(
      vec(-h * 0.69, -0.36 - 0.116 * settle, 0.63),
      this.serving,
    );
    const active = volley
      ? smoothstep(t, 0, 0.053) * (1 - smoothstep(t, 0.185, 0.392))
      : swing || serve || smash
        ? smoothstep(t, 0.003, 0.12) * (1 - smoothstep(t, 0.464, 0.72))
        : toss
          ? 1
          : 0;
    const pump = run * (1 - active);
    ready.lerp(onTorso(h * 0.352, 0.174 + pulse * 0.084, 0.261 - 0.153 * pulse), pump);
    balance.lerp(onTorso(-h * 0.325, 0.192 - pulse * 0.09, 0.257 + 0.157 * pulse), pump);
    neutral.lerp(vec(h * 0.42, 0.34 - 0.26 * pulse, 0.83).applyQuaternion(body.quaternion), pump);
    const grip = ready.clone(),
      axis = neutral.clone(),
      free = balance.clone();

    if (swing || volley || smash) {
      const start: Key = [0, ready.x, ready.y, ready.z];
      const end: Key = [0.725, ready.x, ready.y, ready.z];
      const rest: Key = [0, neutral.x, neutral.y, neutral.z];
      const reset: Key = [0.725, neutral.x, neutral.y, neutral.z];
      if (!this.struck) {
        point.x = clamp(point.x, -1.35, 1.35);
        point.y = clamp(point.y, smash ? 1.85 : 0.42, smash ? 2.73 : 1.75);
        point.z = clamp(point.z, -0.1, smash ? 0.32 : volley ? 0.62 : 0.48);
      }
      const tilt = 0.05 + (0.45 + close * 0.86) * smoothstep(point.y, 0.94, 1.41);
      const faceAtHit = smash
        ? vec(h * 0.14, 0.955, 0.223)
        : volley
          ? vec(side * 0.79, 0.609, 0.085)
          : vec(side * Math.cos(tilt), Math.sin(tilt), 0.11);
      faceAtHit.normalize();
      const ray = point.clone().sub(onTorso(h * 0.189, 0.431));
      const stretch = ray.clone().addScaledVector(faceAtHit, -gripToCentre).length();
      faceAtHit.lerp(ray.normalize(), smoothstep(stretch, 0.5, 0.82)).normalize();
      const depth = Math.max(-0.78, (point.z - (back ? 0.39 : 0.28 - turnIn * 0.22)) / gripToCentre);
      if (!smash && faceAtHit.z > depth) {
        faceAtHit.setZ(0).setLength(Math.sqrt(1 - depth * depth)).setZ(depth);
      }
      const wrist = point.clone().addScaledVector(faceAtHit, -gripToCentre);
      const gripKey: Key = [strike, wrist.x, wrist.y, wrist.z];
      const faceKey: Key = [strike, faceAtHit.x, faceAtHit.y, faceAtHit.z];
      let reach: THREE.Vector3, aim: THREE.Vector3;
      if (smash) {
        reach = curve(t, [
          start,
          [0.078, h * 0.55, 1.62, -0.12],
          [0.16, h * 0.29, 1.76, -0.2],
          gripKey,
          [0.304, -h * 0.154, 1.46, 0.82],
          [0.44, -h * 0.39, 0.905, 0.385],
          end,
        ]);
        aim = curve(t, [
          rest,
          [0.084, h * 0.47, 0.462, -0.78],
          [0.156, h * 0.79, -0.26, -0.61],
          faceKey,
          [0.289, -h * 0.24, 0.21, 0.94],
          [0.41, -h * 0.5, -0.84, 0.184],
          reset,
        ]);
        free.copy(
          curve(t, [
            [0, balance.x, balance.y, balance.z],
            [0.105, -h * 0.25, 1.895, 0.351],
            [0.226, -h * 0.326, 1.348, 0.277],
            [0.382, -h * 0.29, 1.062, 0.015],
            [0.72, balance.x, balance.y, balance.z],
          ]),
        );
      } else if (volley) {
        reach = curve(t, [
          start,
          [0.071, side * 0.393, 1.226, 0.299],
          gripKey,
          [0.202, side * 0.302, 1.079, 0.666],
          [0.394, ready.x, ready.y, ready.z],
        ]);
        aim = curve(t, [
          rest,
          [0.06, side * 0.65, 0.718, -0.183],
          faceKey,
          [0.219, side * 0.44, 0.672, 0.572],
          [0.394, neutral.x, neutral.y, neutral.z],
        ]);
        free.lerp(
          onTorso(-h * 0.51, 0.35, back ? -0.1 : 0.16),
          smoothstep(t, 0, 0.141) * (1 - smoothstep(t, 0.172, 0.39)),
        );
      } else if (single) {
        reach = slice
          ? curve(t, [
              start,
              [0.15, side * 0.4, 1.46, 0.15],
              [0.228, side * 0.45, 1.33, 0.1],
              gripKey,
              [0.4, side * 0.04, 0.97, 0.8],
              [0.5, -side * 0.24, 1.06, 0.7],
              end,
            ])
          : curve(t, [
          start,
          [0.136, side * 0.478, 1.311, 0.291],
          [0.224, side * 0.354, 0.773, 0.181],
          gripKey,
          [0.387, -side * 0.345, 1.402, 0.589],
          [0.492, -side * 0.695, 1.768, 0.068],
          [0.553, -side * 0.602, 1.675, -0.051],
          end,
        ]);
        aim = slice
          ? curve(t, [
              rest,
              [0.15, side * 0.24, 0.82, -0.52],
              [0.228, side * 0.66, 0.5, -0.56],
              faceKey,
              [0.4, side * 0.28, 0.24, 0.93],
              [0.5, -side * 0.26, 0.34, 0.9],
              reset,
            ])
          : curve(t, [
          rest,
          [0.13, side * 0.35, 0.78, -0.53],
          [0.226, side * 0.873, -0.475, -0.396],
          faceKey,
          [0.384, -side * 0.21, 0.531, 0.83],
          [0.485, -side * 0.85, 0.516, 0.11],
          [0.561, -side * 0.812, 0.304, -0.32],
          reset,
        ]);
        // The free arm stays behind and opens the chest, as the wing of a bird.
        free.copy(
          curve(t, [
            [0.15, side * 0.5, 1.24, 0.12],
            [0.3, side * 0.62, 1.05, -0.36],
            [0.44, side * 0.6, 1.0, -0.47],
            [0.6, side * 0.52, 0.98, -0.12],
            [0.725, balance.x, balance.y, balance.z],
          ]),
        );
      } else {
        reach = curve(t, [
          start,
          [0.14, side * 0.531, 1.227, two ? 0.158 : -0.182],
          [0.231, side * 0.486, 0.793, 0.066],
          gripKey,
          ...((this.lasso
            ? [
                [0.375, side * 0.3, 1.5, 0.6],
                [0.45, side * 0.2, 1.88, 0.26],
                [0.53, side * 0.36, 1.86, -0.08],
                [0.61, side * 0.46, 1.42, 0.12],
              ]
            : [
                [0.405, -side * 0.084, 1.317, 0.626],
                [0.508, -side * 0.476, 1.529, 0.305],
              ]) as Key[]),
          end,
        ]);
        aim = curve(t, [
          rest,
          [0.145, side * 0.61, 0.67, -0.79],
          [0.215, side * 0.687, -0.537, -0.854],
          faceKey,
          ...((this.lasso
            ? [
                [0.375, side * 0.1, 0.94, 0.4],
                [0.45, -side * 0.62, 0.62, -0.42],
                [0.53, -side * 0.3, -0.18, -0.93],
                [0.61, side * 0.3, 0.45, -0.75],
              ]
            : [
                [0.373, side * 0.126, 0.708, 0.81],
                [0.496, -side * 0.796, 0.48, -0.642],
              ]) as Key[]),
          reset,
        ]);
        if (!two)
          // Across the body with the turn, then folded in front of the chest.
          free.lerp(
            curve(t, [
              [0, balance.x, balance.y, balance.z],
              [0.15, side * 0.33, 1.36, 0.56],
              [0.215, side * 0.16, 1.37, 0.6],
              [0.31, -side * 0.3, 1.22, 0.47],
              [0.45, -side * 0.37, 1.2, 0.41],
              [0.71, balance.x, balance.y, balance.z],
            ]),
            1 - pump,
          );
      }
      grip.copy(reach);
      axis.copy(aim);
    } else if (toss || serve) {
      const uncoil = toss ? smoothstep(t, 0.016, 0.462) : 1;
      const winding = vec(0.422 * h, 1.445, -0.351);
      const release = vec(-0.197 * h, 1.94, 0.227);
      const backswing = vec(0.031 * h, 0.504, -0.966);
      if (toss) {
        grip.lerp(winding, uncoil);
        grip.x += h * 0.2 * Math.sin(uncoil * pi);
        axis.lerp(backswing, uncoil);
        free.copy(
          curve(t, [
            [0, balance.x, balance.y, balance.z],
            [0.112, -h * 0.18, 1.04, 0.6],
            [0.3, -h * 0.08, 1.733, 0.49],
            [0.46, release.x, release.y, release.z],
          ]),
        );
      } else {
        grip.copy(
          curve(t, [
            [0, winding.x, winding.y, winding.z],
            [0.068, h * 0.384, 1.75, -0.254],
            [0.14, h * 0.16, 2.133, 0.296],
            [0.229, -h * 0.17, 1.547, 0.842],
            [0.357, -h * 0.455, 0.911, 0.485],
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
            [0, release.x, release.y, release.z],
            [0.122, -h * 0.48, 1.344, 0.326],
            [0.34, -h * 0.41, 1.033, 0.178],
            [0.735, balance.x, balance.y, balance.z],
          ]),
        );
      }
    }
    axis.normalize();
    if (serve) {
      const hit = smoothstep(t, 0.085, 0.139) * (1 - smoothstep(t, 0.14, 0.202));
      const reach = point
        .clone()
        .sub(onTorso(h * 0.189, 0.431))
        .normalize();
      axis.lerp(reach, hit).normalize();
      grip.lerp(point.clone().addScaledVector(reach, -gripToCentre), hit);
    }
    // Let the racquet fall to the side between points. A short pull of
    // the free arm follows a winner, after the stroke has finished.
    if (relax > 0) {
      const pump = smoothstep(since, 0.56, 0.77);
      free.lerp(vec(-h * 0.294, 0.78 + cheer * (0.945 - pump * 0.344), 0.19 + cheer * 0.217), relax);
      grip.lerp(vec(h * 0.372, 0.848, 0.163), relax);
      axis.lerp(vec(0.246 * h, -0.79, 0.54), relax).normalize();
    }
    const main = h === 1 ? 1 : 0;
    const power = Math.max(impact, active * 0.58);
    const desired = grip.clone();
    this.armMotion[main].update(dt, arms[main], body, h, grip, power, load);
    axis.addScaledVector(desired.sub(grip), impact / gripToCentre).normalize();
    const forearm = down.clone().applyQuaternion(arms[main].lower.quaternion);
    const alignment = forearm.dot(axis);
    const minAlignment = -0.42;
    if (alignment < minAlignment) {
      axis.addScaledVector(forearm, -alignment);
      if (axis.lengthSq() < 1e-8) axis.copy(forward).applyQuaternion(arms[main].lower.quaternion);
      axis.setLength(Math.sqrt(1 - minAlignment ** 2)).addScaledVector(forearm, minAlignment);
    }
    const roll = -0.19 * h + set * 0.54 * h - finish * h * 0.88;
    const open = volley ? 0.09 * side : slice ? -0.4 * side : 0;
    const pose = new THREE.Quaternion().setFromUnitVectors(up, axis);
    pose.multiply(new THREE.Quaternion().setFromAxisAngle(up, lerp(roll, open, impact)));
    racquet.position.copy(grip);
    racquet.quaternion.rotateTowards(pose, this.initialized ? dt * (13 + 24 * power) : pi);

    this.freeHand(dt, free, {
      side,
      two,
      single,
      run: pump,
      cheer,
      relax,
      power,
      load,
      ball: focus,
    });
    this.initialized = true;
  }

  /**
   * The hand without the racquet. It holds the throat of the racquet while the player
   * waits and turns, and the handle in a stroke with two hands. In between it points at
   * the ball, balances the body or lifts the ball, with a different shape for each.
   */
  private freeHand(
    dt: number,
    free: THREE.Vector3,
    now: {
      side: number;
      two: boolean;
      single: boolean;
      run: number;
      cheer: number;
      relax: number;
      power: number;
      load: number;
      ball: THREE.Vector3;
    },
  ) {
    const { racquet, palm, fingers, arms, body } = this.model;
    const { action, age: t, hand: h } = this;
    const { side, two, single } = now;
    const during = (a: number, b: number, c: number, d: number) => smoothstep(t, a, b) * (1 - smoothstep(t, c, d));
    let hold = (1 - smoothstep(now.run, 0.1, 0.45)) * (1 - this.serving) * (1 - now.relax);
    if (two) hold = Math.max(hold, during(0, 0.09, 0.6, 0.74));
    else if (action === "fh") hold *= 1 - during(0.05, 0.115, this.lasso ? 0.64 : 0.44, this.lasso ? 0.74 : 0.52);
    else if (single) hold *= 1 - during(0.15, 0.215, 0.62, 0.74);
    else if (action === "smash") hold *= 1 - during(0, 0.06, 0.56, 0.74);
    else if (action === "toss") hold = 0;
    else if (action === "serveHit") hold *= smoothstep(t, 0.6, 0.74);
    else if (action) hold *= 1 - during(0.03, 0.09, 0.26, 0.4);
    this.hold = this.initialized ? damp(this.hold, hold, 18, dt) : hold;

    // The place on the racquet, and the turn of the hand around it.
    const grab = two ? during(0, 0.15, 0.56, 0.76) : 0;
    const height = lerp(0.25, 0.09, grab);
    const around = lerp(-0.6, pi / 2, grab);
    const shaft = up.clone().applyQuaternion(racquet.quaternion);
    const inward = vec(h * Math.cos(around), 0, Math.sin(around)).applyQuaternion(racquet.quaternion);
    const over = inward.clone().cross(shaft).multiplyScalar(h).lerp(shaft, 0.34).normalize();
    const spot = racquet.position
      .clone()
      .addScaledVector(shaft, height)
      .addScaledVector(inward, -lerp(0.044, 0.03, grab))
      .addScaledVector(over, -0.014);
    free.lerp(spot, this.hold);
    const arm = arms[h > 0 ? 0 : 1];
    this.armMotion[h > 0 ? 0 : 1].update(dt, arm, body, -h, free, now.power, now.load);
    const grasp = smoothstep(this.hold, 0.62, 1);
    if (grasp > 0) ArmMotion.place(arm, free.lerp(spot, grasp));

    const fore = free.clone().sub(arm.lower.position).normalize();
    const along = fore.clone(),
      out = vec(h * 0.85, -0.5, -0.1),
      shape = vec(0.34, 0.26, 0.4);
    const pose = (w: number, fingersTo: THREE.Vector3, palmTo: THREE.Vector3, ...closed: [number, number, number]) => {
      if (w <= 0) return;
      along.lerp(fingersTo.normalize(), w);
      out.lerp(palmTo.normalize(), w);
      shape.lerp(vec(...closed), w);
    };
    // A loose fist on the run.
    pose(now.run, fore.clone(), vec(h, -0.12, 0.05), 0.62, 0.5, 0.65);
    if (action === "fh") {
      pose(during(0.06, 0.13, 0.2, 0.29), fore.clone().add(vec(0, 0.12, 0)), vec(side * 0.15, -0.75, 0.62), -0.24, -0.28, 0.02);
      pose(during(0.2, 0.32, 0.6, 0.74), fore.clone().add(vec(h * 0.1, 0.5, 0)), vec(h * 0.75, -0.1, 0.45), 0.2, 0.08, 0.2);
    } else if (single) {
      pose(during(0.17, 0.27, 0.58, 0.74), fore.clone().add(vec(0, 0.1, 0)), vec(side * 0.25, -0.9, -0.3), -0.1, -0.2, 0.08);
    } else if (action === "fhVolley") {
      pose(during(0.03, 0.1, 0.24, 0.39), vec(-h * 0.25, 0.8, 0.5), vec(h * 0.1, -0.25, 0.95), -0.05, -0.15, 0.1);
    } else if (action === "bhVolley") {
      pose(during(0.03, 0.1, 0.24, 0.39), fore.clone(), vec(side * 0.2, -0.95, -0.1), -0.05, -0.12, 0.1);
    } else if (action === "smash") {
      const aim = now.ball.clone().applyMatrix4(this.root.matrixWorld.clone().invert()).sub(free);
      pose(during(0, 0.07, 0.17, 0.25), aim, vec(h * 0.85, -0.1, 0.35), 0.5, -0.32, 0.45);
      pose(during(0.18, 0.27, 0.56, 0.72), vec(h * 0.9, 0.05, 0.25), vec(h * 0.1, 0, -1), 0.45, 0.4, 0.4);
    } else if (action === "toss") {
      const cradle = 1 - smoothstep(t, 0.28, 0.34);
      pose(1, vec(h * 0.12, 0.95, 0.3), vec(h * 0.4, 0.35, -0.75), -0.26, -0.28, 0.05);
      pose(cradle, vec(h * 0.12, 0.06 + smoothstep(t, 0.1, 0.3) * 0.35, 1), vec(0, 1, -0.12), 0.3, 0.22, 0.5);
    } else if (action === "serveHit") {
      pose(1 - smoothstep(t, 0.03, 0.12), vec(h * 0.12, 0.95, 0.3), vec(h * 0.4, 0.35, -0.75), -0.1, -0.12, 0.1);
      pose(during(0.04, 0.14, 0.56, 0.72), vec(h * 0.9, 0.12, 0.2), vec(h * 0.12, -0.1, -1), 0.45, 0.4, 0.45);
    }
    pose(this.serving * (action === "toss" ? 0 : 1), vec(h * 0.12, 0.04, 1), vec(0, 1, -0.05), 0.3, 0.22, 0.5);
    // A fist for a won point. Open fingers that hang down for a lost one.
    pose(now.relax, fore.clone(), vec(h * 0.9, -0.1, -0.2), 0.3, 0.22, 0.35);
    pose(now.cheer, vec(h * 0.1, 1, 0.15), vec(h * 0.35, 0, -0.95), 0.72, 0.72, 2);
    // The wrist does not bend more than a real one.
    along.normalize();
    const turned = along.angleTo(fore);
    if (turned > 1) along.lerp(fore, 1 - 1 / turned).normalize();
    pose(this.hold, over, inward, two ? lerp(0.5, 0.86, grab) : 0.5, two ? lerp(0.42, 0.78, grab) : 0.42, lerp(0.5, 0.8, grab));

    along.normalize();
    out.addScaledVector(along, -out.dot(along));
    if (out.lengthSq() < 1e-6) out.copy(up).addScaledVector(along, -up.dot(along));
    out.normalize();
    const turn = new THREE.Quaternion().setFromRotationMatrix(
      new THREE.Matrix4().makeBasis(out.clone().cross(along), out, along),
    );
    palm.position.copy(free);
    palm.quaternion.rotateTowards(turn, this.initialized ? dt * lerp(19, 36, this.hold ** 2) : pi);
    fingers.quaternion.copy(palm.quaternion);
    if (this.initialized) fingers.position.lerp(shape, 1 - Math.exp(-dt * 34));
    else fingers.position.copy(shape);
    this.offHand.set(0, 0.055, 0.02).applyQuaternion(palm.quaternion).add(free);
  }
}

export function createPlayers() {
  return { player: new PlayerRig(true), rival: new PlayerRig(false) };
}
