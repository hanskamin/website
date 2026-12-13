// Run with bun test tools/match.test.mjs. These tests use the actual meshes
// and game loop without a renderer, canvas or browser.
import { expect, test } from "bun:test";
import { Vector3 } from "three";
import { Game, pointLabels } from "../app/experience/three/game.ts";
import { createPlayers } from "../app/experience/three/players.ts";
import { PLAYER_SCALE } from "../app/experience/three/constants.ts";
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
