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
    return { ok: false, reason: "no-device", message: "No microphone found. Plug one in (or pick another mic) and try again." };
  return { ok: false, reason: "other", message: `Couldn't open the mic (${name || "unknown error"}).` };
}

export type DeviceChoice = { videoId?: string; audioId?: string };
export type DeviceList = { cameras: MediaDeviceInfo[]; mics: MediaDeviceInfo[] };

const DEV_KEY = "sr:devices";
export function savedDevices(): DeviceChoice {
  try {
    return JSON.parse(localStorage.getItem(DEV_KEY) ?? "{}");
  } catch {
    return {};
  }
}
export function saveDevices(d: DeviceChoice) {
  localStorage.setItem(DEV_KEY, JSON.stringify(d));
}

/** Cameras and mics (labels are only filled in after permission was granted once). */
export async function listDevices(): Promise<DeviceList> {
  if (!navigator.mediaDevices?.enumerateDevices) return { cameras: [], mics: [] };
  const all = await navigator.mediaDevices.enumerateDevices();
  return {
    cameras: all.filter((d) => d.kind === "videoinput" && d.deviceId),
    mics: all.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "communications"),
  };
}

/** True for webcams/capture cards/virtual cams (not a phone's built-in front/back camera). */
export function isExternalCamera(label: string) {
  return !/front|back|rear|facing|user|environment/i.test(label) && label.length > 0;
}

/** A laptop or desktop: no touch screen (phones and tablets report touch points). */
function isDesktop() {
  return typeof navigator !== "undefined" && navigator.maxTouchPoints === 0;
}

export async function getMedia(opts: { video: boolean; facing?: "user" | "environment"; videoId?: string; audioId?: string }): Promise<MediaResult> {
  if (typeof window !== "undefined" && !window.isSecureContext)
    return { ok: false, reason: "insecure", message: "The mic needs a secure (https) page." };
  if (!navigator.mediaDevices?.getUserMedia)
    return { ok: false, reason: "unsupported", message: "This browser can't record. Please use Chrome." };
  if (opts.video) {
    try {
      const audio = opts.audioId ? { ...AUDIO, deviceId: { exact: opts.audioId } } : AUDIO;
      // A chosen camera (webcam / capture card / virtual cam) and laptop or desktop cameras get up to 1080p;
      // phone and tablet cameras stay at 720p, so a mid-range Android phone isn't overloaded.
      const hd = !!opts.videoId || isDesktop();
      const size = hd ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 1280 }, height: { ideal: 720 } };
      const video: MediaTrackConstraints = opts.videoId
        ? { deviceId: { exact: opts.videoId }, ...size, frameRate: { ideal: 30, max: 30 } }
        : { facingMode: opts.facing ?? "user", ...size, frameRate: { ideal: 30, max: 30 } };
      let stream: MediaStream;
      try {
        stream = await navigator.mediaDevices.getUserMedia({ audio, video });
      } catch (err) {
        // a remembered device that is unplugged → fall back to the default devices
        if ((err as { name?: string })?.name !== "OverconstrainedError" && (err as { name?: string })?.name !== "NotFoundError") throw err;
        stream = await navigator.mediaDevices.getUserMedia({
          audio: AUDIO,
          video: { facingMode: opts.facing ?? "user", width: { ideal: 1280 }, height: { ideal: 720 } },
        });
      }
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
    const stream = await navigator.mediaDevices.getUserMedia({ audio: opts.audioId ? { ...AUDIO, deviceId: { ideal: opts.audioId } } : AUDIO });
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
