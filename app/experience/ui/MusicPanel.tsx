"use client";

import { Button, GlassLink } from "./Controls";
import { RangeSlider } from "@/components/liquid-glass/controls/RangeSlider";
import { RELEASES, fmtTime } from "../content";
import type { MusicPlayer } from "../useYouTube";

type MusicSliderProps = {
  graphics: boolean;
  label: string;
  value: number;
  onChange: (value: number) => void;
  max?: number;
  step?: number;
};

function MusicSlider({ graphics, label, value, onChange, max = 100, step = 1 }: MusicSliderProps) {
  if (!graphics) {
    return (
      <input
        type="range"
        aria-label={label}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(e.target.valueAsNumber)}
      />
    );
  }
  return (
    <RangeSlider
      label={label}
      value={value}
      onChange={onChange}
      max={max}
      step={step}
      size="sm"
      theme="dark"
      color="#ffd397"
      restFrost={0.7}
      showValue={false}
    />
  );
}

export default function MusicPanel({ music, graphics }: { music: MusicPlayer; graphics: boolean }) {
  const r = RELEASES[music.index];

  return (
    <>
      <p className="lede">
        {music.unavailable && <span role="status">Player unavailable. </span>}
        <GlassLink
          size="sm"
          href={`https://www.youtube.com/watch?v=${r.id}`}
          target="_blank"
          rel="noreferrer"
        >
          Listen on YouTube{" "}
          <svg
            width="13"
            height="13"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
            style={{ display: "inline" }}
          >
            <path d="M3 13 13 3 M4 3H13V12" stroke="currentColor" strokeWidth="1.5" />
          </svg>
        </GlassLink>
      </p>

      <section className="now" aria-label="Now playing">
        <div className="now-main">
          {music.playing && <p className="label">Now playing</p>}
          <h2 className="now-title">{r.title}</h2>
          <p className="now-meta">Hans · {r.year}</p>

          <div className="seek">
            <span>{fmtTime(music.time)}</span>
            <MusicSlider
              graphics={graphics}
              label="Seek"
              max={music.duration || 1}
              step={0.1}
              value={Math.min(music.time, music.duration || 1)}
              onChange={music.seek}
            />
            <span>{fmtTime(music.duration)}</span>
          </div>

          <div className="transport">
            <Button className="tbtn" onClick={music.prev} aria-label="Previous track">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <rect x="5" y="5" width="3" height="14" fill="currentColor" />
                <path d="M20 5 L10 12 L20 19 Z" fill="currentColor" />
              </svg>
            </Button>
            <Button
              material="tinted"
              className="tbtn tbtn-play"
              onClick={music.toggle}
              aria-label={music.playing ? "Pause" : "Play"}
            >
              {music.playing ? (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <rect x="6" y="4" width="4" height="16" fill="currentColor" />
                  <rect x="14" y="4" width="4" height="16" fill="currentColor" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
                  <path d="M7 4 L20 12 L7 20 Z" fill="currentColor" />
                </svg>
              )}
            </Button>
            <Button className="tbtn" onClick={music.next} aria-label="Next track">
              <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path d="M4 5 L14 12 L4 19 Z" fill="currentColor" />
                <rect x="16" y="5" width="3" height="14" fill="currentColor" />
              </svg>
            </Button>
            <div className="volume">
              <span aria-hidden="true">Vol</span>
              <MusicSlider
                graphics={graphics}
                label="Volume"
                value={music.volume}
                onChange={music.setVolume}
              />
            </div>
          </div>
        </div>
      </section>

      <section aria-label="Releases">
        <h2 className="section-title">
          Releases <span>{RELEASES.length}</span>
        </h2>
        <ol className="releases">
          {RELEASES.map((rel, i) => {
            const active = i === music.index;
            return (
              <li key={rel.id}>
                <Button
                  material="tinted"
                  className={active ? "release selected" : "release"}
                  pull={false}
                  aria-current={active ? "true" : undefined}
                  onClick={() => music.select(i)}
                >
                  <span className="release-no">
                    {active && music.playing ? "▸" : String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="release-title">{rel.title}</span>
                  <span className="release-dur">{fmtTime(rel.duration)}</span>
                  <span className="release-year">{rel.year}</span>
                </Button>
              </li>
            );
          })}
        </ol>
      </section>
    </>
  );
}
