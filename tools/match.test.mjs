// Run with bun test tools/match.test.mjs. These tests use the actual meshes
// and game loop without a renderer, canvas or browser.
import { expect, test } from "bun:test";
import { Mesh, PerspectiveCamera, Vector3 } from "three";
import { replay } from "../app/experience/three/replay.ts";
import { readGallery } from "../app/experience/three/gallery.ts";
import { Game, pointLabels } from "../app/experience/three/game.ts";
import { createPlayers, PlayerRig } from "../app/experience/three/players.ts";
import { HALF_LEN, PLAYER_SCALE, SERVICE_Z } from "../app/experience/three/constants.ts";
import { randomSource } from "../app/experience/three/turf.ts";

test("deuce and advantage", () => {
  expect(pointLabels(3, 3)).toEqual(["40", "40"]);
  expect(pointLabels(4, 3)).toEqual(["AD", "40"]);
  expect(pointLabels(6, 7)).toEqual(["40", "AD"]);
});

test("a rally tracks the ball through contact and the next game resets cleanly", () => {
  const original = Math.random;
  const rigs = createPlayers();
  const step = 1 / 60;
  try {
    Math.random = randomSource(20080706);
    for (const rig of Object.values(rigs)) rig.root.scale.setScalar(PLAYER_SCALE);
    const distances = { serve: [], hit: [] };
    let impact;
    const game = new Game(rigs, {
      onCall() {},
      onState() {},
      onSound(kind) {
        if (kind === "serve" || kind === "hit") impact = { kind, point: game.ball.p.clone() };
      },
    });
    for (let frame = 0; frame < 90 / step; frame++) {
      game.update(step);
      if (!Number.isFinite(game.ball.p.y)) throw new Error("Invalid trajectory");
      if (!impact) continue;
      const rig = rigs[game.ball.lastHit];
      const centre = rig.model.racquet.localToWorld(new Vector3(0, 0.461, 0));
      distances[impact.kind].push(centre.distanceTo(impact.point));
      impact = null;
    }
    // The sweet spot should cover a typical contact. The timing assist
    // deliberately allows stretched returns outside the centre of the hoop.
    for (const errors of Object.values(distances)) {
      expect(errors.length).toBeGreaterThan(3);
      errors.sort((a, b) => a - b);
      expect(errors[Math.floor(errors.length / 2)]).toBeLessThan(0.1);
    }
    game.setMode("match");
    game.startMatch();
    for (let frame = 0; frame < 250 / step && game.phase !== "over"; frame++) {
      if (game.phase === "serve" || game.serveTiming > 0.96) game.swing();
      game.update(step);
    }
    expect(game.phase).toBe("over");
    expect(game.winner).toBeTruthy();
    expect(game.snapshot().games).toEqual(
      game.winner === "player" ? { player: 9, rival: 7 } : { player: 8, rival: 8 },
    );
    game.startMatch();
    expect(game.phase).toBe("serve");
    expect(game.points).toEqual({ player: 0, rival: 0 });
  } finally {
    Math.random = original;
    rigs.player.dispose();
    rigs.rival.dispose();
  }
});

test("the scoreboards agree when the server holds or is broken", () => {
  const rigs = createPlayers();
  let state;
  const game = new Game(rigs, {
    onCall() {},
    onSound() {},
    onState(snapshot) {
      state = snapshot;
    },
  });
  try {
    game.setMode("match");
    for (const winner of ["player", "rival"]) {
      game.startMatch();
      expect(state.games).toEqual({ player: 8, rival: 7 });
      for (let i = 0; i < 4; i++) game.award(winner, "WINNER");
      expect(state.winner).toBe(winner);
      expect(state.games).toEqual(winner === "player" ? { player: 9, rival: 7 } : { player: 8, rival: 8 });
      expect(state.labels).toEqual({ player: "", rival: "" });
    }
  } finally {
    rigs.player.dispose();
    rigs.rival.dispose();
  }
});

