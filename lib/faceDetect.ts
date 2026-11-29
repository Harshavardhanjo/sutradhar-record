"use client";
// On-device face detection (MediaPipe Tasks Vision, BlazeFace short-range: built for selfie / webcam
// distance, ~3–7 ms per frame on a Pixel 6). Runs entirely in the browser; no video leaves the device.
// Docs: https://developers.google.com/edge/mediapipe/solutions/vision/face_detector/web_js
import type { FaceBox } from "./framing";
import { largest } from "./framing";

// L12: self-hosted first (public/mediapipe, see NOTICE.txt there), so a blocked CDN doesn't remove framing
// tips; the public CDNs stay as a fallback. Keep the wasm in step with the @mediapipe/tasks-vision version.
const WASMS = ["/mediapipe/wasm", "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.2.3/wasm"];
const MODELS = [
  "/mediapipe/blaze_face_short_range.tflite",
  "https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite",
  "https://huggingface.co/litert-community/MediaPipe-FaceDetector-BlazeFace-Short-Range/resolve/main/blaze_face_short_range.tflite",
];

type Detector = { detectForVideo: (v: HTMLVideoElement, ts: number) => { detections: { boundingBox?: { originX: number; originY: number; width: number; height: number } }[] }; close: () => void };

let loading: Promise<Detector | null> | null = null;

export function loadFaceDetector(): Promise<Detector | null> {
  if (loading) return loading;
  loading = (async () => {
    try {
      const { FilesetResolver, FaceDetector } = await import("@mediapipe/tasks-vision");
      for (const wasm of WASMS) {
        const vision = await FilesetResolver.forVisionTasks(wasm);
        for (const modelAssetPath of MODELS) {
          for (const delegate of ["GPU", "CPU"] as const) {
            try {
              return (await FaceDetector.createFromOptions(vision, {
                baseOptions: { modelAssetPath, delegate },
                runningMode: "VIDEO",
                minDetectionConfidence: 0.5,
              })) as unknown as Detector;
            } catch {
              /* try the next option */
            }
          }
        }
      }
      return null;
    } catch (e) {
      console.warn("face detector unavailable", e);
      return null;
    }
  })();
  return loading;
}

/** Largest face in the current video frame, normalised to the raw frame; null if none / not ready. */
export function detectFace(det: Detector, video: HTMLVideoElement, ts: number): { face: FaceBox | null; ok: boolean } {
  if (video.readyState < 2 || !video.videoWidth) return { face: null, ok: false };
  const r = det.detectForVideo(video, ts);
  const W = video.videoWidth;
  const H = video.videoHeight;
  const boxes = r.detections
    .map((d) => d.boundingBox)
    .filter((b): b is NonNullable<typeof b> => !!b)
    .map((b) => ({ x: b.originX / W, y: b.originY / H, w: b.width / W, h: b.height / H }));
  return { face: largest(boxes), ok: true };
}
