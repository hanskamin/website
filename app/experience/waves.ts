// Band levels that tools/waves.mjs measured from each release.
export const BANDS = 32;

export type Waves = { fps: number; frames: number; data: Uint8Array };

/** Fetch a gzip file. Some hosts inflate it on the way, so check the header. */
export async function fetchGzip(url: string) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(res.statusText);
  const buffer = await res.arrayBuffer();
  const head = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength));
  if (head[0] !== 31 || head[1] !== 139) return buffer;
  const stream = new Blob([buffer]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Response(stream).arrayBuffer();
}

const cache = new Map<string, Promise<Waves | null>>();

/** Resolves to null when a release has no measurement. */
export function loadWaves(id: string) {
  let entry = cache.get(id);
  if (!entry) {
    entry = fetchGzip("/static/waves/" + id + ".gz")
      .then((buffer) => {
        const view = new DataView(buffer);
        const frames = view.getUint32(4, true);
        if (view.getUint8(0) !== BANDS || buffer.byteLength < 8 + frames * BANDS) return null;
        return { fps: view.getUint8(1), frames, data: new Uint8Array(buffer, 8, frames * BANDS) };
      })
      .catch(() => null);
    cache.set(id, entry);
  }
  return entry;
}

/** Levels from 0 to 1 at `time` seconds, blended between the two nearest rows. */
export function sampleWaves(waves: Waves, time: number, out: Float32Array) {
  const at = Math.min(waves.frames - 1, Math.max(0, time * waves.fps));
  const a = Math.floor(at);
  const b = Math.min(waves.frames - 1, a + 1);
  const mix = at - a;
  for (let i = 0; i < BANDS; i++) {
    const lo = waves.data[a * BANDS + i];
    out[i] = (lo + (waves.data[b * BANDS + i] - lo) * mix) / 255;
  }
}
