import * as THREE from "three";
import * as K from "./constants";
import { PlayerRig, type Stroke } from "./players";
import { netHeightAt } from "./stadium";

export type Who = "player" | "rival";
export type Mode = "demo" | "match";
export type Phase = "idle" | "serve" | "toss" | "rally" | "point" | "over";
export type Call = { replay?: boolean; title: string; sub: string; tone: "good" | "bad" | "neutral" };
export type SoundName = "hit" | "serve" | "bounce" | "net" | "applause";

export type GameSnapshot = {
  mode: Mode;
  phase: Phase;
  points: Record<Who, number>;
  games: Record<Who, number>;
  labels: Record<Who, string>;
  serveNo: 1 | 2;
  winner: Who | null;
};

export type GameListener = {
  onState: (s: GameSnapshot) => void;
  onCall: (c: Call | null) => void;
  onSound: (name: SoundName, volume: number, stroke?: Stroke) => void;
};

type Plan = {
  tc: number;
  sx: number;
  sz: number;
  side: Stroke;
  swung: boolean;
  /** How much of the available running time the shot needs. Above 1: out of reach. */
  effort: number;
};

type Actor = {
  id: Who;
  rig: PlayerRig;
  x: number;
  z: number;
  vx: number;
  vz: number;
  face: 1 | -1;
  lefty: boolean;
  cpu: boolean;
  maxSpeed: number;
  err: number;
  goalX: number;
  goalZ: number;
  plan: Plan | null;
  reactAt: number;
  attacking: boolean;
  /** A faster first step, to return a serve. */
  lunge: number;
};

/**
 * How the grass gives the ball back. Topspin jumps up and keeps its pace. Slice stays
 * low and skids. `spin` is the extra gravity that the rotation adds in the air.
 */
const rebound = (spin: number) => ({ up: 0.72 + spin * 0.013, on: 0.74 + Math.abs(spin) * 0.006 });
const REACH = 1.25;
const RUN_LIMIT_X = 7.15;
const g = K.GRAVITY;

const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const gauss = () => {
  let u = 0;
  for (let i = 0; i < 4; i++) u += Math.random();
  return (u - 2) * 1.73;
};
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const other = (w: Who): Who => (w === "player" ? "rival" : "player");
/** The x direction from the body to the backhand. */
const backhand = (a: Actor) => (a.lefty ? -a.face : a.face);
const mph = (v: number) => Math.round(v * 2.237);

export function pointLabels(p: number, c: number): [string, string] {
  if (p >= 3 && c >= 3) {
    if (p === c) return ["40", "40"];
    return p > c ? ["AD", "40"] : ["40", "AD"];
  }
  const base = ["0", "15", "30", "40"];
  return [base[Math.min(p, 3)], base[Math.min(c, 3)]];
}

export class Game {
  paused = false;
  mode: Mode = "demo";
  phase: Phase = "idle";
  points: Record<Who, number> = { player: 0, rival: 0 };
  serveNo: 1 | 2 = 1;
  winner: Who | null = null;
  now = 0;

  ball = {
    p: new THREE.Vector3(0, 1, 12),
    v: new THREE.Vector3(),
    state: "held" as "held" | "toss" | "live" | "dead",
    lastHit: "player" as Who,
    bounces: 0,
    isServe: false,
    touched: false,
  };
  private spin = 0;
  /** Sideways acceleration in the air, from the side spin. */
  private curve = 0;
  private serveSpeed = 0;
  private stroke: Stroke = "fh";
  private lastStroke: Stroke | null = null;
  private contactAt = 0;
  private queuedToss = false;
  marker = { visible: false, x: 0, z: 0 };
  player: Actor;
  rival: Actor;

  private input = { x: 0, y: 0 };
  /** Shots the CPU has hit this point. Long rallies make it miss more. */
  private cpuShots = 0;
  private nextAt = 0;
  private serveReadyAt = 0;
  private tossAt = 0;
  private tossApexAt = 0;
  private tossApexH = 2.72;
  private serveHitAt = 0;
  private serveContactAt = 0;
  private swingBusyUntil = 0;
  private contactFrom = 0;
  private contactTo = 0;
  private keepServeNo = false;

  constructor(
    rigs: { player: PlayerRig; rival: PlayerRig },
    private listener: GameListener,
  ) {
    const actor = (id: Who, rig: PlayerRig, face: 1 | -1): Actor => ({
      id,
      rig,
      x: 0,
      z: -face * 13,
      vx: 0,
      vz: 0,
      face,
      lefty: rig.look.lefty,
      cpu: true,
      maxSpeed: 6.2,
      err: 1,
      goalX: 0,
      goalZ: -face * 13,
      plan: null,
      reactAt: 0,
      attacking: false,
      lunge: 1,
    });
    this.player = actor("player", rigs.player, -1);
    this.rival = actor("rival", rigs.rival, 1);
    this.setMode("demo");
  }

  // ── Public controls ────────────────────────────────────────────────────

  setMode(mode: Mode) {
    this.mode = mode;
    this.paused = false;
    this.keepServeNo = false;
    this.contactTo = this.swingBusyUntil = 0;
    this.points = { player: 0, rival: 0 };
    this.winner = null;
    this.serveNo = 1;
    this.listener.onCall(null);
    this.marker.visible = false;
    if (mode === "demo") {
      this.player.cpu = true;
      // The left-hander gets to more balls and gives fewer points away.
      this.player.maxSpeed = 4.9;
      this.rival.maxSpeed = 4.05;
      this.player.err = 0.72;
      this.rival.err = 1;
      this.startPoint();
    } else {
      // Wait at the baseline until the visitor starts the game.
      this.player.cpu = false;
      this.player.maxSpeed = 6.8;
      this.rival.maxSpeed = 4.1;
      this.rival.err = 1.15;
      this.phase = "idle";
      this.ball.state = "held";
      this.player.plan = this.rival.plan = null;
      this.player.rig.stop();
      this.rival.rig.stop();
      this.placeForServe();
    }
    this.emit();
  }

