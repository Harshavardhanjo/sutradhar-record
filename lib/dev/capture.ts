// N7: dev-only real-audio capture. Keeps a copy of the 16 kHz mono Int16 PCM that the live STT session
// already sends to Deepgram, so a take can be saved as a labelled test clip under fixtures/audio/.
//
// Off in production builds: CAPTURE_BUILD is false there (Next inlines NODE_ENV), so nothing is kept and
// the panel never renders. In `next dev` it is still off unless the page is opened with ?capture=1.
// Nothing leaves the device except through the dev-only /api/dev/capture route, which 404s in production.

export const CAPTURE_BUILD = process.env.NODE_ENV !== "production";
export const CAPTURE_RATE = 16_000;

let chunks: ArrayBuffer[] = [];
let on = false;

export function captureRequested(): boolean {
  if (!CAPTURE_BUILD || typeof window === "undefined") return false;
  return new URLSearchParams(window.location.search).get("capture") === "1";
}

/** Called when a live session starts: drop the last take's audio and decide whether to keep this one. */
export function captureReset() {
  chunks = [];
  on = captureRequested();
}

/** One chunk from the PCM worklet. Copied: the live session may transfer or reuse the buffer. */
export function capturePush(pcm: ArrayBuffer) {
  if (on) chunks.push(pcm.slice(0));
}

export function capturedMs(): number {
  return Math.round((chunks.reduce((n, c) => n + c.byteLength, 0) / 2 / CAPTURE_RATE) * 1000);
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
