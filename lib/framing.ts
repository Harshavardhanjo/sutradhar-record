// Live framing coach: where is the face in the shot, and what should the creator do about it?
// Pure logic (unit-tested); the on-device detector lives in lib/faceDetect.ts.
//
// Coordinates are the RAW camera frame (what gets recorded), normalised 0..1, never the mirrored preview.
// Advice wording depends on the setup:
//   handheld (phone selfie): talk about moving the phone;
//   fixed (laptop webcam, camera on a tripod): talk about the person or the camera.

export type FaceBox = { x: number; y: number; w: number; h: number }; // normalised, raw frame
export type Setup = "handheld" | "fixed";

export type FramingIssue = "no_face" | "too_close" | "too_far" | "head_cut" | "too_low" | "off_left" | "off_right";
export type FramingCue = { issue: FramingIssue; text: string; arrow?: "up" | "down" | "left" | "right" | "in" | "out" };

/** One-shot assessment of a single frame (null face = nobody detected). */
export function assess(face: FaceBox | null, setup: Setup): FramingCue | null {
  const hand = setup === "handheld";
  if (!face) return { issue: "no_face", text: "I can't see your face" };
  const cx = face.x + face.w / 2;
  const cy = face.y + face.h / 2;
  // Distance first: it changes everything else.
  if (face.h > 0.6) return { issue: "too_close", text: hand ? "Hold the phone a bit further away" : "Move back a little", arrow: "out" };
  if (face.h < 0.13) return { issue: "too_far", text: hand ? "Bring the phone a little closer" : "Come a little closer", arrow: "in" };
  // Head cut off at the top, or sitting too low (too much headroom).
  if (face.y < 0.015) return { issue: "head_cut", text: hand ? "Raise the phone a little" : "Your head is cut off. Tilt the camera up a little", arrow: "up" };
  if (cy > 0.64) return { issue: "too_low", text: hand ? "Lower the phone a little" : "You're low in the frame. Tilt the camera down a little", arrow: "down" };
  // Sideways. In the raw frame, the person's right side appears on the left.
  // Face far right in the raw frame → person is too far to their own left.
  if (cx > 0.68) return { issue: "off_right", text: hand ? "Move the phone to your left" : "Move a little to your right", arrow: hand ? "left" : "right" };
  if (cx < 0.32) return { issue: "off_left", text: hand ? "Move the phone to your right" : "Move a little to your left", arrow: hand ? "right" : "left" };
  return null;
}

/**
 * Smooths per-frame assessments so cues don't flicker: an issue must persist ~0.8 s before it shows
 * ("no face" 1.5 s), and the cue clears once the shot has been fine for ~0.5 s.
 */
export class FramingCoach {
  private candidate: FramingIssue | null = null;
  private since = 0;
  private fineSince = 0;
  current: FramingCue | null = null;

  constructor(private setup: Setup) {}

  setSetup(s: Setup) {
    this.setup = s;
  }

  update(face: FaceBox | null, nowMs: number): FramingCue | null {
    const cue = assess(face, this.setup);
    if (!cue) {
      this.candidate = null;
      if (!this.fineSince) this.fineSince = nowMs;
      if (this.current && nowMs - this.fineSince >= 500) this.current = null;
      return this.current;
    }
    this.fineSince = 0;
    if (cue.issue !== this.candidate) {
      this.candidate = cue.issue;
      this.since = nowMs;
    }
    const need = cue.issue === "no_face" ? 1500 : 800;
    if (nowMs - this.since >= need) this.current = cue;
    return this.current;
  }
}

/** Pick the most prominent face (largest box). */
export function largest<T extends { w: number; h: number }>(faces: T[]): T | null {
  return faces.reduce<T | null>((best, f) => (!best || f.w * f.h > best.w * best.h ? f : best), null);
}