  startMatch() {
    this.mode = "match";
    this.points = { player: 0, rival: 0 };
    this.winner = null;
    this.serveNo = 1;
    this.listener.onCall(null);
    this.startPoint();
    this.emit();
  }

  /** x: right is positive. y: toward the net is positive. */
  setInput(x: number, y: number) {
    this.input.x = clamp(x, -1, 1);
    this.input.y = clamp(y, -1, 1);
  }

  /** Predicted contact height, including the time taken to swing. */
  get serveTiming() {
    if (this.ball.state !== "toss") return 0;
    const delta = this.tossApexAt - this.now - PlayerRig.contactTime("serveHit");
    return clamp(1 - (0.5 * g * delta * delta) / 1.5, 0, 1);
  }

  /** The single action button: toss, serve, or swing. */
  swing() {
    if (this.paused || this.mode !== "match" || this.player.cpu) return;
    if (this.phase === "serve") {
      this.queuedToss = true;
      if (this.readyToServe()) this.beginToss();
      return;
    }
    if (this.phase === "toss") {
      if (this.ball.state === "toss" && !this.serveContactAt) this.serveHit();
      return;
    }
    if (this.phase !== "rally" || this.now < this.swingBusyUntil) return;
    if (this.ball.lastHit === "player") return;
    const { stroke, time } = this.intercept();
    this.stroke = stroke;
    const volley = stroke === "fhVolley" || stroke === "bhVolley";
    const windup = PlayerRig.contactTime(stroke);
    const hitWindow = volley ? 0.295 : 0.43;
    this.player.rig.play(stroke, windup / clamp(time, windup * 0.53, hitWindow));
    this.contactAt = this.now + clamp(time, windup * 0.53, windup * 1.25);
    this.contactFrom = this.now + (volley ? 0.025 : stroke === "smash" ? 0.066 : 0.054);
    this.contactTo = this.now + hitWindow;
    this.swingBusyUntil = this.now + (volley ? 0.34 : 0.51);
  }

  private readyToServe() {
    const a = this.player;
    return Math.hypot(a.x - a.goalX, a.z - a.goalZ) < 0.34 && a.z > K.HALF_LEN;
  }

  private intercept() {
    const a = this.player,
      b = this.ball;
    const time = clamp((a.z - 0.48 - b.p.z) / Math.max(1, b.v.z - a.vz), 0, 2.5);
    const height = b.p.y + time * (b.v.y - 0.5 * (g + this.spin) * time);
    const dx = b.p.x - a.x + time * (b.v.x - a.vx + 0.5 * this.curve * time);
    const fh = dx <= 0;
    const front = a.z + time * a.vz < K.SERVICE_Z + 1.15;
    const air = b.bounces === 0 && !b.isServe && height > K.BALL_R;
    // One hand goes further and lower than two.
    const defend = dx > 1.12 || (b.bounces === 1 && height < 0.34);
    let stroke: Stroke = fh ? "fh" : defend ? "slice" : "bh";
    if (air && height >= 1.82) stroke = "smash";
    else if (air && front) stroke = fh ? "fhVolley" : "bhVolley";
    return { stroke, time };
  }

  get shotHint() {
    if (this.phase !== "rally" || this.ball.lastHit === "player") return "Swing";
    const { stroke } = this.intercept();
    return stroke === "smash" ? "Smash" : stroke === "fhVolley" || stroke === "bhVolley" ? "Volley" : "Swing";
  }

  snapshot(): GameSnapshot {
    const [m, b] = pointLabels(this.points.player, this.points.rival);
    return {
      mode: this.mode,
      phase: this.phase,
      points: { ...this.points },
      games: { player: this.winner === "player" ? 9 : 8, rival: this.winner === "rival" ? 8 : 7 },
      labels: this.winner ? { player: "", rival: "" } : { player: m, rival: b },
      serveNo: this.serveNo,
      winner: this.winner,
    };
  }

  private emit() {
    this.listener.onState(this.snapshot());
  }

  // ── Point flow ─────────────────────────────────────────────────────────

  private serveSide() {
    const deuce = (this.points.player + this.points.rival) % 2 === 0;
    // Where the server stands, as an x sign.
    return (deuce ? 1 : -1) * -this.player.face;
  }

  private placeForServe() {
    const sx = this.serveSide();
    this.player.goalX = sx * 1.2;
    this.player.goalZ = K.HALF_LEN + 0.65;
    this.rival.goalX = -sx * 3.1;
    this.rival.goalZ = -(K.HALF_LEN + 0.9);
  }

  private startPoint() {
    if (!this.keepServeNo) this.serveNo = 1;
    this.keepServeNo = false;
    this.phase = "serve";
    this.queuedToss = false;
    this.lastStroke = null;
    this.player.attacking = this.rival.attacking = false;
    this.contactTo = this.swingBusyUntil = this.spin = this.curve = 0;
    this.ball.state = "held";
    this.ball.bounces = 0;
    this.player.plan = this.rival.plan = null;
    this.cpuShots = 0;
    this.serveContactAt = 0;
    this.serveHitAt = 0;
    this.marker.visible = false;
    this.placeForServe();
    this.serveReadyAt = this.now + 1.3;
    this.emit();
  }

  private beginToss() {
    this.phase = "toss";
    this.queuedToss = false;
    this.tossAt = this.now;
    this.serveContactAt = 0;
    this.serveHitAt = 0;
    this.player.rig.play("toss");
    this.emit();
  }

