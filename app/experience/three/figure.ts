import * as THREE from "three";
import { fetchGzip } from "../waves";
import type { Model } from "./athlete";
import { MOVING_SHADOW, ROUGH_SHADOW, filmed, lit } from "./light";
import { BLURRED } from "./motion";
import type { PlayerRig } from "./players";
import { noiseField } from "./turf";

type V3 = [number, number, number];
type PartName = "skin" | "cloth" | "shoe" | "hair" | "eye";
type Person = {
  lefty: boolean;
  parts: Record<PartName, [vertices: number, indices: number]>;
  joints: Record<string, V3>;
  grip: Record<"wrist" | "axis" | "centre" | "along" | "palm", V3>;
  palm: Record<"wrist" | "along" | "across" | "palm" | "knuckle", V3>;
};
type Cast = {
  bones: string[];
  people: { person: Person; parts: Record<PartName, THREE.BufferGeometry> }[];
};

/** Read the file that tools/athletes writes. See `planes` in ship.py. */
export function readCast(buffer: ArrayBuffer): Cast {
  const bytes = new Uint8Array(buffer);
  const size = new DataView(buffer).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + size))) as {
    bones: string[];
    people: Person[];
  };
  let at = 4 + size;
  // Neighbour differences, one byte plane after another, one component at a time.
  const planes = (count: number, items: number, wide: number) => {
    const total = count * items;
    const out = new Int32Array(total);
    for (let c = 0, k = 0; c < items; c++) {
      let value = 0;
      for (let i = 0; i < count; i++, k++) {
        const z = wide === 2 ? bytes[at + k] | (bytes[at + total + k] << 8) : bytes[at + k];
        value += z & 1 ? -(z + 1) / 2 : z / 2;
        out[i * items + c] = value;
      }
    }
    at += total * wide;
    return out;
  };
  const people = head.people.map((person) => {
    const parts = {} as Record<PartName, THREE.BufferGeometry>;
    for (const name of Object.keys(person.parts) as PartName[]) {
      const [n, m] = person.parts[name];
      const g = new THREE.BufferGeometry();
      const real = (items: number, scale: number) =>
        new THREE.BufferAttribute(Float32Array.from(planes(n, items, 2), (v) => v * scale), items);
      const small = (items: number, wide: number, normal: boolean) =>
        new THREE.BufferAttribute(Uint8Array.from(planes(n, items, wide), (v) => v & 255), items, normal);
      g.setAttribute("position", real(3, 1 / 16384));
      g.setAttribute("normal", real(3, 1 / 1023));
      g.setAttribute("skinIndex", small(4, 1, false));
      g.setAttribute("skinWeight", small(4, 2, true));
      g.setAttribute("extra", small(4, 2, true));
      if (name !== "cloth") g.setAttribute("uv", real(2, 1 / 8192));
      if (name === "hair") g.setAttribute("strand", real(3, 1 / 127));
      const index = new Uint16Array(m);
      let high = 0;
      for (let i = 0; i < m; i++) {
        const v = high - (bytes[at + i] | (bytes[at + m + i] << 8) | (bytes[at + 2 * m + i] << 16));
        index[i] = v;
        if (v === high) high++;
      }
      at += m * 3;
      g.setIndex(new THREE.BufferAttribute(index, 1));
      parts[name] = g;
    }
    return { person, parts };
  });
  return { bones: head.bones, people };
}

const vec = (v?: V3) => (v ? new THREE.Vector3(...v) : new THREE.Vector3());
const basis = new THREE.Matrix4();
const bx = new THREE.Vector3(),
  by = new THREE.Vector3(),
  bz = new THREE.Vector3();
/** A frame with X along `along` and Y as near as possible to `side`. */
function frame(out: THREE.Quaternion, along: THREE.Vector3, side: THREE.Vector3) {
  bx.copy(along).normalize();
  by.copy(side).addScaledVector(bx, -side.dot(bx));
  if (by.lengthSq() < 1e-8) by.set(bx.y, bx.z, bx.x).addScaledVector(bx, -bx.dot(by));
  by.normalize();
  return out.setFromRotationMatrix(basis.makeBasis(bx, by, bz.crossVectors(bx, by)));
}

const one = new THREE.Vector3(1, 1, 1);
const Y = new THREE.Vector3(0, 1, 0),
  Z = new THREE.Vector3(0, 0, 1);
const { smoothstep, clamp, damp } = THREE.MathUtils;

/** Turns the pose of the rig into the pose of a human skeleton. */
class Pose {
  readonly skeleton: THREE.Skeleton;
  /** Lag of loose cloth: shift in X, Y and Z, then a turn around the spine. */
  readonly sway = new THREE.Vector4();
  private readonly bones: Record<string, THREE.Bone> = {};
  private readonly rest: Record<string, THREE.Vector3> = {};
  private readonly q: Record<string, THREE.Quaternion> = {};
  private readonly sides;
  private readonly tailRest: THREE.Vector3;
  private readonly tip = new THREE.Vector3();
  private readonly tipBefore = new THREE.Vector3();
  private readonly drift = new THREE.Vector4();
  private readonly before = new THREE.Vector4();
  private started = false;
  private readonly ring: THREE.DataTexture[];
  private turn = 0;

