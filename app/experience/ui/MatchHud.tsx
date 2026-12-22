"use client";

import { Button, GlassLink } from "./Controls";
import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { useCallback, useEffect, useRef, useState } from "react";
import type { WorldHandle } from "../three/world";
import type { Call, GameSnapshot } from "../three/game";

const STICK_R = 54;

export default function MatchHud({
  world,
  snap,
  call,
  failed,
}: {
  world: WorldHandle | null;
  snap: GameSnapshot | null;
  call: Call | null;
  failed: boolean;
}) {
  const [paused, setPaused] = useState(false);
  const timing = useRef<HTMLDivElement>(null);
  const [shot, setShot] = useState("Swing");
  const [touch, setTouch] = useState(false);
  const [knob, setKnob] = useState<{ ox: number; oy: number; dx: number; dy: number } | null>(null);
  const stick = useRef<{ id: number; ox: number; oy: number } | null>(null);
  const keys = useRef({ l: false, r: false, u: false, d: false });

  const inMatch = snap?.mode === "match";
  const phase = inMatch ? snap.phase : "idle";
  const started = inMatch && phase !== "idle" && phase !== "over";
  const live = started && !paused;
  const pause = useCallback(
    (value: boolean) => {
      if (!world) return;
      world.game.paused = value;
      world.sfx.setActive(!value);
      stick.current = null;
      setKnob(null);
      setPaused(value);
    },
    [world],
  );

  useEffect(() => {
    if (!started) return;
    const blur = () => pause(true);
    const key = (e: KeyboardEvent) => {
      if (e.code === "KeyP" && !e.repeat) pause(!paused);
    };
    window.addEventListener("blur", blur);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("blur", blur);
      window.removeEventListener("keydown", key);
    };
  }, [started, paused, pause]);

  useEffect(() => {
    if (!live || !world || (phase !== "toss" && phase !== "rally")) return;
    let last = "";
    let frame = 0;
    const tick = () => {
      if (phase === "rally") {
        const hint = world.game.shotHint;
        if (hint !== last) {
          last = hint;
          setShot(hint);
        }
      }
      if (timing.current) timing.current.style.left = world.game.serveTiming * 100 + "%";
      frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [phase, world, live]);

  useEffect(() => {
    setTouch(window.matchMedia("(pointer: coarse)").matches);
  }, []);

  const swing = useCallback(() => world?.game.swing(), [world]);

  // Keyboard: WASD or arrows to move, Space to toss, serve and swing.
  useEffect(() => {
    if (!world || !live) return;
    const k = keys.current;
    const push = () => world.game.setInput((k.r ? 1 : 0) - (k.l ? 1 : 0), (k.u ? 1 : 0) - (k.d ? 1 : 0));
    const set = (e: KeyboardEvent, down: boolean) => {
      if (
        down &&
        (e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement) &&
        (e.code === "Space" || e.code === "Enter")
      )
        return;
      switch (e.code) {
        case "KeyA":
        case "ArrowLeft":
          k.l = down;
          break;
        case "KeyD":
        case "ArrowRight":
          k.r = down;
          break;
        case "KeyW":
        case "ArrowUp":
          k.u = down;
          break;
        case "KeyS":
        case "ArrowDown":
          k.d = down;
          break;
        case "Space":
        case "Enter":
        case "KeyJ":
          if (down && !e.repeat) world.game.swing();
          break;
        default:
          return;
      }
      e.preventDefault();
      push();
    };
    const onDown = (e: KeyboardEvent) => set(e, true);
    const onUp = (e: KeyboardEvent) => set(e, false);
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    return () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      k.l = k.r = k.u = k.d = false;
      world.game.setInput(0, 0);
    };
  }, [world, live]);

  const start = () => {
    if (!world) return;
    setShot("Swing");
    world.sfx.unlock();
    world.sfx.setActive(true);
    world.game.startMatch();
  };

  // Touch: the left half of the screen is a floating stick, the right half swings.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!world) return;
    if (e.pointerType === "mouse") {
      if (e.button === 0) swing();
      return;
    }
    if (e.clientX < window.innerWidth * 0.5 && !stick.current) {
      stick.current = { id: e.pointerId, ox: e.clientX, oy: e.clientY };
      e.currentTarget.setPointerCapture(e.pointerId);
      setKnob({ ox: e.clientX, oy: e.clientY, dx: 0, dy: 0 });
    } else {
      swing();
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = stick.current;
    if (!world || !s || s.id !== e.pointerId) return;
    let dx = e.clientX - s.ox;
    let dy = e.clientY - s.oy;
    const len = Math.hypot(dx, dy);
    if (len > STICK_R) {
      dx = (dx / len) * STICK_R;
      dy = (dy / len) * STICK_R;
    }
    const dead = len < 8 ? 0 : 1;
    world.game.setInput((dx / STICK_R) * dead, (-dy / STICK_R) * dead);
    setKnob({ ox: s.ox, oy: s.oy, dx, dy });
  };
  const onPointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const s = stick.current;
    if (!s || s.id !== e.pointerId) return;
    stick.current = null;
    world?.game.setInput(0, 0);
    setKnob(null);
  };

  const act = touch ? "Tap right" : "Press Space";
  const hint =
    phase === "serve"
      ? `${act} to toss the ball.${snap?.serveNo === 2 ? " Second serve." : ""}`
      : phase === "toss"
        ? `${act} in the green zone. Hold left or right to aim.`
        : phase === "rally"
          ? shot === "Smash"
            ? "Get under the lob. Press Space to smash."
            : shot === "Volley"
              ? "Press Space before the bounce to volley. Hold back for a drop volley."
              : "Move to the bounce or close in to volley. Hold a direction to aim."
          : "";

  const won = snap?.winner === "player";
  const pressure =
    snap && !snap.winner && snap.points.player >= 3 && snap.points.player > snap.points.rival
      ? "Championship point"
      : snap && !snap.winner && snap.points.rival >= 3 && snap.points.rival > snap.points.player
        ? "Break point"
        : null;

  return (
    <div className="match">
      {live && (
        <div
          className="touch-layer"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerEnd}
          onPointerCancel={onPointerEnd}
        />
      )}

      {inMatch && phase !== "idle" && (
        <div className="scorebug" role="status" aria-live="polite">
          <div className="sb-head">
            <span>Fifth set</span>
            <span>Games</span>
            <span>Points</span>
          </div>
          <div className="sb-row">
            <span className="sb-name">
              <i /> CPU
            </span>
            <span className="sb-games">{snap.games.rival}</span>
            <span className="sb-pts">{snap.labels.rival}</span>
          </div>
          <div className="sb-row">
            <span className="sb-name">
              <i className="on" /> You
            </span>
            <span className="sb-games">{snap.games.player}</span>
            <span className="sb-pts">{snap.labels.player}</span>
          </div>
          {pressure && <div className="sb-pressure">{pressure}</div>}
        </div>
      )}

      {live && (
        <Button
          material="tinted"
          className="pause"
          aria-label="Pause match"
          title="Pause match (P)"
          onClick={() => pause(true)}
        >
          <svg width="18" height="18" viewBox="0 0 18 18" fill="currentColor">
            <rect x="4" y="2" width="3.5" height="14" rx="1" />
            <rect x="10.5" y="2" width="3.5" height="14" rx="1" />
          </svg>
        </Button>
      )}
      {paused && (
        <div className="card" role="dialog" aria-label="Match paused">
          <h1>Match paused</h1>
          <div className="card-actions">
            <Button material="tinted" className="btn btn-primary" onClick={() => pause(false)}>
              Resume
            </Button>
            <GlassLink href="/" className="btn">
              Leave match
            </GlassLink>
          </div>
        </div>
      )}
      {live && phase === "toss" && (
        <div className="serve-meter" aria-label="Serve timing">
          <div ref={timing} />
        </div>
      )}
      {live && call && (
        <div
          className={`call call-${call.tone}`}
          role="status"
          aria-live="assertive"
          key={call.title + call.sub}
        >
          {call.replay && <span className="replay-label">Replay</span>}
          <strong>{call.title}</strong>
          <span>{call.sub}</span>
        </div>
      )}

      {live && hint && !call && !touch && <p className="hint">{hint}</p>}

      {live && touch && phase !== "point" && (
        <>
          <div
            className={knob ? "stick" : "stick stick-rest"}
            style={knob ? { left: knob.ox, top: knob.oy } : undefined}
          >
            <i
              data-glass-host=""
              style={knob ? { transform: `translate(${knob.dx}px, ${knob.dy}px)` } : undefined}
            >
              <GlassLayer material="tinted" pull={false} swell={false} />
            </i>
            {!knob && <span>Move</span>}
          </div>
          <div className="swing-pad" aria-hidden="true" data-glass-host="">
            <GlassLayer material="tinted" pull={false} swell={false} />
            {phase === "serve" ? "Toss" : phase === "toss" ? "Serve" : shot}
          </div>
        </>
      )}

      {phase === "idle" && (
        <div className="card match-intro" role="dialog" aria-label="Play match">
          <p className="kicker">
            Wimbledon <span>6 July 2008</span>
          </p>
          <h1>The final</h1>
          {failed ? (
            <p className="prose">
              This browser cannot start 3D graphics, so the match cannot be played here.
            </p>
          ) : (
            <>
              <p className="prose">You lead 8–7 in the fifth set. Hold serve to win the title.</p>
              <ul className="controls">
                <li>
                  <b>Move</b>
                  {touch ? "Drag on the left" : "W A S D or arrow keys"}
                </li>
                <li>
                  <b>Serve</b>
                  {touch ? "Tap right to toss, then again to hit" : "Press Space to toss, then again to hit"}
                </li>
                <li>
                  <b>Swing</b>
                  {touch ? "Tap the right side" : "Space or click"}
                </li>
                <li>
                  <b>Aim</b>
                  Hold a direction as you swing. If you hold none, the ball goes to the backhand
                </li>
                <li>
                  <b>At net</b>
                  Swing before the bounce to volley. Swing at a high lob to smash.
                </li>
              </ul>
              <div className="card-actions">
                <Button material="tinted" className="btn btn-primary" onClick={start} disabled={!world}>
                  {world ? "Serve it out" : "Loading…"}
                </Button>
                <GlassLink href="/" className="btn">
                  Back
                </GlassLink>
              </div>
            </>
          )}
        </div>
      )}

      {phase === "over" && (
        <div className="card card-result" role="dialog" aria-label="Result">
          <p className="kicker">{won ? "6–4, 6–4, 6–7, 6–7, 9–7" : "Eight games all"}</p>
          <h1>{won ? "Game, set and match!" : "Game, CPU"}</h1>
          <p className="prose">
            {won
              ? "You held serve to take the title at Centre Court."
              : "Your opponent broke your serve on Centre Court. The fifth set goes on."}
          </p>
          <div className="card-actions">
            <Button material="tinted" className="btn btn-primary" onClick={start}>
              Play again
            </Button>
            <GlassLink href="/" className="btn">
              Back to Centre Court
            </GlassLink>
          </div>
        </div>
      )}
    </div>
  );
}