function incoming({ x = -0.7, y = 1.48, z = 3, bounces = 0, serve = false, aim = [0, 0], fps = 60 }, check) {
  const original = Math.random;
  const rigs = createPlayers();
  let contact, call;
  try {
    Math.random = randomSource(621);
    const game = new Game(rigs, {
      onState() {},
      onCall(c) {
        call = c;
      },
      onSound(kind) {
        if (kind === "hit") contact = game.ball.p.clone();
      },
    });
    game.setMode("match");
    game.startMatch();
    game.phase = "rally";
    Object.assign(game.player, { x: 0, z });
    Object.assign(game.rival, { x: 0, z: -12 });
    Object.assign(game.ball, { state: "live", lastHit: "rival", isServe: serve, bounces });
    game.ball.p.set(x, y, z - 2.35);
    game.ball.v.set(0, -0.85, 12);
    game.setInput(...aim);
    const hint = game.shotHint;
    game.swing();
    for (let i = 0; i < fps * 0.5 && !contact && game.phase === "rally"; i++) {
      const { action, age } = rigs.player;
      game.update(1 / fps);
      if (contact && action === rigs.player.action) expect(rigs.player.age).toBeGreaterThanOrEqual(age);
    }
    const hoop = rigs.player.model.racquet.localToWorld(new Vector3(0, 0.461, 0));
    check({ game, hint, contact, hoop, call, lastCall: () => call });
  } finally {
    Math.random = original;
    rigs.player.dispose();
    rigs.rival.dispose();
  }
}

test("first-flight blocks on both wings, drop volleys and overhead putaways", () => {
  for (const fps of [30, 60, 120]) {
    for (const x of [-0.7, 0.7])
      incoming({ x, fps }, ({ game, hint, contact, hoop }) => {
        expect(hint).toBe("Volley");
        expect(game.lastStroke).toBe(x < 0 ? "fhVolley" : "bhVolley");
        expect(hoop.distanceTo(contact)).toBeLessThan(0.13);
        expect(game.predict().bz).toBeLessThan(-6);
        expect(game.ball.v.z).toBeLessThan(-15);
      });
    incoming({ aim: [0, -1], fps }, ({ game }) => {
      expect(game.predict().net).toBe(false);
      expect(game.predict().bz).toBeGreaterThan(-4.2);
      expect(game.predict().bz).toBeLessThan(-2);
    });
    incoming({ x: -0.2, y: 2.74, fps }, ({ game, hint, contact, hoop }) => {
      expect(hint).toBe("Smash");
      expect(game.lastStroke).toBe("smash");
      expect(game.ball.v.y).toBeLessThan(-3);
      expect(game.ball.v.z).toBeLessThan(-28);
      expect(hoop.distanceTo(contact)).toBeLessThan(0.13);
    });
  }
});

test("a bounce, an unreturned serve and an unreachable lob cannot become net winners", () => {
  incoming({ bounces: 1 }, ({ game, hint }) => {
    expect(hint).toBe("Swing");
    expect(game.lastStroke).toBe("fh");
  });
  incoming({ serve: true }, ({ contact }) => expect(contact).toBeUndefined());
  incoming({ y: 4 }, ({ contact }) => expect(contact).toBeUndefined());
  incoming({ x: 2.9, y: 0.65, bounces: 1 }, ({ game, call }) => {
    expect(game.points.rival).toBe(1);
    expect(call.title).toBe("WINNER");
  });
  incoming({ x: 2.7 }, ({ game, hint, contact, lastCall }) => {
    expect(hint).toBe("Volley");
    expect(contact).toBeUndefined();
    expect(game.lastStroke).toBeNull();
    for (let i = 0; i < 240 && game.phase === "rally"; i++) game.update(1 / 60);
    expect(game.points.rival).toBe(1);
    expect(lastCall().title).toBe("WINNER");
  });
});