  constructor(
    names: string[],
    private readonly person: Person,
    private readonly sole: number,
  ) {
    const list = names.map((name) => {
      const bone = new THREE.Bone();
      bone.matrixAutoUpdate = bone.matrixWorldAutoUpdate = false;
      this.bones[name] = bone;
      this.q[name] = new THREE.Quaternion();
      return bone;
    });
    this.skeleton = new THREE.Skeleton(
      list,
      list.map(() => new THREE.Matrix4()),
    );
    // Several passes draw the bodies in one frame. Send the bones once, to a texture
    // that the last two frames do not use, so the graphics card never waits.
    this.skeleton.computeBoneTexture();
    const first = this.skeleton.boneTexture!;
    const { width, height } = first.image;
    this.ring = [first, ...[1, 2].map(() => {
      const t = new THREE.DataTexture(new Float32Array(width * height * 4), width, height, THREE.RGBAFormat, THREE.FloatType);
      t.needsUpdate = true;
      return t;
    })];
    this.skeleton.update = () => {};
    for (const [name, v] of Object.entries(person.joints)) this.rest[name] = vec(v);
    this.tailRest = new THREE.Vector3(0, -1, -0.28).normalize();
    this.sides = (["R", "L"] as const).map((s, i) => {
      const r = this.rest;
      const sign = i * 2 - 1;
      const holds = person.lefty === (s === "L");
      const limb = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, pole?: THREE.Vector3) => {
        const first = b.clone().sub(a),
          second = c.clone().sub(b);
        const axis = c.clone().sub(a).normalize();
        const side = pole ?? first.clone().addScaledVector(axis, -first.dot(axis)).normalize();
        return {
          a: first.length(),
          b: second.length(),
          first,
          upper: frame(new THREE.Quaternion(), first, side).invert(),
          lower: frame(new THREE.Quaternion(), second, side).invert(),
          side: new THREE.Vector3(),
        };
      };
      const arm = limb(r["upper" + s], r["fore" + s], r["hand" + s]);
      const step = r["toe" + s].clone().sub(r["foot" + s]).setY(0).normalize();
      const leg = limb(r["thigh" + s], r["shin" + s], r["foot" + s], Z.clone().lerp(step, 0.5).normalize());
      const hold = holds ? person.grip : null;
      const free = person.palm;
      const wrist = r["hand" + s];
      const anchor = vec(hold ? hold.centre : free.knuckle);
      const toWrist = wrist.clone().sub(anchor);
      const hand = hold
        ? frame(new THREE.Quaternion(), vec(hold.axis), toWrist)
        : frame(new THREE.Quaternion(), vec(free.along), vec(free.palm));
      // The side of the forearm, as the hand sees it.
      arm.side.set(0, 1, 0).applyQuaternion(arm.lower.clone().invert());
      return {
        s,
        sign,
        holds,
        arm,
        leg,
        wrist,
        toWrist,
        hand: hand.invert(),
        // The fingers close around the first line. The thumb closes over them around the
        // second one, and lies down beside a flat hand around the third one.
        close: vec(free.along).cross(vec(free.palm)).normalize(),
        fold: vec(free.palm).cross(vec(free.along)).normalize(),
        spread: vec(free.palm).cross(vec(free.across)).normalize(),
        yaw: Math.atan2(step.x, step.z),
        turn: 0,
      };
    });
  }

  private readonly joint: Record<string, THREE.Vector3> = {};
  private readonly turnBack = new THREE.Matrix4();
  /** Put the rest joint `from` of a bone at `at`. */
  private set(name: string, at: THREE.Vector3, from: THREE.Vector3) {
    const { matrixWorld } = this.bones[name];
    matrixWorld.compose(at, this.q[name], one);
    matrixWorld.multiply(this.turnBack.makeTranslation(-from.x, -from.y, -from.z));
  }
  private point(name: string, rest: THREE.Vector3, out = new THREE.Vector3()) {
    return out.copy(rest).applyMatrix4(this.bones[name].matrixWorld);
  }

  update(model: Model, root: THREE.Object3D, dt: number) {
    const { q, rest } = this;
    const a = new THREE.Vector3(),
      b = new THREE.Vector3(),
      c = new THREE.Vector3(),
      t = new THREE.Quaternion(),
      u = new THREE.Quaternion();
    // Spine. The turn between hips and shoulders runs through the waist.
    q.pelvis.copy(model.hips.quaternion);
    this.set("pelvis", model.hips.position, rest.pelvis);
    q.waist.copy(q.pelvis).slerp(model.body.quaternion, 0.5);
    this.set("waist", this.point("pelvis", rest.waist, a), rest.waist);
    q.chest.copy(model.body.quaternion);
    this.set("chest", this.point("waist", rest.chest, a), rest.chest);
    q.neck.copy(q.chest).slerp(model.head.quaternion, 0.45);
    this.set("neck", this.point("chest", rest.neck, a), rest.neck);
    q.head.copy(model.head.quaternion);
    this.set("head", this.point("neck", rest.head, a), rest.head);

    this.sides.forEach((side, i) => {
      const { s, sign, arm, leg } = side;
      // Hand first, then the arm that reaches it.
      const part = model.arms[i];
      const hand = q["hand" + s];
      const anchor = a;
      if (side.holds) {
        anchor.copy(model.racquet.position);
        const along = Y.clone().applyQuaternion(model.racquet.quaternion);
        // The wrist stays on the side of the elbow.
        b.copy(part.lower.position).sub(anchor);
        b.addScaledVector(along, -b.dot(along)).applyQuaternion(t.copy(model.racquet.quaternion).invert());
        const clear = smoothstep(b.length(), 0.03, 0.14);
        const goal = Math.atan2(b.z, b.x);
        const gap = Math.atan2(Math.sin(goal - side.turn), Math.cos(goal - side.turn));
        side.turn += this.started ? gap * (1 - Math.exp(-dt * 26 * clear)) : gap;
        c.set(Math.cos(side.turn), 0, Math.sin(side.turn)).applyQuaternion(model.racquet.quaternion);
        hand.copy(frame(t, along, c)).multiply(side.hand);
      } else {
        b.set(0, 0, 0.02).applyQuaternion(model.palm.quaternion);
        anchor.copy(model.palm.position).add(b);
        b.copy(Z).applyQuaternion(model.palm.quaternion);
        c.copy(Y).applyQuaternion(model.palm.quaternion);
        hand.copy(frame(t, b, c)).multiply(side.hand);
      }
      const wrist = b.copy(side.toWrist).applyQuaternion(hand).add(anchor).clone();

      // The shoulder rises and turns with the arm.
      const local = a
        .copy(part.lower.position)
        .sub(this.point("chest", rest["upper" + s], c))
        .applyQuaternion(t.copy(q.chest).invert())
        .normalize();
      const lift = 0.44 * smoothstep(local.y, -0.35, 0.95) - 0.05;
      const forward = 0.34 * smoothstep(local.z - sign * local.x * 0.4, -0.1, 1.1) - 0.2 * smoothstep(-local.z, 0.2, 0.9);
      q["clavicle" + s]
        .copy(q.chest)
        .multiply(t.setFromAxisAngle(Y, -sign * forward))
        .multiply(u.setFromAxisAngle(Z, sign * lift));
      this.set("clavicle" + s, this.point("chest", rest["clavicle" + s], a), rest["clavicle" + s]);
      const shoulder = this.point("clavicle" + s, rest["upper" + s], new THREE.Vector3());
      this.bend(arm, shoulder, wrist, part.lower.position, a);
      const elbow = a.clone();
      const pole = c.copy(this.pole).clone();
      const upper = q["upper1" + s].copy(frame(t, b.subVectors(elbow, shoulder), pole)).multiply(arm.upper);
      // The top of the arm follows the shoulder, the bottom follows the elbow.
      const swing = q["upper0" + s].copy(q["clavicle" + s]);
      a.copy(arm.first).applyQuaternion(swing).normalize();
      swing.premultiply(t.setFromUnitVectors(a, b.normalize())).slerp(upper, 0.42);
      this.set("upper0" + s, shoulder, rest["upper" + s]);
      this.set("upper1" + s, shoulder, rest["upper" + s]);
      const fore = q["fore0" + s].copy(frame(t, b.subVectors(wrist, elbow), pole)).multiply(arm.lower);
      c.copy(arm.side).applyQuaternion(hand);
      q["fore1" + s].copy(frame(t, b, c)).multiply(arm.lower).slerp(fore, 0.36);
      this.set("fore0" + s, elbow, rest["fore" + s]);
      this.set("fore1" + s, elbow, rest["fore" + s]);
      this.set("hand" + s, wrist, rest["hand" + s]);
      // The racquet hand keeps the shape of its grip.
      for (const k of [0, 1]) this.bones["finger" + k + s].matrixWorld.copy(this.bones["hand" + s].matrixWorld);
      if (!side.holds) {
        const bent = (name: string, parent: string, axis: THREE.Vector3, angle: number) => {
          q[name].copy(q[parent]).multiply(t.setFromAxisAngle(axis, angle));
          this.set(name, this.point(parent, rest[name], a), rest[name]);
        };
        const { x: fist, y: index, z: thumb } = model.fingers.position;
        [1.15, 1.4, 0.9].forEach((most, k) => {
          bent("finger" + k, k ? "finger" + (k - 1) : "hand" + s, side.close, most * fist);
          bent("index" + k, k ? "index" + (k - 1) : "hand" + s, side.close, most * index);
        });
        // Up to 1 the thumb closes around a handle. From 1 to 2 it goes over the fingers of a fist.
        const over = clamp(thumb - 1, 0, 1);
        const grip = clamp(thumb - 0.4, 0, 0.6) * (1 - over),
          flat = Math.max(0, 0.4 - thumb);
        if (over) {
          const across = (x: number, y: number) => c.copy(side.spread).multiplyScalar(x).addScaledVector(side.close, y);
          across(-0.4 * over, -0.3 * over - grip * 0.8);
          bent("thumb0", "hand" + s, c.clone().normalize(), c.length());
          across(-1.2 * over, -0.2 * over - grip * 1.9);
          bent("thumb1", "thumb0", c.clone().normalize(), c.length());
        } else {
          bent("thumb0", "hand" + s, flat ? side.spread : side.fold, flat ? flat * 2 : grip * 0.8);
          bent("thumb1", "thumb0", side.fold, grip * 1.9);
        }
      }

      // Leg, from the hip to the shoe.
      const { shoe, shin } = model.legs[i];
      const foot = rest["foot" + s];
      const ankle = b
        .set(0, foot.y - this.sole - 0.084, 0)
        .applyQuaternion(shoe.quaternion)
        .add(shoe.position)
        .clone();
      q["foot" + s].copy(shoe.quaternion).multiply(t.setFromAxisAngle(Y, -side.yaw));
      const hip = this.point("pelvis", rest["thigh" + s], new THREE.Vector3());
      this.bend(leg, hip, ankle, shin.position, a);
      const knee = a.clone();
      const front = c.copy(this.pole).clone();
      const thigh = q["thigh1" + s].copy(frame(t, b.subVectors(knee, hip), front)).multiply(leg.upper);
      const top = q["thigh0" + s].copy(q.pelvis);
      a.copy(leg.first).applyQuaternion(top).normalize();
      top.premultiply(t.setFromUnitVectors(a, b.normalize())).slerp(thigh, 0.45);
      this.set("thigh0" + s, hip, rest["thigh" + s]);
      this.set("thigh1" + s, hip, rest["thigh" + s]);
      q["shin" + s].copy(frame(t, b.subVectors(ankle, knee), front)).multiply(leg.lower);
      this.set("shin" + s, knee, rest["shin" + s]);
      this.set("foot" + s, ankle, foot);
      // The toes stay flat while the heel is up.
      const pitch = shoe.rotation.x * (1 - smoothstep(shoe.position.y, 0.16, 0.36));
      a.set(Math.cos(side.yaw), 0, -Math.sin(side.yaw));
      q["toe" + s].copy(q["foot" + s]).multiply(t.setFromAxisAngle(a, -pitch * 0.85));
      this.set("toe" + s, this.point("foot" + s, rest["toe" + s], a), rest["toe" + s]);
    });
    this.loose(root, dt);
    this.started = true;
    this.turn = (this.turn + 1) % this.ring.length;
    const next = this.ring[this.turn];
    const data = next.image.data as unknown as Float32Array;
    this.skeleton.bones.forEach((bone, i) => bone.matrixWorld.toArray(data, i * 16));
    next.needsUpdate = true;
    this.skeleton.boneTexture = next;
  }

  dispose() {
    this.ring.forEach((t) => t.dispose());
  }

  private readonly pole = new THREE.Vector3();
  /** Two-bone reach. `towards` is the side of the elbow or knee. Moves `end` if it is out of reach. */
  private bend(
    limb: { a: number; b: number },
    start: THREE.Vector3,
    end: THREE.Vector3,
    towards: THREE.Vector3,
    out: THREE.Vector3,
  ) {
    const axis = end.clone().sub(start);
    const length = Math.max(axis.length(), Math.abs(limb.a - limb.b) + 0.02);
    axis.normalize();
    // A straight limb gives a little instead of losing its grip.
    const stretch = Math.max(1, length / (limb.a + limb.b - 0.0015));
    const a = limb.a * stretch,
      b = limb.b * stretch;
    const along = (a * a + length * length - b * b) / (2 * length);
    this.pole.copy(towards).sub(start);
    this.pole.addScaledVector(axis, -this.pole.dot(axis));
    if (this.pole.lengthSq() < 1e-7) this.pole.set(-axis.z, 0, axis.x);
    this.pole.normalize();
    out
      .copy(start)
      .addScaledVector(axis, along)
      .addScaledVector(this.pole, Math.sqrt(Math.max(0, a * a - along * along)));
  }

  /** Headband tails, long hair and hems trail behind the body. */
  private loose(root: THREE.Object3D, dt: number) {
    const { q, rest } = this;
    root.updateMatrix();
    const knot = this.point("head", rest.tail);
    const world = knot.clone().applyMatrix4(root.matrix);
    const turn = root.quaternion.clone().multiply(q.head);
    const home = this.tailRest.clone().applyQuaternion(turn);
    const length = 0.13;
    const step = Math.min(dt, 0.034);
    if (!this.started || this.tip.distanceTo(world) > 0.7) {
      this.tip.copy(world).addScaledVector(home, length);
      this.tipBefore.copy(this.tip);
    } else if (step > 0) {
      const next = this.tip.clone().addScaledVector(this.tip.clone().sub(this.tipBefore), Math.exp(-step * 5.5));
      next.y -= 9.81 * step * step;
      next.addScaledVector(world.clone().addScaledVector(home, length).sub(next), 1 - Math.exp(-step * 7));
      const d = next.sub(world).normalize();
      // It does not go through the head.
      const back = Z.clone().applyQuaternion(turn);
      const inside = d.dot(back) + 0.16;
      if (inside > 0) d.addScaledVector(back, -inside).normalize();
      this.tipBefore.copy(this.tip);
      this.tip.copy(world).addScaledVector(d, length);
    }
    const inverse = root.quaternion.clone().invert();
    const direction = this.tip.clone().sub(world).normalize().applyQuaternion(inverse);
    const from = this.tailRest.clone().applyQuaternion(q.head);
    q.tail.setFromUnitVectors(from, direction).multiply(q.head);
    this.set("tail", knot, rest.tail);

    // Cloth is a damped spring behind the hips and the turn of the shoulders.
    const e = q.chest;
    const heading = Math.atan2(2 * (e.x * e.z + e.w * e.y), 1 - 2 * (e.x * e.x + e.y * e.y));
    const hips = this.point("pelvis", rest.pelvis).applyMatrix4(root.matrix);
    const now = [hips.x, hips.y, hips.z, heading];
    if (!this.started || Math.hypot(now[0] - this.before.x, now[2] - this.before.z) > 0.8) this.before.fromArray(now);
    if (step > 0) {
      const speed = now.map((v, i) => (v - this.before.getComponent(i)) / Math.max(dt, 1e-3));
      const move = new THREE.Vector3(speed[0], speed[1], speed[2]).applyQuaternion(inverse);
      [move.x, move.y, move.z, speed[3]].forEach((v, i) => {
        const most = i === 3 ? 0.3 : 0.045;
        const goal = clamp(-v * (i === 3 ? 0.032 : 0.011), -most, most);
        this.drift.setComponent(i, damp(this.drift.getComponent(i), (goal - this.sway.getComponent(i)) * 16, 9, step));
        this.sway.setComponent(i, this.sway.getComponent(i) + this.drift.getComponent(i) * step);
      });
      this.before.fromArray(now);
    }
  }
}

