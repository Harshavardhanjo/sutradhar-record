// "Before you start" checks, all on the device (nothing is sent anywhere):
//   light: brightness of the face vs the background and left vs right half of the face, from the camera frame;
//   sound: the room's background level and whether the mic hears anything, from the mic stream.
// The rules are pure functions (unit-tested); measureLuma/MicMeter do the browser sampling.
import type { FaceBox } from "./framing";

export type CheckStatus = "ok" | "warn" | "wait";
export type CheckRow = { status: CheckStatus; text: string };

/** Average brightness (0–255, Rec.601 luma) of the face box, the rest of the frame, and each half of the face. */
export type LumaStats = { face: number; bg: number; left: number; right: number };

export function lightingCheck(s: LumaStats | null): CheckRow {
  if (!s) return { status: "wait", text: "Checking the light on your face…" };
  if (s.face < 60) return { status: "warn", text: "Too dark on your face. Add a light in front of you." };
  if (s.face > 235) return { status: "warn", text: "Your face is washing out. Move back from the light." };
  if (s.bg - s.face > 45) return { status: "warn", text: "The light is behind you. Turn to face the window or lamp." };
  if (Math.abs(s.left - s.right) > 40) return { status: "warn", text: "One side of your face is in shadow. Turn a little toward the light." };
  return { status: "ok", text: "Even light on your face" };
}

/** Sound check from recent mic levels in dBFS (about 10 per second, the last few seconds). */
export function soundCheck(dbfs: number[]): CheckRow {
  if (dbfs.length < 15) return { status: "wait", text: "Listening to the room…" };
  const sorted = [...dbfs].sort((a, b) => a - b);
  const floor = sorted[Math.floor(sorted.length * 0.2)];
  const peak = sorted[sorted.length - 1];
  if (peak < -70) return { status: "warn", text: "Can't hear the mic. Check it's plugged in and allowed." };
  if (floor > -42) return { status: "warn", text: "It's noisy here. Find a quieter spot, or use a lapel mic." };
  return { status: "ok", text: "Quiet enough to record" };
}

/** Sample the current video frame (downscaled) and measure light on the face. Raw frame coordinates. */
export function measureLuma(video: HTMLVideoElement, face: FaceBox, canvas: HTMLCanvasElement): LumaStats | null {
  const W = 64;
  const H = 36;
  if (!video.videoWidth) return null;
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.drawImage(video, 0, 0, W, H);
  const d = ctx.getImageData(0, 0, W, H).data;
  const fx0 = Math.max(0, Math.floor(face.x * W));
  const fx1 = Math.min(W, Math.ceil((face.x + face.w) * W));
  const fy0 = Math.max(0, Math.floor(face.y * H));
  const fy1 = Math.min(H, Math.ceil((face.y + face.h) * H));
  const mid = (fx0 + fx1) / 2;
  let f = 0, fn = 0, b = 0, bn = 0, l = 0, ln = 0, r = 0, rn = 0;
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const luma = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      if (x >= fx0 && x < fx1 && y >= fy0 && y < fy1) {
        f += luma;
        fn++;
        if (x < mid) {
          l += luma;
          ln++;
        } else {
          r += luma;
          rn++;
        }
      } else {
        b += luma;
        bn++;
      }
    }
  if (!fn || !bn) return null;
  return { face: f / fn, bg: b / bn, left: ln ? l / ln : f / fn, right: rn ? r / rn : f / fn };
}

/** Mic level meter for the sound check (Web Audio analyser on the camera/mic stream). */
export class MicMeter {
  private ctx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private buf = new Float32Array(1024);
  readonly samples: number[] = [];

  start(stream: MediaStream) {
    if (!stream.getAudioTracks().length) return false;
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    const src = this.ctx.createMediaStreamSource(stream);
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    src.connect(this.analyser);
    this.ctx.resume().catch(() => {});
    return true;
  }
  get suspended() {
    return this.ctx?.state === "suspended";
  }
  resume() {
    return this.ctx?.resume();
  }
  /** Take one reading (dBFS) into the rolling window (last ~4 s at 10 Hz). */
  sample() {
    if (!this.analyser || this.suspended) return;
    this.analyser.getFloatTimeDomainData(this.buf);
    let sum = 0;
    for (const v of this.buf) sum += v * v;
    const rms = Math.sqrt(sum / this.buf.length);
    this.samples.push(20 * Math.log10(Math.max(rms, 1e-6)));
    if (this.samples.length > 40) this.samples.shift();
  }
  stop() {
    this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.analyser = null;
  }
}
