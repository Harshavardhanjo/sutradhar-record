// Live "which segment am I in?" tracker. Runs locally on every partial/final (no LLM, instant):
// compares the last ~30 spoken words with each segment's script text using IDF-weighted word
// overlap, with hysteresis so it doesn't flicker. The LLM judge's currentBeatId and pointer
// ticks are extra signals.
import type { Beat, MustSayItem } from "../types";
import { normalizeText } from "./normalize";

const STOP = new Set(
  "the a an and or but to of in on for is are was were be it this that with as at by from so i you we he she they my your our me us hai hain ho tha thi the ka ki ke ko se me mein main aur ya bhi to toh yeh ye woh wo kya na nahi hi ek do jo ab phir bas okay ok like just la ku nu um ah dhaan thaan naan nee enna idhu adhu indha andha oru irukku seri so friends guys will would can could should have has had not dont don't its it's what there their them then than been being going gonna about very really".split(" "),
);

/** Content words of a line, for matching. Numbers are kept whatever their length ("20" in "NIMBU20 for 20% off"). */
export function contentTokens(s: string): string[] {
  return normalizeText(s, [])
    .map((t) => t.t)
    .filter((t) => /^[0-9]+$/.test(t) || (t.length > 2 && !STOP.has(t) && !/^[./]$/.test(t)));
}

function tokens(s: string): string[] {
  return normalizeText(s, [])
    .map((t) => t.t)
    .filter((t) => t.length > 2 && !STOP.has(t) && !/^[./]$/.test(t));
}

export type TrackerState = {
  currentId: string | null;
  index: number;
  scores: Record<string, number>;
  /** Recent speech matches some segment of the script (false = improvising / off script). */
  onScript: boolean;
};

export class SegmentTracker {
  private vocab: Map<string, Set<string>> = new Map();
  private idf: Map<string, number> = new Map();
  private order: string[];
  current = -1;
  private lastSwitchWords = 0;
  private hits = new Map<string, number>(); // consecutive wins per candidate
  private holdUntilWords = 0; // after any forward move, don't auto-switch back for a while
  private lastTotal = 0; // words spoken so far, including in-progress ones

  constructor(
    private segments: Beat[],
    pointers: MustSayItem[] = [],
  ) {
    this.order = segments.map((s) => s.id);
    const df = new Map<string, number>();
    for (const s of segments) {
      const txt = [s.title, s.cue, s.text ?? "", ...pointers.filter((p) => p.segmentId === s.id).map((p) => p.textRequired)].join(" ");
      const set = new Set(tokens(txt));
      this.vocab.set(s.id, set);
      for (const t of set) df.set(t, (df.get(t) ?? 0) + 1);
    }
    const n = Math.max(1, segments.length);
    for (const [t, d] of df) this.idf.set(t, Math.log(1 + n / d));
  }

  get currentId() {
    return this.current >= 0 ? this.order[this.current] : null;
  }

  /** IDF-weighted overlap; newer words count more (oldest in window ≈ 0.35, newest = 1). */
  private score(win: string[]) {
    const weight = new Map<string, number>();
    win.forEach((t, i) => {
      const w = 0.35 + (0.65 * (i + 1)) / win.length;
      weight.set(t, Math.max(weight.get(t) ?? 0, w));
    });
    const out: Record<string, number> = {};
    for (const id of this.order) {
      const v = this.vocab.get(id)!;
      let s = 0;
      for (const [t, w] of weight) if (v.has(t)) s += (this.idf.get(t) ?? 0) * w;
      out[id] = s / Math.sqrt(Math.max(4, weight.size));
    }
    return out;
  }

  /**
   * Feed the recent transcript (finals + current partial). `totalWords` is how many words have
   * been spoken so far (used for dwell time between switches).
   */
  update(recentText: string, totalWords: number): TrackerState {
    this.lastTotal = Math.max(this.lastTotal, totalWords);
    const win = tokens(recentText).slice(-16);
    const scores = this.score(win);
    const top = Math.max(0, ...Object.values(scores));
    const onScript = win.length < 6 || top >= 0.4;
    if (!win.length || !this.order.length) return { currentId: this.currentId, index: this.current, scores, onScript };
    let best = -1;
    let bestScore = 0;
    this.order.forEach((id, i) => {
      // forward bias: the next two segments get a small boost, going back is penalised
      const bias = this.current < 0 ? 1 : i === this.current ? 1.15 : i > this.current && i <= this.current + 2 ? 1.05 : i < this.current ? 0.6 : 0.85;
      const s = scores[id] * bias;
      if (s > bestScore) {
        bestScore = s;
        best = i;
      }
    });
    const curScore = this.current >= 0 ? scores[this.order[this.current]] * 1.15 : 0;
    const held = totalWords < this.holdUntilWords && best < this.current;
    if (!held && best >= 0 && best !== this.current && bestScore >= 0.45 && bestScore > curScore + 0.15) {
      const key = this.order[best];
      const h = (this.hits.get(key) ?? 0) + 1;
      this.hits.clear();
      this.hits.set(key, h);
      // need two consecutive wins and ≥ 4 new words since last switch (no flicker). Skipping past a whole
      // segment needs stronger, repeated evidence: a couple of shared words is not enough to leap ahead.
      const skip = this.current >= 0 && best > this.current + 1;
      const strongEnough = !skip || bestScore >= 0.75;
      if ((h >= 2 || this.current < 0) && strongEnough && totalWords - this.lastSwitchWords >= 4) {
        this.current = best;
        this.lastSwitchWords = totalWords;
        this.hits.clear();
      }
    } else if (best === this.current) this.hits.clear();
    return { currentId: this.currentId, index: this.current, scores, onScript };
  }

  /** External signal (pointer ticked in segment X, LLM judge, or user tap). Forward-only unless forced. */
  hint(segmentId: string, totalWords: number, force = false) {
    const i = this.order.indexOf(segmentId);
    if (i < 0) return;
    if (force || i > this.current) {
      const now = Math.max(totalWords, this.lastTotal);
      this.current = i;
      this.lastSwitchWords = now;
      this.hits.clear();
      // hold the new segment: no automatic move backwards for the next ~20 spoken words
      this.holdUntilWords = now + 20;
    }
  }
}