const vertexHead = `
attribute vec4 extra;
varying vec4 vExtra;
varying vec3 vRest, vRestNormal;
uniform vec4 sway;
`;
const vertex = `
vExtra=extra; vRest=position; vRestNormal=normal;
`;
const fragmentHead = `
uniform sampler2D field;
varying vec4 vExtra;
varying vec3 vRest, vRestNormal;
// Height to normal, from screen derivatives.
vec3 raise(vec3 n, vec3 p, float h){
  vec3 dx=dFdx(p), dy=dFdy(p);
  vec3 r1=cross(dy,n), r2=cross(n,dx);
  float det=dot(dx,r1);
  vec3 g=sign(det)*(dFdx(h)*r1+dFdy(h)*r2);
  float steep=length(g)/max(abs(det),1e-9);
  return normalize(n-g/max(abs(det),1e-9)*min(1.,1.1/max(steep,1e-4)));
}
float cloudy(vec2 p){ vec4 a=texture2D(field,p), b=texture2D(field,p*2.17+.31); return a.x*.65+b.y*.35; }
// Soft value noise. Its slope is continuous, so it can shape a surface.
float soft(vec2 p){
  p*=128.; vec2 i=floor(p), f=p-i; f=f*f*f*(f*(f*6.-15.)+10.);
  return texture2D(field,(i+f+.5)/128.).x;
}
`;
/** Fades a detail when one period is near the size of a pixel. */
const fade = `float near=length(vViewPosition);`;

