import * as THREE from "three";
import * as K from "./constants";
import type { ViewId } from "./constants";
import { centreCourt } from "./centreCourt";
import { buildStadium } from "./stadium";
import { buildAreas, sets, type Pick, type MonitorInfo } from "./areas";
import { createPlayers } from "./players";
import { Game, type Call, type GameSnapshot } from "./game";
import { createCourtCache } from "./courtCache";
import { matchEffects, park } from "./matchEffects";
import { canvasTexture } from "./builder";
import { replay } from "./replay";
import { Sfx } from "./audio";

type PoseDef = { pos: [number, number, number]; target: [number, number, number]; fov: number };

// Camera positions, authored for a 16:10 screen and for a tall phone.
const POSES: Record<"play", { land: PoseDef; port: PoseDef }> = {
  play: {
    land: { pos: [0, 6.64, 23.84], target: [0, 0.45, 3.55], fov: 40 },
    port: { pos: [0, 14.6, 24.7], target: [0, 0, 3.5], fov: 61 },
  },
};

type CamState = {
  pos: THREE.Vector3;
  yaw: number;
  pitch: number;
  tan: number;
  ox: number;
  oy: number;
};

const newState = (): CamState => ({
  pos: new THREE.Vector3(),
  yaw: 0,
  pitch: 0,
  tan: 0.3,
  ox: 0,
  oy: 0,
});

const lerpAngle = (a: number, b: number, t: number) => {
  const d = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + d * t;
};

export type WorldOptions = {
  monitors: MonitorInfo[];
  photos: string[];
  reducedMotion: boolean;
  onPick: (kind: Pick, index: number) => void;
  onGameState: (s: GameSnapshot) => void;
  onCall: (c: Call | null) => void;
  onReady: () => void;
};

export type WorldHandle = {
  setView: (v: ViewId, instant?: boolean) => void;
  setInsets: (right: number, bottom: number) => void;
  setMonitor: (i: number) => void;
  setPhoto: (i: number) => void;
  reset: () => void;
  game: Game;
  sfx: Sfx;
  dispose: () => void;
};