test("the computer players repeat the patterns of the 2008 final", () => {
  const original = Math.random;
  const rigs = createPlayers();
  // Only the match logic counts here, so leave out the poses.
  for (const rig of Object.values(rigs)) rig.update = (dt) => void (rig.age += dt);
  const n = {};
  const add = (key, value = 1) => (n[key] = (n[key] ?? 0) + value);
  let shots = 0;
  let served = 1;
  let before = 0;
  try {
    Math.random = randomSource(20080706);
    const game = new Game(rigs, {
      onState() {},
      onSound(kind) {
        if (kind === "serve") {
          shots = 0;
          served = game.serveNo;
          add("serves" + served);
          add("mph" + served, game.ball.v.length() * 2.237);
        }
        if (kind !== "hit") return;
        shots++;
        const who = game.ball.lastHit;
        add(who);
        add(who + game.lastStroke);
        if (who === "rival") return;
        if (shots === 2) add("second");
        if (game.lastStroke !== "fh") return;
        if (shots === 2) add("secondForehand");
        if (game.predict()?.bx > 0) add("toBackhand");
      },
      onCall(call) {
        if (!call) return;
        if (call.title === "FAULT") return add("faults");
        add("points" + served);
        if (game.points.player > before) add("won" + served);
      },
    });
    for (let i = 0; i < 60 * 9000; i++) {
      before = game.points.player;
      game.update(1 / 60);
    }
    const between = (value, low, high) => {
      expect(value).toBeGreaterThan(low);
      expect(value).toBeLessThan(high);
    };
    // The left-hander put 73 % of the first serves in, at 113 mph at most times.
    between(1 - n.faults / n.serves1, 0.68, 0.8);
    between(n.mph1 / n.serves1, 100, 114);
    between(n.mph2 / n.serves2, 80, 95);
    between(n.won1 / n.points1, 0.58, 0.76);
    between(n.won2 / n.points2, 0.48, 0.74);
    // The forehand goes to the backhand, and follows most serves.
    between(n.playerfh / n.player, 0.62, 0.85);
    between(n.toBackhand / n.playerfh, 0.62, 0.85);
    between(n.secondForehand / n.second, 0.58, 0.8);
    // The right-hander slices with one hand and comes to the net.
    between(n.rivalslice / n.rival, 0.2, 0.42);
    expect(n.rivalfhVolley + n.rivalbhVolley + n.rivalsmash).toBeGreaterThan(10);
  } finally {
    Math.random = original;
    rigs.player.dispose();
    rigs.rival.dispose();
  }
});

test("topspin jumps, slice stays low, and the serve finds the backhand", () => {
  const rigs = createPlayers();
  const original = Math.random;
  try {
    Math.random = () => 0.5;
    const game = new Game(rigs, { onState() {}, onCall() {}, onSound() {} });
    game.setMode("match");
    /** The height of the ball when it comes to the player at the baseline. */
    const rise = (stroke) => {
      game.startMatch();
      game.phase = "rally";
      Object.assign(game.player, { x: 0, z: HALF_LEN + 1 });
      Object.assign(game.ball, { state: "live", lastHit: "rival", isServe: false, bounces: 0 });
      game.ball.p.set(-0.8, 1, HALF_LEN + 0.5);
      game.stroke = stroke;
      game.humanShot(game.player, 1);
      return game.predict(-HALF_LEN - 1);
    };
    const [forehand, backhand, slice] = ["fh", "bh", "slice"].map(rise);
    expect(forehand.cy).toBeGreaterThan(1.05);
    expect(forehand.cy).toBeGreaterThan(backhand.cy + 0.15);
    expect(slice.cy).toBeLessThan(0.75);
    // With no aim, both strokes go to the backhand of the right-hander.
    expect(forehand.bx).toBeGreaterThan(1.2);
    expect(backhand.bx).toBeGreaterThan(0.5);
    for (const points of [0, 1]) {
      const landing = [-1, 0, 1].map((aim) => {
        game.startMatch();
        game.points.player = points;
        game.ball.p.set(points ? -1 : 1, 2.7, HALF_LEN + 0.2);
        game.doServe(game.player, 1, aim);
        const { bx, bz, net } = game.predict();
        expect(net).toBe(false);
        expect(-bz).toBeLessThan(SERVICE_Z);
        expect(Math.sign(bx)).toBe(points ? 1 : -1);
        expect(game.ball.v.length() * 2.237).toBeGreaterThan(104);
        return bx;
      });
      expect(landing[1]).toBeGreaterThan((landing[0] + landing[2]) / 2 + 0.3);
      expect(landing[2]).toBeGreaterThan(landing[1]);
    }
  } finally {
    Math.random = original;
    rigs.player.dispose();
    rigs.rival.dispose();
  }
});

test("a wide or low ball on the backhand side is sliced with one hand", () => {
  incoming({ x: 1.3, y: 0.9, z: 13, bounces: 1 }, ({ game, contact, hoop }) => {
    expect(game.lastStroke).toBe("slice");
    expect(hoop.distanceTo(contact)).toBeLessThan(0.2);
  });
  incoming({ x: 0.7, y: 1.2, z: 13, bounces: 1 }, ({ game }) => expect(game.lastStroke).toBe("bh"));
});

