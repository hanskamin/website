"use client";

import { useEffect, useRef, useState } from "react";
import { RELEASES } from "./content";
import type { MusicPlayer } from "./useYouTube";
import { BANDS, loadWaves, sampleWaves, type Waves } from "./waves";

const FALL = 3.2; // Bar heights per second. A bar rises at once and falls at this rate.

/**
 * Calls `paint` with the band levels of the sound that is audible now. The
 * levels come from the measured file at the position of the player. With no
 * sound, or no file for the release, every level is 0.
 */
export function useSpectrum(music: MusicPlayer, paint: (levels: Float32Array) => void) {
  const id = RELEASES[music.index].id;
  const { playing, position } = music;
  const [waves, setWaves] = useState<{ id: string; waves: Waves | null } | null>(null);
  const levels = useRef(new Float32Array(BANDS));
  const target = useRef(new Float32Array(BANDS));

  useEffect(() => {
    let current = true;
    loadWaves(id).then((w) => {
      if (current) setWaves({ id, waves: w });
    });
    return () => {
      current = false;
    };
  }, [id]);

  const data = waves?.id === id ? waves.waves : null;
  useEffect(() => {
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      const time = still ? null : position();
      if (time !== null && data) sampleWaves(data, time, target.current);
      else target.current.fill(0);
      let moving = false;
      for (let i = 0; i < BANDS; i++) {
        const level = Math.max(target.current[i], levels.current[i] - FALL * dt);
        levels.current[i] = level;
        if (level > 0) moving = true;
      }
      paint(levels.current);
      // Rest when the bars are flat and nothing plays.
      raf = !still && ((playing && data) || moving) ? requestAnimationFrame(frame) : 0;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [data, playing, position, paint]);
}
