"use client";

import { GlassLayer } from "@/components/liquid-glass/glass-layer";
import { useCallback, useEffect, useRef, useState } from "react";
import { RELEASES } from "../content";
import type { MusicPlayer } from "../useYouTube";
import { useSpectrum } from "../useSpectrum";
import { BANDS } from "../waves";

// YouTube cover art, largest first. The last one has black bars to crop.
const SIZES = ["maxresdefault", "hq720", "hqdefault"];
const BARS = BANDS * 2;

/** The cover of the current release, with its spectrum along the lower edge. */
export default function Artwork({ music }: { music: MusicPlayer }) {
  const index = music.index;
  const release = RELEASES[index];
  const [art, setArt] = useState({ id: release.id, size: 0, loaded: false });
  const shown = art.id === release.id ? art : { id: release.id, size: 0, loaded: false };
  const src =
    shown.size < SIZES.length ? `https://i.ytimg.com/vi/${release.id}/${SIZES[shown.size]}.jpg` : null;

  // A concert photograph stands in when YouTube has no cover.
  const photo = `/_next/image?url=%2Fstatic%2Fimages%2Fconcert${[2, 0, 4, 3, 1][index % 5]}.jpeg&w=1200&q=75`;

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const last = useRef<Float32Array | null>(null);
  const paint = useCallback((levels: Float32Array) => {
    last.current = levels;
    const canvas = canvasRef.current;
    const c = canvas?.getContext("2d");
    if (!canvas || !c) return;
    const { width, height } = canvas;
    c.clearRect(0, 0, width, height);
    const pitch = width / (BARS + 1);
    const bar = Math.max(1, pitch * 0.56);
    const floor = Math.max(2, height * 0.012);
    c.fillStyle = "#fff1d6";
    c.beginPath();
    for (let i = 0; i < BARS; i++) {
      // Bass in the middle, treble at both edges.
      const level = levels[i < BANDS ? BANDS - 1 - i : i - BANDS];
      const h = floor + level ** 1.5 * (height - floor);
      c.roundRect(pitch * (i + 0.5) + (pitch - bar) / 2, height - h, bar, h, bar / 2);
    }
    c.fill();
  }, []);
  useSpectrum(music, paint);

  // Match the canvas to the screen pixels of the artwork.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const fit = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
      paint(last.current ?? new Float32Array(BANDS));
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [paint]);

  const imageRef = useRef<HTMLImageElement>(null);
  const settle = (img: HTMLImageElement) =>
    setArt(
      img.naturalWidth
        ? { id: release.id, size: shown.size, loaded: true }
        : { id: release.id, size: shown.size + 1, loaded: false },
    );
  // The first image can finish before React attaches its handlers.
  useEffect(() => {
    const img = imageRef.current;
    if (img?.complete) settle(img);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src]);
  const className = (shown.loaded ? "loaded" : "") + (shown.size === 2 ? " barred" : "");

  return (
    <div className="album">
      <div className="album-glow" aria-hidden="true">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        {src && <img key={src} className={className} src={src} alt="" />}
      </div>
      <button
        type="button"
        className={`album-art${music.playing ? " is-playing" : ""}`}
        style={src ? undefined : { backgroundImage: `url("${photo}")` }}
        onClick={music.toggle}
        aria-label={`${music.playing ? "Pause" : "Play"} ${release.title}`}
      >
        {src && (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            key={src}
            ref={imageRef}
            className={className}
            src={src}
            alt=""
            onLoad={(e) => settle(e.currentTarget)}
            onError={(e) => settle(e.currentTarget)}
          />
        )}
        <canvas ref={canvasRef} className="album-waves" aria-hidden="true" />
        <span className="album-play" data-glass-host="" aria-hidden="true">
          <GlassLayer material="tinted" pull={false} />
          <svg viewBox="0 0 24 24" width="30" height="30">
            <path d="M8 5 L20 12 L8 19 Z" fill="currentColor" />
          </svg>
        </span>
      </button>
    </div>
  );
}
