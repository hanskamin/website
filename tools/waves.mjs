// Measure the spectrum of each release. The music page reads these files at
// the position of the YouTube player, so the bars move with the song itself.
//
//   node tools/waves.mjs                  every release without a file
//   node tools/waves.mjs --all            every release, again
//   node tools/waves.mjs <id>             one release
//   node tools/waves.mjs <id> <file>      one release, from a local audio file
//
// Needs ffmpeg. The YouTube audio also needs yt-dlp. A local file must start
// at the same moment as the YouTube video, or the bars will lead or lag.
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

// The reader in app/experience/waves.ts expects the same layout.
export const RATE = 22050;
export const FPS = 30;
export const BANDS = 32;
const WINDOW = 2048;
const LOW = 40;
const HIGH = 10000;
const RANGE = 42; // Decibels from a silent bar to a full bar.
const LIFT = 18; // The most gain a quiet band gets to fill its bar.

function decode(file) {
  const res = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-vn", "-ac", "1", "-ar", String(RATE), "-f", "f32le", "-"],
    { maxBuffer: 1 << 30 },
  );
  if (res.error) throw new Error("ffmpeg did not start: " + res.error.message);
  if (res.status !== 0) throw new Error("ffmpeg could not read " + file + "\n" + res.stderr);
  const bytes = res.stdout;
  return new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2).slice();
}

// In-place radix-2 transform of a complex signal.
function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const half = size >> 1;
    const step = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < half; k++) {
        const cos = Math.cos(step * k);
        const sin = Math.sin(step * k);
        const a = start + k;
        const b = a + half;
        const xr = re[b] * cos - im[b] * sin;
        const xi = re[b] * sin + im[b] * cos;
        re[b] = re[a] - xr;
        im[b] = im[a] - xi;
        re[a] += xr;
        im[a] += xi;
      }
    }
  }
}

/**
 * One row of band levels for each 1/30 s of sound. Each row is centred on its
 * own moment, so a drum hit lands in the frame where it is heard.
 */
export function analyse(samples) {
  const frames = Math.max(1, Math.ceil((samples.length / RATE) * FPS));
  const hann = Float32Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW));
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  const power = new Float64Array(WINDOW / 2 + 1);
  const hz = RATE / WINDOW;
  const edge = (i) => (LOW * (HIGH / LOW) ** (i / BANDS)) / hz;
  // Power between two fractional bins. The lowest bands are narrower than a bin.
  const at = (x) => {
    const i = Math.min(power.length - 2, Math.floor(x));
    return power[i] + (power[i + 1] - power[i]) * (x - i);
  };
  const between = (a, b) => {
    let sum = 0;
    for (let x = a; x < b; ) {
      const next = Math.min(b, Math.floor(x) + 1);
      sum += ((at(x) + at(next)) / 2) * (next - x);
      x = next;
    }
    return sum;
  };

  const db = new Float32Array(frames * BANDS);
  for (let f = 0; f < frames; f++) {
    const start = Math.round((f * RATE) / FPS) - WINDOW / 2;
    for (let i = 0; i < WINDOW; i++) {
      const s = start + i;
      re[i] = s >= 0 && s < samples.length ? samples[s] * hann[i] : 0;
      im[i] = 0;
    }
    fft(re, im);
    for (let i = 0; i < power.length; i++) power[i] = re[i] * re[i] + im[i] * im[i];
    for (let b = 0; b < BANDS; b++) {
      db[f * BANDS + b] = 10 * Math.log10(between(edge(b), edge(b + 1)) + 1e-12);
    }
  }

  // Scale each band to the loud moments of this song. A band that is almost
  // empty does not get more than LIFT, so hiss does not become a full bar.
  const tops = Array.from({ length: BANDS }, (_, b) => {
    const column = Float32Array.from({ length: frames }, (_, f) => db[f * BANDS + b]).sort();
    return column[Math.min(frames - 1, Math.floor(frames * 0.995))];
  });
  const loudest = Math.max(...tops);
  const out = new Uint8Array(frames * BANDS);
  for (let i = 0; i < out.length; i++) {
    const top = Math.max(tops[i % BANDS], loudest - LIFT);
    out[i] = Math.round(255 * Math.min(1, Math.max(0, (db[i] - top + RANGE) / RANGE)));
  }
  return { frames, data: out };
}

export function encode({ frames, data }) {
  const head = Buffer.alloc(8);
  head.writeUInt8(BANDS, 0);
  head.writeUInt8(FPS, 1);
  head.writeUInt32LE(frames, 4);
  return gzipSync(Buffer.concat([head, data]), { level: 9 });
}

function fetchAudio(id, dir) {
  const res = spawnSync(
    "yt-dlp",
    ["-q", "--no-playlist", "-f", "bestaudio", "-o", join(dir, "%(id)s.%(ext)s"), "--print", "after_move:filepath", "--", id],
    { encoding: "utf8" },
  );
  if (res.error) throw new Error("yt-dlp did not start: " + res.error.message);
  if (res.status !== 0) throw new Error("yt-dlp could not get " + id + "\n" + res.stderr);
  return res.stdout.trim().split("\n").pop();
}

function main() {
  const args = process.argv.slice(2);
  const all = args[0] === "--all";
  const [only, local] = all ? [] : args;
  const source = readFileSync("app/experience/content.ts", "utf8");
  const list = source.slice(source.indexOf("RELEASES"), source.indexOf("];"));
  const ids = [...list.matchAll(/id: "([^"]+)"/g)].map((m) => m[1]);
  if (only && !ids.includes(only)) throw new Error(only + " is not in RELEASES");

  const dest = "public/static/waves";
  mkdirSync(dest, { recursive: true });
  const tmp = mkdtempSync(join(tmpdir(), "waves-"));
  let failed = 0;
  try {
    for (const id of only ? [only] : ids) {
      const file = join(dest, id + ".gz");
      if (!only && !all && existsSync(file)) continue;
      try {
        const samples = decode(local ?? fetchAudio(id, tmp));
        const result = analyse(samples);
        writeFileSync(file, encode(result));
        console.log(id, (samples.length / RATE).toFixed(1) + " s", result.frames + " frames");
      } catch (err) {
        failed++;
        console.error(id, "failed:", err.message);
      }
    }
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split(/[\\/]/).pop())) main();