test("arms stay connected and recover smoothly from strokes, misses and cancelled tosses", () => {
  const rigs = createPlayers();
  try {
    for (const fps of [30, 60, 120]) {
      for (const rig of Object.values(rigs)) {
        const { arms, palm, racquet } = rig.model;
        const hand = rig.look.lefty ? 1 : -1;
        const ball = new Vector3();
        const dt = 1 / fps;
        const step = (speed = 0, serving = false) => rig.update(dt, 0, 0, speed, 0, 1, ball, serving);
        for (let i = 0; i < fps; i++) step();
        const parts = [...arms.flatMap((arm) => [arm.upper, arm.lower]), palm, racquet];
        const rest = parts.map((part) => part.quaternion.clone());
        const previous = rest.map((q) => q.clone());
        const wrists = rig.look.lefty ? [palm, racquet] : [racquet, palm];
        const last = wrists.map((w) => w.position.clone());
        let turn = 0,
          speed = 0,
          gap = 0,
          reach = Infinity;
        function advance(seconds, vx = 0, serving = false) {
          for (let i = 0; i < Math.round(seconds * fps); i++) {
            step(vx, serving);
            parts.forEach((part, j) => {
              turn = Math.max(turn, previous[j].angleTo(part.quaternion) / dt);
              previous[j].copy(part.quaternion);
            });
            arms.forEach(({ upper, lower }, j) => {
              const wrist = wrists[j].position;
              const elbow = new Vector3(0, -0.31, 0).applyQuaternion(upper.quaternion).add(upper.position);
              const end = new Vector3(0, -0.299, 0).applyQuaternion(lower.quaternion).add(lower.position);
              gap = Math.max(gap, elbow.distanceTo(lower.position), end.distanceTo(wrist));
              reach = Math.min(reach, wrist.distanceTo(upper.position));
              speed = Math.max(speed, wrist.distanceTo(last[j]) / dt);
              last[j].copy(wrist);
            });
          }
        }
        for (const stroke of ["fh", "bh", "slice", "fhVolley", "bhVolley", "smash", "serveHit"]) {
          const high = stroke === "smash" || stroke === "serveHit";
          ball.set(hand * (high ? 0.2 : /^(bh|slice)/.test(stroke) ? -0.73 : 0.81), high ? 2.62 : 1.04, 0.46);
          if (stroke === "serveHit") {
            advance(0.6, 0, true);
            rig.play("toss");
            advance(0.65);
          } else advance(0.4, 6.2);
          rig.play(stroke);
          advance(PlayerRig.contactTime(stroke) - dt);
          rig.contact(ball);
          advance(0.2);
          if (stroke === "fh") {
            // The right-hander ends across the chest, the left-hander above the head.
            if (rig.look.lefty) {
              expect(hand * racquet.position.x).toBeGreaterThan(0);
              expect(racquet.position.y).toBeGreaterThan(1.7);
            } else {
              expect(hand * racquet.position.x).toBeLessThan(-0.25);
              expect(racquet.position.y).toBeLessThan(1.65);
            }
          }
          advance(0.2);
          advance(0.6, -6.2);
        }
        rig.play("fh", 1.8);
        advance(0.6, -6.2);
        advance(0.6, 0, true);
        rig.play("toss");
        advance(0.8);
        rig.stop();
        advance(0.5, 0, true);
        advance(1);
        expect(gap).toBeLessThan(0.00001);
        expect(reach).toBeGreaterThan(0.2);
        expect(turn).toBeLessThan(38);
        expect(speed).toBeLessThan(20);
        parts.forEach((part, j) => expect(part.quaternion.angleTo(rest[j])).toBeLessThan(0.05));
      }
    }
  } finally {
    rigs.player.dispose();
    rigs.rival.dispose();
  }
});