  private serveHit() {
    this.player.rig.play("serveHit");
    this.serveContactAt = this.now + PlayerRig.contactTime("serveHit");
  }

  private launch(tx: number, tz: number, T: number, clearNet: boolean, spin = 0, curve = 0) {
    this.spin = spin;
    this.curve = curve;
    const gravity = g + spin;
    const b = this.ball;
    for (let i = 0; i < 56; i++) {
      b.v.set((tx - b.p.x) / T - 0.5 * curve * T, (K.BALL_R - b.p.y + 0.5 * gravity * T * T) / T, (tz - b.p.z) / T);
      if (!clearNet) break;
      const tn = -b.p.z / b.v.z;
      if (tn <= 0 || tn >= T) break;
      const yn = b.p.y + b.v.y * tn - 0.5 * gravity * tn * tn;
      const xn = b.p.x + b.v.x * tn + 0.5 * curve * tn * tn;
      if (yn > netHeightAt(xn) + K.BALL_R + 0.09) break;
      T += 0.015;
    }
  }

  private doServe(a: Actor, q: number, aim: number) {
    const b = this.ball;
    const second = this.serveNo === 2;
    const box = -this.serveSide();
    if (q < 0.1) {
      // A mistimed swing: straight into the net.
      this.launch(box * 1.5, a.face * 0.5, 0.6, false);
    } else {
      const sigma = (0.13 + (1 - q) * 0.95) * (second ? 0.45 : 1);
      // With no aim, the serve goes into the body, on the side of the backhand.
      const body = box * 2.05 + backhand(this.rival) * 0.55;
      const tx = lerp(body, box * 2.05 + Math.sign(aim) * 1.62, Math.abs(aim)) + gauss() * sigma;
      // Three first serves out of four are in, as in the final.
      const out = a.cpu && Math.random() < (second ? 0.03 : 0.25);
      const tz = a.face * (K.SERVICE_Z + (out ? rnd(0.15, 0.8) : gauss() * sigma * 1.1 - 1.0));
      const T = (second ? 0.462 : 0.352) + (1 - q) * 0.21;
      this.launch(tx, tz, T, q > 0.3, second ? 6.4 : 4.2, -backhand(a) * (second ? 3.4 : 5));
    }
    this.serveSpeed = b.v.length();
    b.state = "live";
    a.rig.contact(b.p);
    b.lastHit = a.id;
    b.bounces = 0;
    b.isServe = true;
    b.touched = false;
    this.phase = "rally";
    this.listener.onSound("serve", 0.9);
    this.planFor(a.id === "player" ? this.rival : this.player);
    this.emit();
  }

  /** Two serves out of three go to the backhand, most others into the body. */
  private serveAim() {
    const roll = Math.random();
    return backhand(this.rival) * (roll < 0.66 ? rnd(0.4, 1) : roll < 0.88 ? rnd(-0.2, 0.3) : rnd(-1, -0.6));
  }

  private fault(reason: string) {
    this.ball.state = "dead";
    this.marker.visible = false;
    if (this.serveNo === 1) {
      this.serveNo = 2;
      this.keepServeNo = true;
      this.phase = "point";
      this.nextAt = this.now + 1.9;
      this.listener.onCall({
        title: "FAULT",
        sub: `${reason} · second serve`,
        tone: "neutral",
      });
      this.emit();
    } else {
      this.award(other(this.ball.lastHit), "DOUBLE FAULT");
    }
  }

  private award(who: Who, title: string, close = false) {
    const b = this.ball;
    const replay = title === "WINNER" || title === "ACE";
    if (title === "WINNER" && who === b.lastHit) {
      if (this.lastStroke === "smash") title = "SMASH";
      else if (this.lastStroke === "fhVolley" || this.lastStroke === "bhVolley") title = "VOLLEY WINNER";
      else if (this.lastStroke === "bh" || this.lastStroke === "slice") title = "BACKHAND WINNER";
    }
    b.state = "dead";
    this.marker.visible = false;
    this.points[who]++;
    this.player.plan = this.rival.plan = null;
    const { player, rival } = this.points;
    let sub: string;
    let won: Who | null = null;
    if (player >= 4 && player - rival >= 2) won = "player";
    else if (rival >= 4 && rival - player >= 2) won = "rival";
    if (won) sub = won === "player" ? "Game, set and match" : "Eight games all";
    else if (player >= 3 && rival >= 3) {
      sub = player === rival ? "Deuce" : `Advantage ${player > rival ? "You" : "CPU"}`;
    } else {
      const names = ["Love", "15", "30", "40"];
      sub = player === rival ? `${names[player]} all` : `${names[player]} – ${names[rival]}`;
    }
    if (title === "ACE") sub = `${mph(this.serveSpeed)} mph · ${sub}`;
    if (close && this.mode === "match" && who === "rival") sub = "Hawk-Eye confirms the call";
    this.player.rig.react(who === "player");
    this.rival.rig.react(who === "rival");
    this.winner = won;
    this.phase = "point";
    this.nextAt = this.now + (won ? 3.2 : 2.7);
    const tone = this.mode === "demo" ? "neutral" : who === "player" ? "good" : "bad";
    this.listener.onCall({ title, sub, tone, replay });
    this.listener.onSound("applause", won ? 1 : 0.7);
    this.emit();
  }

  private landingOk(x: number, z: number): { ok: boolean; reason: string } {
    const b = this.ball;
    const targetSide = b.lastHit === "player" ? -1 : 1;
    if (Math.sign(z) !== targetSide) return { ok: false, reason: "NET" };
    const r = K.BALL_R;
    if (b.isServe) {
      const box = -this.serveSide();
      if (Math.abs(z) > K.SERVICE_Z + r) return { ok: false, reason: "Long" };
      if (x * box < -r || Math.abs(x) > K.SINGLES_W + r) return { ok: false, reason: "Wide" };
      return { ok: true, reason: "" };
    }
    if (Math.abs(x) > K.SINGLES_W + r) return { ok: false, reason: "WIDE" };
    if (Math.abs(z) > K.HALF_LEN + r) return { ok: false, reason: "LONG" };
    return { ok: true, reason: "" };
  }