export function createWorld(canvas: HTMLCanvasElement, opts: WorldOptions): WorldHandle {
  const coarse = window.matchMedia("(pointer: coarse)").matches;

  const context = canvas.getContext("webgl2", {
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  if (!context) throw new Error("WebGL 2 is unavailable");
  const renderer = new THREE.WebGLRenderer({
    context,
    canvas,
    alpha: true,
    antialias: true,
    powerPreference: "high-performance",
  });
  const gl = renderer.getContext();
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const software =
    debug && /swiftshader|llvmpipe|software/i.test(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL));
  const layer = createCourtCache(renderer);
  const cache = software ? layer : null;
  const lowPower = coarse || window.innerWidth < 820 || !!software;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, lowPower ? 1.5 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;

  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(31, 1.6, 0.3, 900);

  // A high afternoon sun.
  const skyLight = new THREE.HemisphereLight(0xe3edff, 0xffead8, 2.07);
  const rim = new THREE.DirectionalLight(0xffefd8, 1.19);
  rim.position.set(16, 11, 12);
  rim.visible = false;
  scene.add(skyLight, rim);
  const sun = new THREE.DirectionalLight(0xfff0d7, 1.91);
  sun.position.set(-18, 39, -11);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -26;
  sc.right = 26;
  sc.top = 26;
  sc.bottom = -26;
  sc.near = 5;
  sc.far = 150;
  sc.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(lowPower ? 1536 : 3072);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.025;
  scene.add(sun, sun.target);

  const stadium = buildStadium();
  const backdrop = park();
  stadium.group.add(backdrop);
  let seating: THREE.Group | undefined;
  let court: ReturnType<typeof centreCourt> | undefined;
  const grounds = new THREE.Group();
  grounds.add(stadium.group);
  scene.add(grounds);
  const areas = buildAreas(opts);
  scene.add(areas.group);

  const rigs = createPlayers();
  const movers = new THREE.Group();
  movers.add(rigs.player.root, rigs.rival.root, stadium.moving);
  scene.add(movers);

  // Ball, its ground shadow, and the landing marker.
  const felt = canvasTexture(512, 256, (c, w, h) => {
    c.fillStyle = "#edff2e";
    c.fillRect(0, 0, w, h);
    c.strokeStyle = "#fafae4";
    c.lineWidth = 6;
    c.beginPath();
    for (let i = 0; i <= w; i++) c.lineTo(i, h * (0.5 + 0.27 * Math.sin((4 * Math.PI * i) / w)));
    c.stroke();
  });
  const ball = new THREE.Mesh(
    new THREE.SphereGeometry(K.BALL_R, 28, 18),
    new THREE.MeshLambertMaterial({ map: felt, emissive: 0x555c03 }),
  );
  movers.add(ball);
  const blob = new THREE.Mesh(
    new THREE.CircleGeometry(0.069, 20),
    new THREE.MeshBasicMaterial({ color: 0x0c1a08, transparent: true, opacity: 0.45, depthWrite: false }),
  );
  blob.rotation.x = -Math.PI / 2;
  blob.renderOrder = 3;
  movers.add(blob);
  const marker = new THREE.Mesh(
    new THREE.RingGeometry(0.335, 0.381, 64),
    new THREE.MeshBasicMaterial({ color: 0xf4cf2a, transparent: true, opacity: 0.8, depthWrite: false }),
  );
  marker.rotation.x = -Math.PI / 2;
  marker.position.y = 0.03;
  marker.renderOrder = 3;
  marker.visible = false;
  movers.add(marker);

  const effects = matchEffects();
  movers.add(effects.group);
  const sfx = new Sfx();
  const soft = canvasTexture(128, 128, (c) => {
    const g = c.createRadialGradient(64, 64, 0, 64, 64, 63);
    g.addColorStop(0, "#061503");
    g.addColorStop(0.43, "#061503b8");
    g.addColorStop(1, "#06150300");
    c.fillStyle = g;
    c.fillRect(0, 0, 128, 128);
  });
  const contact = [rigs.player, rigs.rival].map(() => {
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: soft, transparent: true, depthWrite: false, opacity: 0.56 }),
    );
    shadow.rotation.x = -Math.PI / 2;
    shadow.scale.set(1.4, 0.98, 1);
    movers.add(shadow);
    return shadow;
  });
  const footprints = [rigs.player, rigs.rival].flatMap((rig) =>
    rig.shoes.map((shoe) => {
      const shade = new THREE.Mesh(
        new THREE.PlaneGeometry(0.3, 0.54),
        new THREE.MeshBasicMaterial({
          map: soft,
          transparent: true,
          depthWrite: false,
        }),
      );
      shade.rotation.x = -Math.PI / 2;
      movers.add(shade);
      return { rig, shoe, shade };
    }),
  );
  let replayCamera: ReturnType<typeof replay> | undefined;
  const impactPoint = new THREE.Vector3();
  let impactAt = -1;
  const game = new Game(rigs, {
    onState: (s) => {
      stadium.setScore(s);
      court?.setScore(s);
      if (s.phase === "idle" || (s.phase === "serve" && s.serveNo === 1)) court?.serve(0);
      opts.onGameState(s);
    },
    onCall: (c) => {
      if (c?.replay && replayCamera?.begin()) opts.onCall(c);
      else opts.onCall(c ? { ...c, replay: false } : null);
    },
    onSound: (name, volume, stroke) => {
      if (name === "hit" || name === "serve") {
        impactAt = game.now;
        impactPoint.copy(game.ball.p);
        if (view === "play") replayCamera?.hit();
      }
      if (name === "applause" && !opts.reducedMotion) court?.cheer(volume === 1);
      if (name === "serve") court?.serve(game.ball.v.length());
      if (name === "bounce") effects.bounce(game.ball.p, game.ball.v);
      const { x, z } = game.ball.p;
      const right = camera.matrixWorld.elements;
      const width = view === "home" ? 23 : 11;
      const pan = THREE.MathUtils.clamp((x * right[0] + z * right[2]) / width, -0.82, 0.82);
      const distance =
        view === "home" ? 0.53 : THREE.MathUtils.clamp((K.ARENA_Z - z) / (2 * K.ARENA_Z), 0, 1);
      sfx.play(name, volume, pan, distance, stroke);
    },
  });

  // ── Camera rig ─────────────────────────────────────────────────────────
  let view: ViewId = "home";
  let width = 1;
  let height = 1;
  const insets = { right: 0, bottom: 0 };
  const from = newState();
  const goal = newState();
  const cur = newState();
  let flight = 1;
  let flightDur = 1.8;
  let flightLift = 0;
  const focusFrom = new THREE.Vector3(),
    focusTo = new THREE.Vector3();
  function groundFocus(state: CamState, out: THREE.Vector3) {
    const distance = state.pos.y / Math.tan(-state.pitch);
    return out.set(
      state.pos.x + distance * Math.sin(state.yaw),
      0,
      state.pos.z + distance * Math.cos(state.yaw),
    );
  }
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const vA = new THREE.Vector3();
  const vB = new THREE.Vector3();
  const vT = new THREE.Vector3();
  let elapsed = 0;
  const startAngle = 0.94;
  let angle = startAngle,
    orbit = angle,
    tilt = 0.61,
    elevation = tilt;
  let drag: { id: number; x: number; y: number; angle: number; tilt: number } | null = null;

  let opening = 1;
  const computeGoal = (out: CamState) => {
    const aspect = width / height;
    if (view === "home") {
      const mobile = (width < 760 && height > 480) || (aspect <= 0.9 && height > 540);
      const extra = Math.max(0, Math.sin(tilt) - Math.sin(0.61)) * 36;
      const span = mobile
        ? Math.max(54 / aspect, (37 + extra) / 0.356)
        : Math.max(52 / (aspect * 0.63), 40.5 + extra);
      const dist = 108;
      out.tan = span / (2 * dist);
      out.ox = mobile ? 0 : -0.15;
      out.oy = mobile ? 0.074 : 0.019;
      const a =
        angle + (cache || opts.reducedMotion ? 0 : 0.014 * pointer.sx + 0.009 * Math.sin(elapsed * 0.49));
      out.pos.set(
        -3.65 + Math.sin(a) * dist * Math.cos(tilt),
        2.2 + dist * Math.sin(tilt),
        -3.8 + Math.cos(a) * dist * Math.cos(tilt),
      );
      out.yaw = Math.PI + a;
      out.pitch = -tilt;
      return;
    }
    if (view === "music") {
      // Nothing is drawn here. The page shows the album artwork.
      copyState(out, cur);
      return;
    }
    if (view !== "play") {
      const right = insets.right,
        bottom = insets.bottom;
      const def = sets[view];
      const pitch = def.el + (opts.reducedMotion ? 0 : 0.021 * pointer.sy);
      const a = def.az + (opts.reducedMotion ? 0 : 0.032 * pointer.sx + 0.006 * Math.sin(elapsed * 0.4));
      const span =
        def.span *
        Math.max(1 / (aspect * (1 - right)), (view === "volunteering" ? 1.03 : 0.93) / (1 - bottom));
      out.pos.set(
        48 * Math.sin(a) * Math.cos(pitch),
        def.height + 48 * Math.sin(pitch),
        48 * Math.cos(a) * Math.cos(pitch),
      );
      out.pitch = -pitch;
      out.yaw = Math.PI + a;
      out.tan = span / 96;
      out.ox = right / 2;
      out.oy = bottom / 2 - 0.022;
      return;
    }
    const def = POSES[view];
    const k = THREE.MathUtils.smoothstep(aspect, 0.7, 1.15);
    const landTan =
      Math.tan(THREE.MathUtils.degToRad(def.land.fov) / 2) * THREE.MathUtils.clamp(1.6 / aspect, 1, 1.4);
    const portTan =
      Math.tan(THREE.MathUtils.degToRad(def.port.fov) / 2) * THREE.MathUtils.clamp(0.46 / aspect, 0.82, 1.12);
    vA.fromArray(def.port.pos).lerp(vB.fromArray(def.land.pos), k);
    out.pos.copy(vA);
    vT.fromArray(def.port.target).lerp(vB.fromArray(def.land.target), k);
    out.tan = portTan + (landTan - portTan) * k;

    {
      const follow = cache ? 0 : k > 0.5 ? 0.42 : 0.52;
      out.pos.x += game.player.x * follow;
      if (!cache) {
        const retreat = Math.max(0, game.player.z - 12.6);
        out.pos.z += retreat * 0.88;
        vT.z += retreat * 0.66;
        const approach = THREE.MathUtils.smoothstep(12 - game.player.z, 0, 10);
        out.pos.z -= approach * (5.45 + k * 1.7);
        out.pos.y -= approach * (2.6 - k * 1.31);
        vT.z -= approach * 4.2;
      }
      vT.x += game.player.x * follow * 0.8 + (cache ? 0 : game.ball.p.x * 0.04);
    }
    if (opening > 0) {
      out.pos.lerp(vA.set(4.31, 1.89, 16.48), opening);
      vT.lerp(vA.set(-0.27, 0.999, 12.22), opening);
      out.tan = THREE.MathUtils.lerp(out.tan, 0.305, opening);
    }
    if (!opts.reducedMotion && !cache) {
      const sway = 0.03;
      out.pos.x += Math.sin(elapsed * 0.21) * sway;
      out.pos.y += Math.sin(elapsed * 0.17 + 1.3) * sway * 0.5;
    }
    vB.copy(vT).sub(out.pos);
    out.yaw = Math.atan2(vB.x, vB.z);
    out.pitch = Math.atan2(vB.y, Math.hypot(vB.x, vB.z));

    out.ox = out.oy = 0;
  };

  const applyCamera = (s: CamState) => {
    camera.position.copy(s.pos);
    const cp = Math.cos(s.pitch);
    vB.set(Math.sin(s.yaw) * cp, Math.sin(s.pitch), Math.cos(s.yaw) * cp).add(s.pos);
    camera.lookAt(vB);
    camera.fov = THREE.MathUtils.radToDeg(Math.atan(s.tan) * 2);
    camera.aspect = width / height;
    if (Math.abs(s.ox) > 0.0005 || Math.abs(s.oy) > 0.0005) {
      camera.setViewOffset(width, height, s.ox * width, s.oy * height, width, height);
    } else if (camera.view) {
      camera.clearViewOffset();
    }
    camera.updateProjectionMatrix();
  };

  const copyState = (a: CamState, b: CamState) => {
    a.pos.copy(b.pos);
    a.yaw = b.yaw;
    a.pitch = b.pitch;
    a.tan = b.tan;
    a.ox = b.ox;
    a.oy = b.oy;
  };

  const updateCamera = (dt: number) => {
    pointer.sx += (pointer.x - pointer.sx) * Math.min(1, dt * 3);
    pointer.sy += (pointer.y - pointer.sy) * Math.min(1, dt * 3);
    const damp = opts.reducedMotion || cache ? 1 : 1 - Math.exp(-dt * 12);
    angle = Math.abs(orbit - angle) < 0.001 ? orbit : angle + (orbit - angle) * damp;
    tilt = Math.abs(elevation - tilt) < 0.001 ? elevation : tilt + (elevation - tilt) * damp;
    if (view === "play") {
      const target = game.phase === "idle" ? THREE.MathUtils.smoothstep(width / height, 1.04, 1.43) : 0;
      opening = opts.reducedMotion || cache ? target : THREE.MathUtils.damp(opening, target, 6.8, dt);
      if (Math.abs(opening - target) < 0.001) opening = target;
    }
    computeGoal(goal);
    if (flight < 1) {
      flight = Math.min(1, flight + dt / flightDur);
      const e = flight < 0.5 ? 4 * flight ** 3 : 1 - (-2 * flight + 2) ** 3 / 2;
      cur.pos.copy(from.pos).lerp(goal.pos, e);
      cur.pos.y += Math.sin(Math.PI * e) * flightLift;
      cur.yaw = lerpAngle(from.yaw, goal.yaw, e);
      cur.pitch = from.pitch + (goal.pitch - from.pitch) * e;
      cur.tan = from.tan + (goal.tan - from.tan) * e;
      if (view === "play" || view === "home") {
        const focus = vA.lerpVectors(focusFrom, groundFocus(goal, focusTo), e);
        const radius = cur.pos.y / Math.tan(-cur.pitch);
        cur.pos.x = focus.x - radius * Math.sin(cur.yaw);
        cur.pos.z = focus.z - radius * Math.cos(cur.yaw);
      }
      cur.ox = from.ox + (goal.ox - from.ox) * e;
      cur.oy = from.oy + (goal.oy - from.oy) * e;
    } else {
      copyState(cur, goal);
    }
    applyCamera(cur);
  };

  const setView = (v: ViewId, instant = false) => {
    if (v === view && !instant) return;
    const switchRoom = ![view, v].every((id) => id === "play" || id === "home");
    view = v;
    sfx.setActive(v === "home");
    areas.show(v);
    if (v === "play") opening = THREE.MathUtils.smoothstep(width / height, 1.04, 1.43);
    if (v === "play" && !seating) {
      if (!opts.reducedMotion && !cache) replayCamera = replay(game);
      court = centreCourt(() => cache?.invalidate());
      court.setScore(game.snapshot());
      grounds.add(court.group);
      movers.add(court.moving);
      seating = stadium.eastStand();
      stadium.group.add(seating);
    }
    drag = null;
    canvas.style.cursor = view === "home" ? "grab" : "";
    if (instant || opts.reducedMotion || switchRoom || cache) {
      if (!instant && !opts.reducedMotion) {
        canvas.animate(
          [
            { opacity: 0, transform: "scale(1.07)" },
            { opacity: 1, transform: "scale(1)" },
          ],
          { duration: 650, easing: "cubic-bezier(.22,.68,.24,1)" },
        );
      }
      computeGoal(goal);
      copyState(cur, goal);
      flight = 1;
      return;
    }
    copyState(from, cur);
    groundFocus(from, focusFrom);
    computeGoal(goal);
    const dist = from.pos.distanceTo(goal.pos);
    flightDur = THREE.MathUtils.clamp(0.72 + dist / 95, 0.85, 1.48);
    flightLift = Math.min(1.6, dist * 0.05);
    flight = 0;
  };

  // ── Picking ────────────────────────────────────────────────────────────
  const raycaster = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const pickAt = (clientX: number, clientY: number) => {
    const kind = view === "software" ? "monitor" : view === "volunteering" ? "photo" : null;
    if (!kind) return null;
    const r = canvas.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    raycaster.setFromCamera(ndc, camera);
    const hits = raycaster.intersectObjects(
      areas.pickables.filter((o) => o.userData.kind === kind),
      false,
    );
    if (!hits.length) return null;
    return hits[0].object.userData as { kind: Pick; index: number };
  };
  let downAt: { x: number; y: number } | null = null;
  const onPointerMove = (e: PointerEvent) => {
    pointer.x = (e.clientX / window.innerWidth) * 2 - 1;
    pointer.y = -((e.clientY / window.innerHeight) * 2 - 1);
    if (view === "home") {
      if (drag && drag.id === e.pointerId) {
        orbit = drag.angle - ((e.clientX - drag.x) * 6) / Math.min(width, height);
        elevation = THREE.MathUtils.clamp(drag.tilt + (e.clientY - drag.y) * 0.004, 0.26, 1.32);
      }
      return;
    }
    if (e.pointerType !== "mouse") return;
    const hit = e.target === canvas ? pickAt(e.clientX, e.clientY) : null;
    areas.setHover(hit?.kind ?? null, hit?.index ?? -1);
    canvas.style.cursor = hit ? "pointer" : "";
  };
  const onPointerDown = (e: PointerEvent) => {
    if (view === "home") {
      drag = { id: e.pointerId, x: e.clientX, y: e.clientY, angle: orbit, tilt: elevation };
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = "grabbing";
      return;
    }
    downAt = { x: e.clientX, y: e.clientY };
  };
  const onPointerUp = (e: PointerEvent) => {
    if (drag?.id === e.pointerId) {
      drag = null;
      canvas.style.cursor = "grab";
    }
    if (!downAt) return;
    const moved = Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y);
    downAt = null;
    if (moved > 8) return;
    const hit = pickAt(e.clientX, e.clientY);
    if (hit) opts.onPick(hit.kind, hit.index);
  };
  window.addEventListener("pointermove", onPointerMove);
  canvas.addEventListener("pointerdown", onPointerDown);
  canvas.addEventListener("pointerup", onPointerUp);
  canvas.addEventListener("pointercancel", onPointerUp);

  // ── Resize ─────────────────────────────────────────────────────────────
  const resize = () => {
    const parent = canvas.parentElement ?? canvas;
    width = Math.max(1, parent.clientWidth);
    height = Math.max(1, parent.clientHeight);
    renderer.setSize(width, height, false);
  };
  resize();
  const ro = new ResizeObserver(resize);
  ro.observe(canvas.parentElement ?? canvas);

  computeGoal(goal);
  copyState(cur, goal);

  // ── Loop ───────────────────────────────────────────────────────────────
  const clock = new THREE.Clock();
  let ready = false;
  const frame = () => {
    const dt = Math.min(clock.getDelta(), 0.1);
    elapsed += dt;
    if (view === "music") {
      // The canvas is hidden on the music page.
      if (!ready) {
        ready = true;
        opts.onReady();
      }
      return;
    }
    const inside = areas.group.visible;
    grounds.visible = !inside;
    movers.visible = !inside;
    if (inside) areas.update(dt, opts.reducedMotion ? 0 : elapsed);
    else {
      if ((!opts.reducedMotion || view === "play" || !ready) && !game.paused) {
        const steps = Math.max(1, Math.ceil(dt * 60));
        for (let i = 0; i < steps; i++) {
          game.update(dt / steps);
          if (view === "play") replayCamera?.record();
        }
      }
      if (view !== "play" || !court?.ready || flight <= 0.72)
        stadium.update(
          opts.reducedMotion ? 0 : elapsed,
          cache || opts.reducedMotion ? null : game.ball.p,
          dt,
        );
    }
    updateCamera(dt);
    const b = game.ball;
    // The physics step has already advanced the outgoing ball. Display
    // the point on the strings while the skeleton is in its impact pose.
    ball.position.copy(game.now === impactAt ? impactPoint : b.p);
    ball.scale.setScalar(
      view === "home"
        ? 3.25
        : b.state === "held"
          ? 1
          : 1.29 + 0.77 * THREE.MathUtils.smoothstep(10 - b.p.z, 0, 23),
    );
    const replaying = view === "play" && replayCamera?.show(camera, ball);
    contact.forEach((shadow, i) => {
      const a = i ? game.rival : game.player;
      if (!inside) a.rig.fitClothing();
      a.rig.root.scale.setScalar(view === "home" ? 1.11 : K.PLAYER_SCALE);
      if (cache) {
        shadow.scale.set(1.06, 1.79, 1);
        shadow.rotation.z = 1.025;
        shadow.material.opacity = 0.62;
      }
      shadow.visible = !inside;
      const position = a.rig.root.position;
      shadow.position.set(position.x + (cache ? 0.34 : 0), 0.024, position.z + (cache ? 0.21 : 0));
    });
    for (const { rig, shoe, shade } of footprints) {
      shade.position
        .set(0, 0, 0.063)
        .applyQuaternion(shoe.quaternion)
        .add(shoe.position)
        .multiplyScalar(rig.root.scale.x)
        .applyQuaternion(rig.root.quaternion)
        .add(rig.root.position);
      shade.material.opacity = 0.79 * (1 - THREE.MathUtils.smoothstep(shoe.position.y, 0.084, 0.219));
      shade.position.y = 0.016;
      shade.rotation.z = shoe.rotation.y + rig.root.rotation.y;
    }
    if (!game.paused) ball.rotation.x += dt * game.ball.v.z * 3;

    effects.group.visible = view === "play" && !opts.reducedMotion && !replaying;
    if (effects.group.visible && !game.paused) effects.update(dt, b, camera);
    const play = view === "play" && flight > 0.72;
    const full = play && !!court?.ready;
    stadium.group.visible = stadium.moving.visible = !full;
    if (court) {
      court.group.visible = court.moving.visible = full;
      if (full && !opts.reducedMotion && !game.paused) court.update(game.now, ball.position, dt);
    }
    if (rim.visible !== full) {
      rim.visible = full;
      skyLight.intensity = full ? 1.58 : 2.07;
      skyLight.groundColor.setHex(full ? 0xc8bba6 : 0xffead8);
      sun.color.setHex(full ? 0xfff8f1 : 0xfff0d7);
      sun.intensity = full ? 1.14 : 1.91;
      cache?.invalidate();
    }
    backdrop.visible = play;
    if (seating) seating.visible = backdrop.visible;
    stadium.border.visible = !backdrop.visible;
    blob.position.set(ball.position.x, 0.02, ball.position.z);
    const hgt = Math.max(0, ball.position.y - K.BALL_R);
    blob.scale.setScalar(1 + hgt * 0.18);
    (blob.material as THREE.MeshBasicMaterial).opacity = 0.5 / (1 + hgt * 0.5);
    marker.visible = game.marker.visible && view === "play";
    if (marker.visible) {
      marker.position.x = game.marker.x;
      marker.position.z = game.marker.z;
      marker.scale.setScalar(1 + 0.12 * Math.sin(elapsed * 9));
    }

    const focus = replaying ? 0.62 : full ? THREE.MathUtils.smoothstep(opening, 0.5, 0.98) : 0;
    if ((cache || (focus > 0 && !lowPower)) && !inside && flight === 1) {
      layer.render(scene, camera, grounds, movers, focus, !cache);
    } else renderer.render(scene, camera);
    if (replaying) replayCamera?.restore();
    if (!ready) {
      ready = true;
      opts.onReady();
    }
  };
  renderer.setAnimationLoop(frame);
  const onVisibility = () => {
    if (document.hidden) {
      sfx.setActive(false);
      renderer.setAnimationLoop(null);
    } else {
      sfx.setActive(view === "home" || (view === "play" && !game.paused && game.phase !== "idle"));
      clock.getDelta();
      renderer.setAnimationLoop(frame);
    }
  };
  document.addEventListener("visibilitychange", onVisibility);

  return {
    reset: () => {
      orbit = startAngle + Math.round((angle - startAngle) / (Math.PI * 2)) * Math.PI * 2;
      elevation = 0.61;
    },
    setView,
    setInsets: (right, bottom) => {
      insets.right = right;
      insets.bottom = bottom;
    },
    setMonitor: areas.setMonitor,
    setPhoto: areas.setPhoto,
    game,
    sfx,
    dispose: () => {
      renderer.setAnimationLoop(null);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pointermove", onPointerMove);
      canvas.removeEventListener("pointerdown", onPointerDown);
      canvas.removeEventListener("pointerup", onPointerUp);
      canvas.removeEventListener("pointercancel", onPointerUp);
      ro.disconnect();
      effects.dispose();
      sfx.dispose();
      court?.dispose();
      stadium.dispose();
      areas.dispose();
      rigs.player.dispose();
      rigs.rival.dispose();
      contact.forEach((m) => {
        m.material.dispose();
        m.geometry.dispose();
      });
      footprints.forEach(({ shade }) => {
        shade.material.dispose();
        shade.geometry.dispose();
      });
      felt.dispose();
      soft.dispose();
      ball.material.dispose();
      blob.material.dispose();
      marker.material.dispose();
      sun.shadow.dispose();
      ball.geometry.dispose();
      blob.geometry.dispose();
      marker.geometry.dispose();
      layer.dispose();
      renderer.dispose();
    },
  };
}