const skinned = (extra: string) => ({ vertexHead: vertexHead + extra, fragmentHead });

function wardrobe(field: THREE.Texture, sway: THREE.Vector4, look: { hair: THREE.Color; cloth: THREE.Color; iris: THREE.Color }) {
  const uniforms = { field: { value: field }, sway: { value: sway } };
  const ambient = "irradiance*=vExtra.x; ";
  const skin = (map: THREE.Texture) =>
    lit(new THREE.MeshPhysicalMaterial({ map, roughness: 0.5, ior: 1.42 }), {
      ...skinned(""),
      uniforms,
      key: "skin",
      range: "play",
      vertex,
      surface: `
        ${fade}
        float pores=texture2D(field,vMapUv*34.).x*.6+texture2D(field,vMapUv*71.).y*.4;
        float damp=cloudy(vMapUv*5.);
        // Short hair under the locks.
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.035,.024,.018),vExtra.y*.92);
        diffuseColor.rgb*=1.+(pores-.5)*.16*smoothstep(9.,2.,near)+(cloudy(vMapUv*1.7)-.5)*vec3(.1,.22,.2);
        diffuseColor.rgb=mix(vec3(dot(diffuseColor.rgb,vec3(.3,.6,.1))),diffuseColor.rgb,.84);`,
      normal: `
        roughnessFactor=mix(.56,.33,smoothstep(.42,.72,damp))+vExtra.y*.3;
        {
          float relief=dot(texture2D(map,vMapUv).rgb,vec3(.5))*.0016+pores*.00022;
          normal=mix(normal,raise(normal,-vViewPosition,relief),smoothstep(7.,1.5,near));
        }`,
      thin: true,
      ambient,
      lamp: `
        vec3 matte=reflectedLight.directDiffuse;
        RE_Direct(ray,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
        // Red light travels further under the skin, so the edge of the shade is warm.
        vec3 reach_=vec3(.24,.115,.07);
        vec3 soft_=saturate((vec3(dot(geometryNormal,ray.direction))+reach_)/(1.+reach_));
        vec3 open_=pow(vec3(open),vec3(.72,.94,1.));
        float fuzz_=pow(1.-saturate(dot(geometryNormal,geometryViewDir)),3.)*saturate(dot(-geometryViewDir,ray.direction)*.5+.6);
        reflectedLight.directDiffuse=matte+power*open_*(soft_*soft_*(3.-2.*soft_)*.5+soft_*.5+fuzz_*.55)*material.diffuseColor*RECIPROCAL_PI;`,
      finish: "outgoingLight-=reflectedLight.indirectSpecular*(1.-vExtra.x)*.8;",
    });
  const cloth = lit(new THREE.MeshStandardMaterial({ color: look.cloth, roughness: 0.86, side: THREE.DoubleSide }), {
    ...skinned(""),
    uniforms,
    key: "cloth",
    range: "play",
    vertex: `${vertex}
      {
        // Loose cloth trails behind the body.
        float loose=extra.w;
        float flap=1.+.35*sin(clock*13.+position.y*21.+position.x*17.);
        float turn=sway.w*loose, c_=cos(turn), s_=sin(turn);
        transformed.xz=mat2(c_,-s_,s_,c_)*transformed.xz;
        // It can swing away from the body, but not into it.
        float away=smoothstep(-.05,.65,dot(normal,normalize(sway.xyz+vec3(0.,1e-5,0.))));
        transformed+=sway.xyz*loose*flap*away*(1.+.6*sin(position.x*30.+position.z*24.));
      }`,
    vertexHead: vertexHead + "uniform float clock;",
    fragmentHead: `${fragmentHead}
      // Loft, thread pattern and height of the cloth.
      vec3 fabric(vec2 thread, float kind, float close_){
        if(kind==2.){ float l=soft(thread*2.6); return vec3(l,0.,l*.0011); }
        // Knitted loops on the shirt, a fine plain weave on the shorts.
        vec2 k=thread*(kind==1.?1500.:900.);
        float weave=kind==1.?sin(k.x)*sin(k.y):sin(k.x+sin(k.y)*.9)*.5+.5*sin(k.y*.5);
        // Folds run mostly down the cloth, and cross at the waist.
        vec2 p=thread+vec2(soft(thread*.11),soft(thread*.11+.4))*.05;
        // Two layers at an angle hide the grid of the noise.
        vec2 q=mat2(.921,-.389,.389,.921)*p, r=mat2(.921,.389,-.389,.921)*p;
        float crumple=(soft(q*vec2(.24,.09))+soft(r*vec2(.21,.08)+.3))*.0035+(soft(q*vec2(.13,.3)+.7)+soft(r*vec2(.11,.27)+.1))*.0017+soft(q*.62+.2)*.0008;
        return vec3(soft(thread*.5),weave,crumple*(kind>=3.?.2:1.)+weave*.00004*close_);
      }`,
    surface: `
      ${fade}
      float kind=floor(vExtra.y*4.25+.5);
      // Look from the front and from the side, then blend, so no seam shows between the two.
      float front_=smoothstep(.32,.68,vRestNormal.z*vRestNormal.z/max(1e-4,dot(vRestNormal.xz,vRestNormal.xz)));
      float close_=smoothstep(3.2,.8,near);
      vec3 pile=mix(fabric(vRest.zy+.37,kind,close_),fabric(vRest.xy,kind,close_),front_);
      diffuseColor.rgb*=1.+(pile.x-.5)*(kind==2.?.16:.05)+pile.y*.05*close_;
      if(kind==4.) diffuseColor.rgb*=mix(.93,.8+.24*vExtra.z,smoothstep(9.,3.,near));
      // A line of stitches near each hem.
      float seam=kind<2.?smoothstep(.055,.0,abs(vExtra.z-.46)):0.;
      diffuseColor.rgb*=1.-seam*.2;`,
    normal: `
      normal=raise(normal,-vViewPosition,pile.z*(kind==2.?smoothstep(6.,1.5,near):1.)-seam*.0006);`,
    thin: true,
    // White cloth lights its own folds, so they stay bright.
    ambient: "irradiance*=vExtra.x/(1.-.78*(1.-vExtra.x));",
    lamp: `
      RE_Direct(ray,geometryPosition,geometryNormal,geometryViewDir,geometryClearcoatNormal,material,reflectedLight);
      // Thin white cloth glows when a lamp is behind it, most of all where it hangs free.
      float back_=saturate(-dot(geometryNormal,ray.direction));
      float veil_=mix(.05,.17,vExtra.w)*back_+.03*pow(1.-saturate(dot(geometryNormal,geometryViewDir)),3.);
      reflectedLight.directDiffuse+=power*veil_*material.diffuseColor*vec3(1.,.96,.9)*vExtra.x*RECIPROCAL_PI;`,
    finish: "outgoingLight-=reflectedLight.indirectSpecular*(1.-vExtra.x*.6);",
  });
  const shoe = lit(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.6 }), {
    ...skinned(""),
    vertexHead: vertexHead + "varying vec2 vShoe;",
    fragmentHead: `${fragmentHead}
      varying vec2 vShoe;
      // Inside of a panel, and a line of stitches a little way in from its edge.
      vec2 panel(float d, float wide){ return vec2(smoothstep(-wide,wide,d),1.-smoothstep(.006,.006+wide*1.5,abs(d-.022))); }`,
    uniforms,
    key: "shoe",
    range: "play",
    vertex: `${vertex} vShoe=uv;`,
    surface: `
      ${fade}
      float kind=floor(vExtra.y*4.+.5), along_=1.-abs(1.-vShoe.x), high_=vShoe.y;
      float relief=0., gloss_=.62, near_=smoothstep(4.,1.,near);
      vec3 shade_=vec3(.74,.745,.73);
      if(kind==0.){
        // Smooth panels at the heel, the laces and the toe lie on a mesh with small holes.
        float wide_=max(fwidth(along_)+fwidth(high_),.004);
        vec2 a=panel(.225-along_-.05*high_,wide_), b=panel(min(high_-.70+.35*smoothstep(.62,.8,along_),.74-along_),wide_);
        vec2 c=panel(.30+.20*smoothstep(.80,.96,along_)-.42*smoothstep(.93,.70,along_)-high_,wide_);
        vec2 d=panel(.055-abs(along_-.40-.20*(high_-.4)-.05*sin(high_*3.1)),wide_)*step(high_,.72);
        float on_=max(max(a.x,b.x),max(c.x,d.x));
        float stitch=max(max(a.y*a.x,b.y*b.x),max(c.y*c.x,d.y*d.x))*(.6+.4*sin((along_+high_*.4)*900.));
        vec2 net=vec2(along_*62.,high_*17.); net.x+=.5*mod(floor(net.y),2.);
        float hole=smoothstep(.36,.22,length(fract(net)-.5))*(1.-on_);
        relief=on_*.0011-stitch*.0004*near_-hole*.0007*near_;
        shade_*=1.-hole*.42*mix(.4,1.,near_)-stitch*.12*near_; shade_=mix(shade_*vec3(.965,.975,.98),shade_,on_);
        gloss_=mix(.85,.46,on_);
      } else if(kind==1.){
        float groove=smoothstep(.02,.0,abs(high_-.36))+smoothstep(.02,.0,abs(high_-.50));
        float tread=smoothstep(.2,.5,abs(fract(along_*46.)-.5))*smoothstep(.60,.72,high_);
        relief=-groove*.0009-tread*.0012; shade_=vec3(.70,.70,.68)*(1.-groove*.28-tread*.25); gloss_=.52;
      } else {
        relief=(kind==2.?sin(vShoe.x*260.+vShoe.y*12.):soft(vRest.xz*3.))*.00022*near_; gloss_=.92;
        shade_*=kind==3.?.9:1.03;
      }
      // Dust and grass stains collect near the ground.
      float low_=(kind==1.?high_*.6+.2:1.-smoothstep(.0,.5,high_))*step(kind,1.5);
      float dirt=smoothstep(.40,.72,soft(vRest.xz*1.3+vRest.y)*.7+soft(vRest.zy*3.7)*.3+low_*.16)*low_;
      shade_=mix(shade_,shade_*vec3(.74,.76,.52),dirt*.55);
      diffuseColor.rgb*=shade_;`,
    normal: `
      roughnessFactor=gloss_;
      normal=raise(normal,-vViewPosition,relief);`,
    ambient: "irradiance*=vExtra.x/(1.-.7*(1.-vExtra.x));",
    finish: "outgoingLight-=reflectedLight.indirectSpecular*(1.-vExtra.x)*.8;",
  });
  const hair = lit(
    new THREE.MeshStandardMaterial({
      color: look.hair,
      roughness: 0.62,
      side: THREE.DoubleSide,
      alphaToCoverage: true,
      // The alpha selects the samples to fill. The picture behind must stay opaque.
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.ZeroFactor,
      blendEquationAlpha: THREE.MaxEquation,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneFactor,
    }),
    {
      vertexHead: vertexHead + "attribute vec3 strand; varying vec3 vStrand; varying vec2 vCard;",
      fragmentHead: fragmentHead + `
        varying vec3 vStrand; varying vec2 vCard;
        float chance(float n){ return fract(sin(n*12.9898)*43758.5453); }`,
      uniforms,
      key: "hair",
      range: "lock",
      vertex: `${vertex}
        vCard=uv;
        #ifdef USE_SKINNING
          vStrand=normalize(normalMatrix*(mat3(skinMatrix)*strand));
        #else
          vStrand=normalize(normalMatrix*strand);
        #endif`,
      surface: `
        float far_=smoothstep(2.8,6.5,length(vViewPosition));
        // Each card is a lock of about a dozen strands that end at different lengths.
        float lane=vCard.x*11.+vExtra.y*37., which=floor(lane), f_=fract(lane);
        float luck=chance(which+vExtra.y*91.), wide_=fwidth(lane);
        float body_=mix(smoothstep(.5,.3,abs(f_-.5)),1.,smoothstep(.2,.6,wide_));
        float end_=.72+.28*luck;
        float edge_=smoothstep(0.,.08,vCard.x)*smoothstep(1.,.92,vCard.x);
        diffuseColor.a=mix(1.,body_,smoothstep(.45,1.,vCard.y))*edge_*smoothstep(end_,end_-.1,vCard.y);
        ${filmed() ? "" : "if(diffuseColor.a<.1) discard;"}
        luck=mix(luck,.5,smoothstep(.35,1.1,wide_));
        diffuseColor.rgb*=mix(.42,1.62,luck)*(.72+.5*vCard.y)*mix(.72,1.,smoothstep(.46,.2,abs(f_-.5))*(1.-smoothstep(.3,.9,wide_))+smoothstep(.3,.9,wide_));`,
      thin: true,
      ambient: "irradiance*=vExtra.x*.9;",
      lamp: `
        {
          vec3 along_=normalize(vStrand+geometryNormal*(luck-.5)*.3);
          vec3 half_=normalize(ray.direction+geometryViewDir);
          float t1=dot(normalize(along_+geometryNormal*.1),half_), t2=dot(normalize(along_-geometryNormal*.16),half_);
          float shine=pow(max(0.,1.-t1*t1),70.), tint_=pow(max(0.,1.-t2*t2),16.);
          float face_=mix(saturate(dot(geometryNormal,ray.direction)*.62+.38),.5,far_*.6);
          float open_=mix(open,1.,.12)*mix(.45,1.,vExtra.x);
          float through=pow(saturate(dot(-geometryViewDir,ray.direction)),5.);
          vec3 base_=material.diffuseColor;
          reflectedLight.directDiffuse+=power*open_*(face_*base_*RECIPROCAL_PI*1.2+mix(tint_,.3,far_)*face_*base_*.55+through*base_*1.1*(1.-far_*.7));
          reflectedLight.directSpecular+=power*open_*mix(shine,.12,far_)*face_*.016;
        }`,
      finish: "outgoingLight-=reflectedLight.indirectSpecular*(1.-vExtra.x*.35*(1.-far_));",
    },
  );
  const eye = (map: THREE.Texture) =>
    lit(new THREE.MeshStandardMaterial({ map, roughness: 0.08 }), {
      vertexHead,
      fragmentHead: fragmentHead + "uniform vec3 iris;",
      uniforms: { ...uniforms, iris: { value: look.iris } },
      key: "eye",
      range: "play",
      vertex,
      surface: `
        float most_=max(diffuseColor.r,max(diffuseColor.g,diffuseColor.b));
        float brown_=smoothstep(.15,.5,(most_-diffuseColor.b)/max(most_,1e-3));
        diffuseColor.rgb=mix(diffuseColor.rgb*.72,iris*dot(diffuseColor.rgb,vec3(.36)),brown_);`,
      ambient: "irradiance*=.62;",
    });
  return { skin, cloth, shoe, hair, eye };
}