  // ── Prediction and the computer player ─────────────────────────────────

  /**
   * Where the live ball will first bounce, and a good place to meet it.
   * @param atZ the depth at which the receiver wants to make contact
   */
  private predict(atZ?: number) {
    const gravity = g + this.spin;
    const b = this.ball;
    const disc = b.v.y * b.v.y + 2 * gravity * (b.p.y - K.BALL_R);
    if (disc < 0) return null;
    const t = (b.v.y + Math.sqrt(disc)) / gravity;
    let net = false;
    if (b.v.z !== 0) {
      const tn = -b.p.z / b.v.z;
      if (tn > 0 && tn < t) {
        const yn = b.p.y + b.v.y * tn - 0.5 * gravity * tn * tn;
        const xn = b.p.x + b.v.x * tn + 0.5 * this.curve * tn * tn;
        if (Math.abs(xn) < K.NET_POST_X && yn < netHeightAt(xn) + K.BALL_R * 0.6) net = true;
      }
    }
    const bx = b.p.x + b.v.x * t + 0.5 * this.curve * t * t;
    const bz = b.p.z + b.v.z * t;
    const { up, on } = rebound(this.spin);
    const vy = -(b.v.y - gravity * t) * up;
    const vx = (b.v.x + this.curve * t) * on;
    const vz = b.v.z * on;
    // Meet the ball where the receiver stands if it gets there at a playable
    // height. If not, move to it before the second bounce.
    const apex = vy / g;
    let tauMax = Math.max(0.14, apex * 1.7);
    const limit = K.MATCH_Z - 1.3;
    if (Math.abs(vz) > 0.01) tauMax = Math.min(tauMax, Math.max(0.1, (limit - Math.abs(bz)) / Math.abs(vz)));
    let tau = apex * 1.05;
    if (atZ !== undefined && Math.abs(vz) > 0.5) tau = (atZ - bz) / vz;
    tau = clamp(tau, Math.min(0.14, tauMax), tauMax);
    return {
      net,
      t,
      bx,
      bz,
      tc: t + tau,
      cx: bx + vx * tau,
      cy: K.BALL_R + vy * tau - 0.5 * g * tau * tau,
      cz: bz + vz * tau,
    };
  }

  private planFor(a: Actor) {
    a.plan = null;
    a.rig.splitStep();
    let pr = this.predict(a.z + a.face * 0.46);
    const human = !a.cpu;
    if (human) this.marker.visible = false;
    if (!pr || pr.net) return;
    if (Math.sign(pr.bz) !== -a.face) return;
    if (human) {
      this.marker.visible = true;
      this.marker.x = pr.bx;
      this.marker.z = pr.bz;
      return;
    }
    if (!this.landingOk(pr.bx, pr.bz).ok) return;
    const racketSide = -backhand(a);
    const b = this.ball;
    const t = (a.z + 0.52 * a.face - b.p.z) / b.v.z;
    const height = b.p.y + b.v.y * t - 0.5 * (g + this.spin) * t * t;
    const volley = a.attacking && !b.isServe && t > 0.12 && t < pr.t && height < 2.75;
    if (volley) {
      pr.cx = b.p.x + b.v.x * t + 0.5 * this.curve * t * t;
      pr.cz = a.z + 0.52 * a.face;
      pr.tc = t;
    } else {
      a.attacking = false;
      if (!b.isServe && Math.abs(pr.bz) < K.SERVICE_Z) {
        const early = this.predict(pr.bz - a.face * 3.15);
        if (early) pr = early;
      }
    }
    const smash = volley && height >= 1.82;
    const fhX = pr.cx - racketSide * 0.8;
    const bhX = pr.cx + racketSide * 0.65;
    // Both players step around the backhand to hit the forehand, the left-hander more.
    const around = volley || b.isServe ? 0.5 : a.lefty ? 1.35 : 1.05;
    const useFh = Math.abs(fhX - a.x) - around < Math.abs(bhX - a.x);
    const react = this.ball.isServe ? rnd(0.2, 0.29) : rnd(0.16, 0.28);
    const sx = clamp(
      smash ? pr.cx - racketSide * 0.21 : useFh ? fhX : bhX,
      -K.MATCH_X + 2.1,
      K.MATCH_X - 2.1,
    );
    const sz = pr.cz - a.face * 0.46;
    const effort = Math.hypot(sx - a.x, sz - a.z) / (Math.max(0.2, pr.tc - react) * a.maxSpeed);
    a.lunge = b.isServe ? 1.45 : 1;
    // The right-hander chips most returns, and slices the balls that are low or far away.
    // The left-hander only does so to stay in the point.
    const hard = effort > 0.92 || pr.cy < 0.42;
    const slice = Math.random() < (a.lefty ? (hard ? 0.5 : 0.04) : b.isServe ? 0.7 : hard ? 0.8 : 0.3);
    a.plan = {
      tc: this.now + pr.tc,
      sx,
      sz,
      side: smash
        ? "smash"
        : volley
          ? useFh
            ? "fhVolley"
            : "bhVolley"
          : useFh
            ? "fh"
            : slice
              ? "slice"
              : "bh",
      swung: false,
      effort,
    };
    a.reactAt = this.now + react;
  }