test("the support hand releases on one backhand and stays on the other", () => {
  const rigs = createPlayers();
  for (const rig of Object.values(rigs)) {
    try {
      const left = rig.look.lefty;
      const ball = new Vector3(left ? -0.73 : 0.73, 0.96, 0.46);
      rig.play("bh");
      for (let i = 0; i < 18; i++) rig.update(1 / 60, 0, 0, 0, 0, 1, ball);
      rig.contact(ball);
      rig.update(1 / 60, 0, 0, 0, 0, 1, ball);
      const grip = rig.model.racquet.position;
      const distance = grip.distanceTo(rig.offHand);
      expect(rig.model.racquet.localToWorld(new Vector3(0, 0.461, 0)).distanceTo(ball)).toBeLessThan(0.08);
      if (left) expect(distance).toBeLessThan(0.19);
      else {
        expect(distance).toBeGreaterThan(0.7);
        for (let i = 0; i < 12; i++) rig.update(1 / 60, 0, 0, 0, 0, 1, ball);
        expect(grip.distanceTo(rig.offHand)).toBeGreaterThan(1);
        expect(grip.y).toBeGreaterThan(1.55);
        const [front, trailing] = rig.shoes.map((shoe) => shoe.position);
        expect(front.distanceTo(trailing)).toBeGreaterThan(0.54);
        expect(front.z).toBeGreaterThan(trailing.z + 0.21);
        expect(front.y).toBeLessThan(0.1);
        expect(trailing.y).toBeGreaterThan(front.y + 0.025);
      }
    } finally {
      rig.dispose();
    }
  }
});

test("the replay keeps the impact pose and restores the live point", () => {
  const rigs = createPlayers();
  const original = Math.random;
  try {
    Math.random = () => 0.56;
    let recorder;
    let title;
    let contact;
    const game = new Game(rigs, {
      onState() {},
      onSound(kind) {
        if (kind === "serve" || kind === "hit") {
          recorder.hit();
          contact = game.ball.p.clone();
        }
      },
      onCall(c) {
        if (c?.replay) {
          title = c.title;
          expect(recorder.begin()).toBe(true);
        }
      },
    });
    recorder = replay(game);
    game.setMode("match");
    game.startMatch();
    for (let i = 0; i < 100; i++) game.update(1 / 60);
    game.swing();
    game.setInput(1, 0);
    for (let i = 0; i < 600 && !title; i++) {
      if (game.serveTiming > 0.91) game.swing();
      game.update(1 / 60);
      recorder.record();
    }
    expect(title).toBe("BACKHAND WINNER");
    for (let i = 0; i < 70; i++) game.update(1 / 60);
    const live = rigs.rival.model.racquet.position.clone();
    const state = game.snapshot();
    const camera = new PerspectiveCamera(40, 1.6, 0.3, 900);
    const ball = new Mesh();
    expect(recorder.show(camera, ball)).toBe(true);
    expect(ball.position.distanceTo(contact)).toBeLessThan(0.1);
    expect(live.distanceTo(rigs.rival.model.racquet.position)).toBeGreaterThan(0.2);
    recorder.restore();
    expect(rigs.rival.model.racquet.position.distanceTo(live)).toBeLessThan(0.00001);
    expect(game.snapshot()).toEqual(state);
    const expectFacingNet = () => {
      expect(rigs.player.root.getWorldDirection(new Vector3()).z).toBeCloseTo(-1);
      expect(rigs.rival.root.getWorldDirection(new Vector3()).z).toBeCloseTo(1);
    };
    game.update(1 / 60);
    expectFacingNet();
    for (let i = 1; i < 110; i++) {
      game.update(1 / 60);
      if (recorder.show(camera, ball)) recorder.restore();
    }
    expect(game.phase).toBe("serve");
    expectFacingNet();
    expect(recorder.show(camera, ball)).toBe(false);
    ball.geometry.dispose();
    ball.material.dispose();
  } finally {
    Math.random = original;
    rigs.rival.dispose();
    rigs.player.dispose();
  }
});

test("the shipped Blender models contain valid faces and articulated joints", async () => {
  const file = Bun.file(new URL("../public/static/sets/gallery.mesh.gz", import.meta.url));
  const raw = Bun.gunzipSync(new Uint8Array(await file.arrayBuffer()));
  const figures = readGallery(raw.slice().buffer);
  expect(figures).toHaveLength(48);
  for (const [i, figure] of figures.entries()) {
    const tags = new Set(figure.attributes.joint.array);
    expect(tags.has(1)).toBe(true);
    if (i % 24 < 20) expect(tags.has(2) && tags.has(3)).toBe(true);
    expect(Math.max(...figure.index.array)).toBeLessThan(figure.attributes.position.count);
    figure.dispose();
  }
});
