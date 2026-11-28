// Canonical transcript text and word list. Evidence quotes must be exact substrings
// of transcriptText() after whitespace normalisation (FOUNDATION §8).

import type { TranscriptSegment, Word } from "../types";
import { wsNorm } from "./normalize";

/** Words for a segment; estimates timings when the provider gave none. */
export function segmentWords(seg: TranscriptSegment): Word[] {
  if (seg.words && seg.words.length) return seg.words.filter((w) => w.w.trim());
  const parts = seg.text.split(/\s+/).filter(Boolean);
  const dur = Math.max(1, seg.endMs - seg.startMs);
  return parts.map((w, i) => ({
    w,
    startMs: Math.round(seg.startMs + (dur * i) / parts.length),
    endMs: Math.round(seg.startMs + (dur * (i + 1)) / parts.length),
  }));
}

export function segmentText(seg: TranscriptSegment): string {
  return segmentWords(seg).map((w) => w.w).join(" ");
}

export function finalWords(segments: TranscriptSegment[]): Word[] {
  return segments.filter((s) => s.isFinal).flatMap(segmentWords);
}

export function transcriptText(segments: TranscriptSegment[]): string {
  return wsNorm(segments.filter((s) => s.isFinal).map(segmentText).join(" "));
}

/** Verbatim check: is `quote` an exact substring of `text` after whitespace normalisation? */
export function isVerbatim(quote: string | undefined | null, text: string): boolean {
  if (!quote) return false;
  const q = wsNorm(quote);
  return q.length > 0 && wsNorm(text).includes(q);
}

/** Map a verified quote to its time span using the word list. */
export function locateQuote(quote: string, words: Word[]): { startMs: number; endMs: number } | null {
  const q = wsNorm(quote);
  // Build text with word char offsets
  let text = "";
  const starts: number[] = [];
  words.forEach((w, i) => {
    if (i > 0) text += " ";
    starts.push(text.length);
    text += w.w;
  });
  const at = wsNorm(text) === text ? text.indexOf(q) : wsNorm(text).indexOf(q);
  if (at < 0) return null;
  const end = at + q.length;
  let si = 0;
  let ei = words.length - 1;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] <= at) si = i;
    if (starts[i] < end) ei = i;
  }
  return { startMs: words[si].startMs, endMs: words[ei].endMs };
}

export function fmtMs(ms: number | undefined): string {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return "--:--";
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