  private cpuShot(a: Actor, stretch: number, stroke: Stroke) {
    this.stroke = stroke;
    const b = this.ball;
    const o = a.id === "player" ? this.rival : this.player;
    const vsHuman = !o.cpu;
    if (stroke === "smash" || stroke === "fhVolley" || stroke === "bhVolley") {
      const missed = Math.random() < 0.05 + stretch * 0.16;
      this.launch(
        (o.x > 0 ? -1 : 1) * rnd(1.8, 3.6),
        a.face * (missed ? 0.8 : rnd(6, 10)),
        stroke === "smash" ? 0.5 : 0.68,
        !missed,
      );
      this.struck(a, 0.78);
      return;
    }
    const fh = stroke === "fh";
    const slice = stroke === "slice";
    const returning = b.isServe;
    // A ball that jumps to the shoulder is the hardest one for a backhand with one hand.
    const high = !fh && !a.lefty ? clamp((b.p.y - 1.15) / 0.5, 0, 1) : 0;
    const spin = slice ? -3 : a.lefty ? (fh ? 4.8 : 2.4) : fh ? 2.6 : 1.8;
    const curve = fh ? -backhand(a) * (a.lefty ? 1.6 : 0.7) : 0;
    // The right-hander goes to the net behind a short ball. The left-hander seldom does.
    const short = Math.abs(a.z) < 9.3;

    const forward = o.vz * o.face;
    if (Math.abs(o.z) < 7.2 || (forward > 3.1 && Math.abs(o.z) < 9.9)) {
      const lob = Math.random() < 0.27 + 0.19 * stretch;
      const past = o.x > 0.6 ? -1 : o.x < -0.6 ? 1 : Math.random() < 0.5 ? -1 : 1;
      const tx = lob
        ? clamp(o.x + gauss() * 0.85, -3.1, 3.1)
        : Math.random() < 0.39
          ? rnd(-1.45, 1.45)
          : past * rnd(1.5, 3.75);
      const depth = lob ? rnd(7.1, 10.6) : rnd(7.6, 10.8);
      const distance = Math.abs(a.face * depth - b.p.z);
      const flight = lob ? rnd(1.42, 1.66) : clamp(distance / 20, 0.76, 1.22) + stretch * 0.14;
      this.launch(tx, a.face * depth, flight, true, lob ? 0 : 1.24);
      this.struck(a, lob ? 0.56 : 0.83);
      return;
    }

    // Now and then, go for the lines: the right-hander most of all, with the forehand.
    // Against a visitor, CPU plays with more margin and more loop, which gives time to
    // reach the ball.
    const risk = slice || high > 0.4 ? 0 : a.lefty ? (fh ? 0.42 : 0.24) : fh ? 0.5 : 0.2;
    const bold = Math.random() < risk * (vsHuman ? (returning ? 0 : 0.4) : 1);
    if (!returning && stretch < 0.98 && Math.random() < (short ? (a.lefty ? 0.4 : 0.9) : bold && !a.lefty ? 0.35 : 0))
      a.attacking = true;
    const wide = vsHuman ? (bold ? 3.2 : 2.7) : bold ? 3.85 : 3.45;
    const weak = backhand(o);
    let tx: number;
    const roll = Math.random();
    if (a.lefty)
      // The plan of 2008: the forehand goes to the backhand again and again.
      tx = roll < (fh ? 0.66 : 0.42) ? weak * rnd(1.5, wide) : roll < 0.84 ? rnd(-1.6, 1.6) : -weak * rnd(1.6, wide);
    else if (returning || slice) tx = roll < 0.32 ? weak * rnd(1, wide) : rnd(-2.6, 1) * weak;
    else {
      // Into the open court, across it or from the inside to the outside.
      const open = (o.x >= 0 ? -1 : 1) * rnd(1.6, wide);
      tx = roll < 0.52 ? open : roll < 0.82 ? -Math.sign(b.p.x || 1) * rnd(1.5, wide) : rnd(-2, 2);
    }
    let depth = slice ? rnd(7.2, 10.9) : rnd(7.8, bold ? 11.3 : 10.9) - high * rnd(0.6, 2.8);
    const pace = slice ? rnd(1.28, 1.5) : bold ? rnd(0.82, 0.98) : fh ? rnd(0.98, 1.17) : rnd(1.06, 1.26);
    const T = pace + stretch * 0.17 + high * 0.12 + (vsHuman && !slice ? 0.2 : 0);
    const sigma = (0.55 + stretch + high * 0.35 + (bold ? 0.15 : 0) - (slice ? 0.15 : 0)) * a.err;
    tx += gauss() * sigma * 0.8;
    depth += gauss() * sigma * 1.1;
    // Unforced errors, more as the rally gets long.
    const n = this.cpuShots++;
    const loose = (a.lefty ? 0.02 : 0.055) + high * 0.12 + (bold ? 0.04 : 0) + (returning ? 0.05 : 0) - (slice ? 0.02 : 0);
    const miss = loose + stretch * (a.lefty ? 0.08 : 0.14) + Math.min(0.14, n * 0.012) + (vsHuman ? 0.035 : 0);
    const error = Math.random();
    if (error < miss * 0.5) {
      // Long or wide.
      if (Math.random() < 0.55) depth = rnd(K.HALF_LEN + 0.35, K.HALF_LEN + 1.5);
      else tx = (tx >= 0 ? 1 : -1) * rnd(K.SINGLES_W + 0.3, K.SINGLES_W + 1.1);
      this.launch(tx, a.face * depth, T, true, spin, curve);
    } else if (error < miss) {
      this.launch(tx, a.face * 1.2, 0.75, false);
    } else {
      this.launch(tx, a.face * depth, T, true, spin, curve);
    }
    this.struck(a, slice ? 0.42 : (fh ? 0.74 : 0.66) + (bold ? 0.14 : 0) - stretch * 0.1);
  }

