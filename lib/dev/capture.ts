// N7: dev-only real-audio capture. Keeps a copy of the 16 kHz mono Int16 PCM that the live STT session
// already sends to Deepgram, so a take can be saved as a labelled test clip under fixtures/audio/.
//
// Off in production builds: CAPTURE_BUILD is false there (Next inlines NODE_ENV), so nothing is kept and
// the panel never renders. In `next dev` it is still off unless the page is opened with ?capture=1.
// Nothing leaves the device except through the dev-only /api/dev/capture route, which 404s in production.

export const CAPTURE_BUILD = process.env.NODE_ENV !== "production";
export const CAPTURE_RATE = 16_000;
/** The one length limit for a captured clip: the buffer, the panel, the dev route and the label file all use it. */
export const MAX_CLIP_MS = 6 * 60_000;
export const MAX_CLIP_BYTES = (MAX_CLIP_MS / 1000) * CAPTURE_RATE * 2; // 16-bit mono samples, no header

let chunks: ArrayBuffer[] = [];
let bytes = 0;
let over = false;
let on = false;

export function captureRequested(): boolean {
  if (!CAPTURE_BUILD || typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("capture") === "1";
}

/** Called when a live session starts: drop the last take's audio and decide whether to keep this one. */
export function captureReset() {
  chunks = [];
  bytes = 0;
  over = false;
  on = captureRequested();
}

/** One chunk from the PCM worklet. Copied: the live session may transfer or reuse the buffer. */
/** Stops keeping audio once the take passes MAX_CLIP_MS, so a long take can't grow the buffer without limit. */
export function capturePush(pcm: ArrayBuffer) {
  if (!on || over) return;
  if (bytes + pcm.byteLength > MAX_CLIP_BYTES) {
    over = true;
    return;
  }
  chunks.push(pcm.slice(0));
  bytes += pcm.byteLength;
}

export function capturedMs(): number {
  return Math.round((bytes / 2 / CAPTURE_RATE) * 1000);
}

/** True when the take ran past MAX_CLIP_MS: what was kept is only the start, so it must not be saved as a clip. */
export function captureOverLimit(): boolean {
  return over;
}

/** The captured take as a 16 kHz mono 16-bit PCM WAV (header + the samples, nothing else). */
export function capturedWav(): Blob | null {
  if (!chunks.length) return null;
  return pcmToWav(chunks, CAPTURE_RATE);
}

export function pcmToWav(parts: ArrayBuffer[], rate: number): Blob {
  const bytes = parts.reduce((n, c) => n + c.byteLength, 0);
  const h = new DataView(new ArrayBuffer(44));
  const tag = (o: number, s: string) => [...s].forEach((ch, i) => h.setUint8(o + i, ch.charCodeAt(0)));
  tag(0, "RIFF");
  h.setUint32(4, 36 + bytes, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  h.setUint32(16, 16, true);
  h.setUint16(20, 1, true); // PCM
  h.setUint16(22, 1, true); // mono
  h.setUint32(24, rate, true);
  h.setUint32(28, rate * 2, true);
  h.setUint16(32, 2, true);
  h.setUint16(34, 16, true);
  tag(36, "data");
  h.setUint32(40, bytes, true);
  return new Blob([h.buffer, ...parts], { type: "audio/wav" });
}
