"use client";
// Mic/camera permission flow with fallbacks (FOUNDATION M2).

export type MediaResult =
  | { ok: true; stream: MediaStream; video: boolean }
  | { ok: false; reason: "denied" | "no-device" | "insecure" | "unsupported" | "other"; message: string };

const AUDIO: MediaTrackConstraints = { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 };

function explain(e: unknown): MediaResult {
  const name = (e as { name?: string })?.name ?? "";
  if (name === "NotAllowedError" || name === "SecurityError")
    return {
      ok: false,
      reason: "denied",
      message: "Mic permission is blocked. Tap the lock icon in the address bar → Permissions → allow Microphone (and Camera), then reload.",
    };
  if (name === "NotFoundError" || name === "OverconstrainedError")
    return { ok: false, reason: "no-device", message: "No microphone found on this device." };
  return { ok: false, reason: "other", message: `Couldn't open the mic (${name || "unknown error"}).` };
}

export async function getMedia(opts: { video: boolean; facing?: "user" | "environment" }): Promise<MediaResult> {
  if (typeof window !== "undefined" && !window.isSecureContext)
    return { ok: false, reason: "insecure", message: "The mic needs a secure (https) page." };
  if (!navigator.mediaDevices?.getUserMedia)
    return { ok: false, reason: "unsupported", message: "This browser can't record. Please use Chrome." };
  if (opts.video) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: AUDIO,
        video: { facingMode: opts.facing ?? "user", width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30, max: 30 } },
      });
      return { ok: true, stream, video: true };
    } catch (e) {
      const name = (e as { name?: string })?.name;
      // camera denied/missing → fall back to audio-only
      if (name !== "NotAllowedError") {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
          return { ok: true, stream, video: false };
        } catch (e2) {
          return explain(e2);
        }
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
        return { ok: true, stream, video: false };
      } catch {
        return explain(e);
      }
    }
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: AUDIO });
    return { ok: true, stream, video: false };
  } catch (e) {
    return explain(e);
  }
}

export function stopStream(s?: MediaStream | null) {
  s?.getTracks().forEach((t) => t.stop());
}

/** Best MediaRecorder mime type (SPEC §8). */
export function pickMime(video: boolean): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const cands = video
    ? ["video/webm;codecs=vp8,opus", "video/webm;codecs=vp9,opus", "video/webm", "video/mp4"]
    : ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  return cands.find((m) => MediaRecorder.isTypeSupported(m));
}

export function vibrate(ms: number | number[]) {
  try {
    navigator.vibrate?.(ms);
  } catch {}
}

/** Fake camera + mic for ?sim=1 testing: animated canvas + near-silent tone. */
export function fakeStream(): MediaStream {
  const canvas = document.createElement("canvas");
  canvas.width = 360;
  canvas.height = 640;
  const g = canvas.getContext("2d")!;
  let f = 0;
  const draw = () => {
    f++;
    g.fillStyle = `hsl(${(f * 2) % 360} 40% 18%)`;
    g.fillRect(0, 0, 360, 640);
    g.fillStyle = "#fbbf24";
    g.font = "bold 28px sans-serif";
    g.fillText("SIMULATED CAMERA", 40, 320);
    g.fillText(new Date().toLocaleTimeString(), 90, 370);
  };
  draw();
  setInterval(draw, 100);
  const video = (canvas as HTMLCanvasElement & { captureStream: (fps: number) => MediaStream }).captureStream(15);
  const ctx = new AudioContext();
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  gain.gain.value = 0.02;
  osc.connect(gain);
  const dest = ctx.createMediaStreamDestination();
  gain.connect(dest);
  osc.start();
  return new MediaStream([...video.getVideoTracks(), ...dest.stream.getAudioTracks()]);
}