  private humanShot(a: Actor, q: number) {
    const b = this.ball;
    const ix = this.input.x;
    const iy = this.input.y;
    const overhead = this.stroke === "smash";
    const volley = this.stroke === "fhVolley" || this.stroke === "bhVolley";
    if (volley || overhead) {
      const high = clamp((b.p.y - 0.65) / 1.2, 0, 1);
      const drop = !overhead && iy < -0.32;
      const side = Math.abs(ix) > 0.18 ? ix : this.rival.x > 0 ? -1 : 1;
      const spray = 0.1 + (1 - q) * 0.92;
      const tx = side * (drop ? 3.38 : overhead ? 3.08 : 2.85 + high * 0.55) + gauss() * spray;
      const depth = (overhead ? 8.6 : drop ? 3.2 : iy > 0.3 ? 10.18 : 7.45) + gauss() * spray * 1.25;
      const pace = overhead ? 31 + q * 9 : drop ? 7.6 : 14 + high * 8 + q * 3;
      const flight = clamp((Math.max(1, depth) + a.z) / pace, overhead ? 0.265 : 0.38, 1.2);
      this.launch(tx, -depth, flight, true);
      this.struck(a, overhead ? 1 : drop ? 0.38 : 0.5 + high * 0.23);
      return;
    }
    if (this.rival.attacking && iy < -0.3) {
      this.launch(ix * 2.48, -10.2, 1.92, true);
      this.struck(a, 0.55);
      return;
    }
    // With no aim, the ball goes to the backhand of the rival.
    const fh = this.stroke === "fh";
    const slice = this.stroke === "slice";
    const weak = backhand(this.rival);
    let tx = Math.abs(ix) < 0.15 ? weak * (fh ? 1.9 : 1.1) + gauss() * 0.5 : ix * 3.15;
    let depth = iy > 0.3 ? 10.4 : iy < -0.3 ? 5.0 : slice ? 9.6 : 9.2;
    const T =
      (slice ? 1.26 : 1.0) + (1 - q) * (slice ? 0.2 : 0.45) - (iy > 0.3 ? 0.08 : 0) + (iy < -0.3 ? 0.14 : 0);
    // A clean hit is accurate. A stretched one sprays.
    const sigma = 0.18 + (1 - q) * (slice ? 0.5 : 0.85) + (Math.abs(ix) > 0.6 ? 0.06 : 0) + (iy > 0.3 ? 0.12 : 0);
    tx += gauss() * sigma;
    depth += gauss() * sigma * 1.2;
    if (Math.random() < Math.max(0, 0.5 - q) * (slice ? 0.2 : 0.5)) {
      this.launch(tx, a.face * 1.2, 0.7, false);
    } else {
      // The heavy forehand of a left-hander jumps to the shoulder of the rival.
      const spin = fh ? 3.4 + q * 1.6 : slice ? -3 : 2.2;
      this.launch(tx, a.face * Math.max(1.5, depth), T, true, spin, fh ? -backhand(a) * 1.6 : 0);
    }
    this.struck(a, slice ? 0.45 : 0.6 + q * 0.3);
  }

  private struck(a: Actor, volume: number) {
    const b = this.ball;
    a.rig.contact(b.p);
    this.lastStroke = this.stroke;
    b.lastHit = a.id;
    b.bounces = 0;
    b.isServe = false;
    b.touched = true;
    b.state = "live";
    a.plan = null;
    this.listener.onSound("hit", volume, this.stroke);
    this.planFor(a.id === "player" ? this.rival : this.player);
  }

  private canHit(a: Actor) {
    const b = this.ball;
    return (
      b.state === "live" &&
      b.lastHit !== a.id &&
      Math.sign(b.p.z) === -a.face &&
      b.bounces <= 1 &&
      !(b.isServe && b.bounces === 0)
    );
  }

  // ── Per-frame update ───────────────────────────────────────────────────

