import { expect, test } from "bun:test";
import { gunzipSync } from "node:zlib";
import { analyse, encode, BANDS, FPS, RATE } from "./waves.mjs";

// The band that contains a frequency, for 40 Hz to 10 kHz on a log scale.
const band = (hz) => Math.floor((BANDS * Math.log(hz / 40)) / Math.log(250));

test("a burst of sound lands in the frames where it is heard", () => {
  // Silence, then 110 Hz from 2.0 s to 2.1 s, then 3 kHz from 3.5 s to 3.6 s.
  const samples = new Float32Array(RATE * 5);
  for (let i = 0; i < samples.length; i++) {
    const t = i / RATE;
    if (t >= 2 && t < 2.1) samples[i] = 0.8 * Math.sin(2 * Math.PI * 110 * t);
    if (t >= 3.5 && t < 3.6) samples[i] = 0.5 * Math.sin(2 * Math.PI * 3000 * t);
  }
  const { frames, data } = analyse(samples);
  expect(frames).toBe(5 * FPS);
  const level = (seconds, hz) => data[Math.round(seconds * FPS) * BANDS + band(hz)];

  expect(level(2.05, 110)).toBeGreaterThan(200);
  expect(level(1.9, 110)).toBe(0);
  expect(level(2.25, 110)).toBe(0);
  expect(level(2.05, 3000)).toBe(0);

  expect(level(3.55, 3000)).toBeGreaterThan(200);
  expect(level(3.4, 3000)).toBe(0);
  expect(level(3.75, 3000)).toBe(0);
});

test("the file has the layout that the page reads", () => {
  const result = analyse(new Float32Array(RATE));
  const bytes = gunzipSync(encode(result));
  expect(bytes.readUInt8(0)).toBe(BANDS);
  expect(bytes.readUInt8(1)).toBe(FPS);
  expect(bytes.readUInt32LE(4)).toBe(result.frames);
  expect(bytes.length).toBe(8 + result.frames * BANDS);
});
