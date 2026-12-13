"use client";

import { useCallback, useRef } from "react";
import type { MusicPlayer } from "../useYouTube";
import { useSpectrum } from "../useSpectrum";
import { BANDS } from "../waves";

// Bass, middle and treble.
const SPLIT = [0, 10, 21, BANDS];

/** Three small bars that follow the song from any page. */
export default function LiveEq({ music }: { music: MusicPlayer }) {
  const ref = useRef<HTMLSpanElement>(null);
  const paint = useCallback((levels: Float32Array) => {
    const bars = ref.current?.children;
    if (!bars) return;
    for (let i = 0; i < 3; i++) {
      let sum = 0;
      for (let b = SPLIT[i]; b < SPLIT[i + 1]; b++) sum += levels[b];
      const level = sum / (SPLIT[i + 1] - SPLIT[i]);
      (bars[i] as HTMLElement).style.transform = `scaleY(${(0.16 + 0.84 * level).toFixed(3)})`;
    }
  }, []);
  useSpectrum(music, paint);
  return (
    <span className="eq" ref={ref} aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}