  update(dt: number) {
    dt = Math.min(dt, 0.05);
    this.now += dt;
    const now = this.now;
    const b = this.ball;

    if (this.phase === "serve" && this.queuedToss && this.readyToServe()) this.beginToss();
    if (this.phase === "serve" && this.player.cpu) {
      const ready =
        Math.hypot(this.player.x - this.player.goalX, this.player.z - this.player.goalZ) < 0.3 &&
        Math.hypot(this.rival.x - this.rival.goalX, this.rival.z - this.rival.goalZ) < 0.6;
      if (now > this.serveReadyAt && (ready || now > this.serveReadyAt + 2.5)) this.beginToss();
    }

    if (this.phase === "toss") {
      const a = this.player;
      if (b.state === "held" && now >= this.tossAt + 0.3) {
        a.rig.offHandPosition(b.p);
        // Release from the palm and drift across the shoulder to the strike
        // point, instead of snapping the ball to a fixed toss position.
        const vy = Math.sqrt(2 * g * (this.tossApexH - b.p.y));
        const rise = vy / g;
        b.v.set(
          (a.x + (a.lefty ? 0.194 : -0.194) * a.face - b.p.x) / rise,
          vy,
          (a.z + a.face * 0.39 - b.p.z) / rise,
        );
        b.state = "toss";
        this.tossApexAt = now + vy / g;
        if (a.cpu) {
          this.serveHitAt = this.tossApexAt - PlayerRig.contactTime("serveHit") + rnd(0.0, 0.07);
        }
      }
      if (b.state === "toss") {
        if (a.cpu && this.serveHitAt && now >= this.serveHitAt && !this.serveContactAt) {
          this.serveHit();
        }
        if (this.serveContactAt && now >= this.serveContactAt) {
          const drop = this.tossApexH - b.p.y;
          const q = a.cpu ? rnd(0.84, 1) : clamp(1 - (drop - 0.35) / 0.95, 0, 1);
          this.doServe(a, q, a.cpu ? this.serveAim() : this.input.x);
        } else if (!this.serveContactAt && b.p.y < 1.25 && b.v.y < 0) {
          // Let the toss drop: no penalty, go again.
          a.rig.stop();
          b.state = "held";
          this.phase = "serve";
          this.serveReadyAt = now + 0.6;
          this.emit();
        }
      }
    }

    if (this.phase === "point" && now >= this.nextAt) {
      this.listener.onCall(null);
      if (this.winner) {
        if (this.mode === "demo") {
          this.points = { player: 0, rival: 0 };
          this.winner = null;
          this.startPoint();
        } else {
          this.phase = "over";
          this.emit();
        }
      } else {
        this.startPoint();
      }
    }

    this.updateActor(this.player, dt);
    this.updateActor(this.rival, dt);

    // The visitor's swing meets the ball inside the contact window. An early
    // swing waits for the ball to arrive, so that timing is forgiving.
    if (!this.player.cpu && now >= this.contactFrom && now <= this.contactTo && this.canHit(this.player)) {
      const a = this.player;
      const dx = b.p.x - a.x;
      const front = (b.p.z - a.z) * a.face;
      const overhead = b.bounces === 0 && b.p.y >= 1.82;
      const volley = !overhead && b.bounces === 0 && a.z < K.SERVICE_Z + 1.15;
      const reach = overhead ? Math.max(0.43, 1.07 - Math.max(0, b.p.y - 2.29) * 1.13) : volley ? 1.3 : 1.42;
      const leftOfShoulder = (dx + 0.16) * 0.78;
      const highStretch = overhead && Math.hypot(leftOfShoulder, b.p.y - 1.68, front - 0.28) > 1.2;
      const arrived = front <= (overhead ? 0.33 : volley ? 0.69 : 0.54);
      const last = now + dt > this.contactTo;
      if (
        !highStretch &&
        Math.abs(dx) < reach &&
        front > -0.37 &&
        front < 1.02 &&
        b.p.y < (overhead ? 2.84 : 2.23) &&
        (arrived || last)
      ) {
        const fh = dx <= 0;
        const actual: Stroke = overhead
          ? "smash"
          : volley
            ? fh
              ? "fhVolley"
              : "bhVolley"
            : fh
              ? "fh"
              : this.stroke === "slice"
                ? "slice"
                : "bh";
        if (actual !== this.stroke) a.rig.play(actual);
        this.stroke = actual;
        const offX = Math.max(0, Math.abs(dx) - reach * 0.72) / (reach * 0.28);
        const offZ = Math.max(0, Math.abs(front - 0.46) - 0.32) / 0.58;
        const timing = clamp(Math.abs(now - this.contactAt) - 0.055, 0, 0.26);
        let q = clamp(1 - Math.max(offX, offZ) - timing * 1.7, 0, 1);
        if (b.p.y < 0.22 || b.p.y > 2.72) q *= 0.72;
        this.contactTo = 0;
        this.marker.visible = false;
        this.humanShot(a, q);
      }
    }

    // Ball.
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let i = 0; i < steps; i++) this.stepBall(h);