const folder = "/static/sets/players/";
const texture = async (loader: THREE.TextureLoader, name: string) => {
  const map = await loader.loadAsync(folder + name + ".webp");
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return map;
};

/** Load both athletes and put them on their rigs. */
export async function dressPlayers(rigs: { player: PlayerRig; rival: PlayerRig }, alive: () => boolean) {
  const loader = new THREE.TextureLoader();
  const [buffer, skinA, skinB, iris] = await Promise.all([
    fetchGzip(folder + "players.mesh.gz"),
    ...["skin-a", "skin-b", "eye"].map((name) => texture(loader, name)),
  ] as const);
  const cast = readCast(buffer as ArrayBuffer);
  const shared = [skinA, skinB, iris] as THREE.Texture[];
  const field = noiseField(128, 311);
  if (!alive()) {
    [...shared, field].forEach((t) => t.dispose());
    return;
  }
  [rigs.player, rigs.rival].forEach((rig, i) => {
    const { person, parts } = cast.people.find((p) => p.person.lefty === rig.look.lefty)!;
    parts.shoe.computeBoundingBox();
    const pose = new Pose(cast.bones, person, parts.shoe.boundingBox!.min.y);
    const { lefty } = rig.look;
    const make = wardrobe(field, pose.sway, {
      hair: new THREE.Color().setRGB(...((lefty ? [0.0075, 0.0062, 0.0055] : [0.0088, 0.0056, 0.0037]) as V3)),
      iris: new THREE.Color().setRGB(...((lefty ? [0.62, 0.25, 0.1] : [0.9, 0.58, 0.32]) as V3)),
      cloth: new THREE.Color().setRGB(...((lefty ? [0.8, 0.8, 0.79] : [0.8, 0.785, 0.75]) as V3)),
    });
    const materials: Record<PartName, THREE.Material> = {
      skin: make.skin(shared[lefty ? 0 : 1]),
      cloth: make.cloth,
      shoe: make.shoe,
      hair: make.hair,
      eye: make.eye(iris as THREE.Texture),
    };
    const meshes = (Object.keys(parts) as PartName[]).map((name) => {
      const mesh = new THREE.SkinnedMesh(parts[name], materials[name]);
      mesh.bindMode = THREE.DetachedBindMode;
      mesh.bind(pose.skeleton, new THREE.Matrix4());
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 1.1, 0), 1.9);
      mesh.layers.enable(BLURRED);
      if (name === "hair") mesh.renderOrder = 2;
      if (name !== "eye") mesh.layers.enable(MOVING_SHADOW);
      if (name !== "eye" && name !== "hair") mesh.layers.enable(ROUGH_SHADOW);
      rig.root.add(mesh);
      return mesh;
    });
    rig.dress({
      fit: (model, root, dt) => pose.update(model, root, dt),
      dispose() {
        for (const mesh of meshes) {
          mesh.removeFromParent();
          mesh.geometry.dispose();
          (mesh.material as THREE.Material).dispose();
        }
        pose.dispose();
        if (i === 0) [...shared, field].forEach((t) => t.dispose());
      },
    });
  });
}
