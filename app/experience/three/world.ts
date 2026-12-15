import * as THREE from "three";
import * as K from "./constants";
import type { ViewId } from "./constants";
import { CameraPose, homeAngle, homeTilt, intro } from "./camera";
import { centreCourt } from "./centreCourt";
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
  const skyLight = new THREE.HemisphereLight(0xe3edff, 0xc8bba6, 1.58);
  const rim = new THREE.DirectionalLight(0xffefd8, 1.19);
  rim.position.set(16, 11, 12);
  scene.add(skyLight, rim);
  const sun = new THREE.DirectionalLight(0xfff8f1, 1.14);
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

  const court = centreCourt(() => cache?.invalidate());
  const grounds = court.group;
  const sky = park();
  grounds.add(sky);
  scene.add(grounds);
  const areas = buildAreas(opts);
  scene.add(areas.group);

  const rigs = createPlayers();
  const movers = new THREE.Group();
  movers.add(rigs.player.root, rigs.rival.root, court.moving);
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
      court.setScore(s);
      if (s.phase === "idle" || (s.phase === "serve" && s.serveNo === 1)) court.serve(0);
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
      if (name === "applause" && !opts.reducedMotion) court.cheer(volume === 1);
      if (name === "serve") court.serve(game.ball.v.length());
      if (name === "bounce") effects.bounce(game.ball.p, game.ball.v);
      const { x, z } = game.ball.p;
      const right = camera.matrixWorld.elements;
      const width = view === "home" ? 23 : 11;
      const pan = THREE.MathUtils.clamp((x * right[0] + z * right[2]) / width, -0.82, 0.82);
      const distance =
        view === "home" ? 0.53 : THREE.MathUtils.clamp((K.MATCH_Z - z) / (2 * K.MATCH_Z), 0, 1);
      sfx.play(name, volume, pan, distance, stroke);
    },
  });

  // ── Camera rig ─────────────────────────────────────────────────────────
  let view: ViewId = "home";
  let width = 1;
  let height = 1;
  const insets = { right: 0, bottom: 0 };
  const from = new CameraPose();
  const goal = new CameraPose();
  const cur = new CameraPose();
  let flight = 1;
  let flightDur = 1.55;
  const pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  const landscape = new THREE.Vector3();
  const pos = new THREE.Vector3();
  let elapsed = 0;
  let angle = homeAngle,
    orbit = angle,
    tilt = homeTilt,
    elevation = tilt;
  let drag: { id: number; x: number; y: number; angle: number; tilt: number } | null = null;

  let opening = 1;
  const computeGoal = (out: CameraPose) => {
    out.play = view === "play" ? 1 : 0;
    const aspect = width / height;
    if (view === "home") {
      const drift = cache || opts.reducedMotion ? 0 : 0.014 * pointer.sx + 0.009 * Math.sin(elapsed * 0.49);
      out.home(width, height, angle, tilt, drift);
      return;
    }
    if (view === "music") {
      // Nothing is drawn here. The page shows the album artwork.
      out.copy(cur);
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
      out.target.set(0, def.height, 0);
      out.orbit.set(48, Math.PI / 2 - pitch, a);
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
    pos.fromArray(def.port.pos).lerp(landscape.fromArray(def.land.pos), k);
    out.target.fromArray(def.port.target).lerp(landscape.fromArray(def.land.target), k);
    out.tan = portTan + (landTan - portTan) * k;

    {
      const follow = cache ? 0 : k > 0.5 ? 0.42 : 0.52;
      pos.x += game.player.x * follow;
      if (!cache) {
        const retreat = Math.max(0, game.player.z - 12.6);
        pos.z += retreat * 0.88;
        out.target.z += retreat * 0.66;
        const approach = THREE.MathUtils.smoothstep(12 - game.player.z, 0, 10);
        pos.z -= approach * (5.45 + k * 1.7);
        pos.y -= approach * (2.6 - k * 1.31);
        out.target.z -= approach * 4.2;
      }
      out.target.x += game.player.x * follow * 0.8 + (cache ? 0 : game.ball.p.x * 0.04);
    }
    if (opening > 0) {
      pos.lerp(intro.position, opening);
      out.target.lerp(intro.target, opening);
      out.tan = THREE.MathUtils.lerp(out.tan, intro.tan, opening);
    }
    if (!opts.reducedMotion && !cache) {
      const sway = 0.03;
      pos.x += Math.sin(elapsed * 0.21) * sway;
      pos.y += Math.sin(elapsed * 0.17 + 1.3) * sway * 0.5;
    }
    out.orbit.setFromVector3(pos.sub(out.target));
    out.ox = out.oy = 0;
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
      cur.fly(from, goal, flight);
      if (view === "play" && cur.play >= 0.85) canvas.removeAttribute("data-approaching");
    } else {
      cur.copy(goal);
    }
    cur.apply(camera, width, height);
    sky.material.opacity = THREE.MathUtils.smoothstep(cur.play, 0.55, 0.95);
    sky.visible = sky.material.opacity > 0;
  };

  const setView = (v: ViewId, instant = false) => {
    if (v === view && !instant) return;
    const switchRoom = ![view, v].every((id) => id === "play" || id === "home");
    view = v;
    canvas.removeAttribute("data-approaching");
    sfx.setActive(v === "home");
    areas.show(v);
    if (v === "play") opening = THREE.MathUtils.smoothstep(width / height, 1.04, 1.43);
    if (v === "play" && !replayCamera && !opts.reducedMotion && !cache) replayCamera = replay(game);
    drag = null;
    canvas.style.cursor = view === "home" ? "grab" : "";
    if (instant || opts.reducedMotion || switchRoom || cache) {
      if (!instant && !opts.reducedMotion && switchRoom) {
        canvas.animate(
          [
            { opacity: 0, transform: "scale(1.07)" },
            { opacity: 1, transform: "scale(1)" },
          ],
          { duration: 650, easing: "cubic-bezier(.22,.68,.24,1)" },
        );
      }
      computeGoal(goal);
      cur.copy(goal);
      flight = 1;
      return;
    }
    from.copy(cur);
    if (v === "play") canvas.setAttribute("data-approaching", "");
    flightDur = Math.max(0.25, 1.55 * Math.sqrt(Math.abs((view === "play" ? 1 : 0) - cur.play)));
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
  cur.copy(goal);

  // ── Loop ───────────────────────────────────────────────────────────────
  const clock = new THREE.Clock();
  let ready = false;
  let crowdLoaded = false;
  court.crowd.then(() => {
    crowdLoaded = true;
  });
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
    else if ((!opts.reducedMotion || view === "play" || !ready) && !game.paused) {
      const steps = Math.max(1, Math.ceil(dt * 60));
      for (let i = 0; i < steps; i++) {
        game.update(dt / steps);
        if (view === "play") replayCamera?.record();
      }
    }
    updateCamera(dt);
    const b = game.ball;
    ball.position.copy(game.now === impactAt ? impactPoint : b.p);
    const matchScale = b.state === "held" ? 1 : 1.29 + 0.77 * THREE.MathUtils.smoothstep(10 - b.p.z, 0, 23);
    ball.scale.setScalar(THREE.MathUtils.lerp(3.25, matchScale, cur.play));
    const replaying = view === "play" && replayCamera?.show(camera, ball);
    contact.forEach((shadow, i) => {
      const a = i ? game.rival : game.player;
      if (!inside) a.rig.fitClothing();
      a.rig.root.scale.setScalar(THREE.MathUtils.lerp(1.11, K.PLAYER_SCALE, cur.play));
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
    if (!inside && !opts.reducedMotion && !game.paused) court.update(game.now, ball.position, dt);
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

    const focus = replaying ? 0.62 : THREE.MathUtils.smoothstep(opening * cur.play, 0.72, 1);
    if (!inside && (cache || (focus > 0 && !lowPower))) {
      layer.render(scene, camera, grounds, movers, focus, !cache);
    } else renderer.render(scene, camera);
    if (replaying) replayCamera?.restore();
    if (!ready && (view !== "home" || crowdLoaded || elapsed >= 0.6 || drag)) {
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
      orbit = homeAngle + Math.round((angle - homeAngle) / (Math.PI * 2)) * Math.PI * 2;
      elevation = homeTilt;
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
      court.dispose();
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