    this.player.rig.update(
      dt,
      this.player.x,
      this.player.z,
      this.player.vx,
      this.player.vz,
      this.player.face,
      b.p,
      this.phase === "serve" || this.phase === "idle",
      this.phase === "rally" && this.contactTo > now && b.p.z < this.player.z + 0.37,
    );
    this.rival.rig.update(dt, this.rival.x, this.rival.z, this.rival.vx, this.rival.vz, this.rival.face, b.p);
    if (b.state === "held") {
      this.player.rig.root.updateMatrixWorld(true);
      this.player.rig.offHandPosition(b.p);
      b.v.set(0, 0, 0);
    }
  }

  private updateActor(a: Actor, dt: number) {
    const now = this.now;
    let wantX = 0;
    let wantZ = 0;
    const human = !a.cpu;
    const free = human && this.phase === "rally";

    if (free) {
      const norm = Math.max(1, Math.hypot(this.input.x, this.input.y));
      wantX = (this.input.x * a.maxSpeed) / norm;
      wantZ = (-this.input.y * a.maxSpeed) / norm;
    } else {
      let gx = a.goalX;
      let gz = a.goalZ;
      let top = a.maxSpeed;
      if (a.plan && now >= a.reactAt) {
        gx = a.plan.sx;
        gz = a.plan.sz;
        top *= a.lunge;
      } else if (this.phase === "rally") {
        // A step to the backhand side leaves more room for the forehand.
        gx = clamp(this.ball.p.x * 0.18, -1.5, 1.5) + backhand(a) * (a.cpu ? (a.lefty ? 0.75 : 0.35) : 0);
        // The left-hander waits deep. The right-hander takes the ball early.
        gz = -a.face * (a.attacking ? 3.76 : K.HALF_LEN + (a.lefty ? 1.9 : 0.95));
        top = a.maxSpeed * (a.attacking ? 1 : 0.6);
      } else {
        top = 3.4;
        if (human && this.phase === "serve") {
          // The server may shuffle along the baseline before the toss.
          const sx = this.serveSide();
          a.goalX = clamp(
            a.goalX + this.input.x * 3 * dt,
            Math.min(sx * 0.35, sx * 3.9),
            Math.max(sx * 0.35, sx * 3.9),
          );
          gx = a.goalX;
        }
      }
      if (this.phase === "toss" && a.id === "player") top = 0;
      if (this.phase === "point" && this.nextAt - this.now > 1.75) top = 0;
      const dx = gx - a.x;
      const dz = gz - a.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.03 && top > 0) {
        const sp = Math.min(top, d * 7);
        wantX = (dx / d) * sp;
        wantZ = (dz / d) * sp;
      }
    }
    const braking = wantX * a.vx + wantZ * a.vz <= 0;
    const k = 1 - Math.exp(-dt * (braking ? 16 : a.lefty ? 11 : 13));
    a.vx += (wantX - a.vx) * k;
    a.vz += (wantZ - a.vz) * k;
    const lastX = a.x,
      lastZ = a.z;
    a.x += a.vx * dt;
    a.z += a.vz * dt;
    const east = Math.abs(a.z) < 4.6 ? (Math.abs(a.z) < 1.8 ? 5.54 : 6.34) : RUN_LIMIT_X;
    a.x = clamp(a.x, -RUN_LIMIT_X, east);
    const zMin = 0.9;
    const zMax = K.MATCH_Z - 2.6;
    if (a.face < 0) a.z = clamp(a.z, zMin, zMax);
    else a.z = clamp(a.z, -zMax, -zMin);

    if (dt > 0) {
      a.vx = (a.x - lastX) / dt;
      a.vz = (a.z - lastZ) / dt;
    }
    const plan = a.plan;
    if (plan) {
      if (!plan.swung && now >= plan.tc - PlayerRig.contactTime(plan.side)) {
        plan.swung = true;
        if (Math.hypot(a.x - plan.sx, a.z - plan.sz) < 2.6) a.rig.play(plan.side);
      }
      if (now >= plan.tc) {
        const d = Math.hypot(a.x - plan.sx, a.z - plan.sz);
        a.plan = null;
        const lateral = Math.abs(a.x - this.ball.p.x);
        const limit = plan.side === "smash" ? 0.8 : plan.side === "bh" ? 1.14 : plan.side === "slice" ? 1.3 : 1.4;
        if (d <= REACH && lateral < limit && this.canHit(a)) {
          // A ball that makes the player run hard is returned with less control.
          const forced = Math.max(0, plan.effort - 0.45) * 1.5;
          this.cpuShot(a, clamp(d / REACH + forced, 0, 1.3), plan.side);
        }
      }
    }
  }

  private stepBall(h: number) {
    const b = this.ball;
    if (b.state === "held") return;
    const pz = b.p.z;
    const py = b.p.y;
    const px = b.p.x;
    const gravity = g + this.spin;
    b.p.addScaledVector(b.v, h);
    b.p.y -= 0.5 * gravity * h * h;
    b.v.y -= gravity * h;
    if (b.state === "toss") return;
    b.p.x += 0.5 * this.curve * h * h;
    b.v.x += this.curve * h;

    // Net.
    if (pz !== b.p.z && pz * b.p.z <= 0) {
      const f = pz / (pz - b.p.z);
      const xc = px + (b.p.x - px) * f;
      const yc = py + (b.p.y - py) * f;
      if (Math.abs(xc) < K.NET_POST_X && yc < netHeightAt(xc) + K.BALL_R * 0.6) {
        b.p.set(xc, yc, pz > 0 ? 0.09 : -0.09);
        b.v.z *= -0.12;
        b.v.x *= 0.4;
        b.v.y = Math.min(b.v.y, 0) * 0.4;
        this.listener.onSound("net", 0.6);
        if (b.state === "live") {
          if (b.isServe) this.fault("Net");
          else this.award(other(b.lastHit), "NET");
        }
      }
    }

    // Grass.
    if (b.p.y < K.BALL_R && b.v.y < 0) {
      b.p.y = K.BALL_R;
      const { up, on } = rebound(this.spin);
      this.spin = this.curve = 0;
      const speed = -b.v.y;
      if (b.state === "live") this.onBounce();
      if (speed > 1.2) this.listener.onSound("bounce", clamp(speed / 9, 0.15, 0.7));
      b.v.y = speed * up;
      b.v.x *= on;
      b.v.z *= on;
      if (b.v.y < 0.7) b.v.y = 0;
    }
    if (b.p.y <= K.BALL_R + 0.001 && b.v.y === 0) {
      const drag = Math.max(0, 1 - 1.4 * h);
      b.v.x *= drag;
      b.v.z *= drag;
      // A ball that rolls is dead: it counts as the second bounce.
      if (b.state === "live") this.award(b.lastHit, b.isServe ? "ACE" : "WINNER");
    }

    // Backstop.
    const lx = K.MATCH_X - K.BALL_R;
    const lz = K.MATCH_Z - K.BALL_R;
    let wall = false;
    if (Math.abs(b.p.x) > lx) {
      b.p.x = Math.sign(b.p.x) * lx;
      b.v.x *= -0.3;
      wall = true;
    }
    if (Math.abs(b.p.z) > lz) {
      b.p.z = Math.sign(b.p.z) * lz;
      b.v.z *= -0.3;
      wall = true;
    }
    if (wall && b.state === "live") {
      if (b.bounces === 0) {
        if (b.isServe) this.fault("Long");
        else this.award(other(b.lastHit), "LONG");
      } else {
        this.award(b.lastHit, b.isServe && !b.touched ? "ACE" : "WINNER");
      }
    }
  }

  private onBounce() {
    const b = this.ball;
    b.bounces++;
    this.marker.visible = false;
    if (b.bounces === 1) {
      const res = this.landingOk(b.p.x, b.p.z);
      if (!res.ok) {
        if (b.isServe) {
          this.fault(res.reason === "NET" ? "Net" : res.reason);
        } else {
          const margin = Math.max(Math.abs(b.p.x) - K.SINGLES_W, Math.abs(b.p.z) - K.HALF_LEN);
          this.award(
            other(b.lastHit),
            res.reason,
            res.reason !== "NET" && margin < 0.3 && b.lastHit === "player",
          );
        }
      }
    } else if (b.bounces === 2) {
      this.award(b.lastHit, b.isServe && !b.touched ? "ACE" : "WINNER");
    }
  }
}
