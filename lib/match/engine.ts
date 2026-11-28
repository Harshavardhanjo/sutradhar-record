// Live coverage engine: exact matching on finals + throttled semantic judge.
// Used by the Record page and by `npm run eval` (same code path).

import type { Beat, Coverage, ItemCoverage, MustSayItem, TranscriptSegment, Word } from "../types";
import { hitToCoverage, matchExact, prepareExactItem, type PreparedItem } from "./exact";
import { normalizeWords, type Confusion, type NToken, DEFAULT_CONFUSIONS } from "./normalize";
import { finalWords, isVerbatim, locateQuote, transcriptText } from "./transcript";
import { contentTokens } from "./segments";
import { ratio } from "./exact";

/** Creator's own script pointer: ticked locally by word overlap (they say close to what they wrote). */
type ScriptPointer = { item: MustSayItem; toks: string[] };
export const SCRIPT_SAID = 0.75;
export const SCRIPT_HEARING = 0.5;

function isScriptPointer(i: MustSayItem) {
  return i.matchMode === "semantic" && !!i.segmentId && (i.fromScript || /^s\d+-/.test(i.id));
}

/** Best window coverage of a pointer's content words in normalised tokens (fuzzy per word). */
export function scriptCoverage(p: ScriptPointer, toks: string[], fromToken = 0): { cov: number; s: number; e: number } {
  const n = p.toks.length;
  if (!n) return { cov: 0, s: -1, e: -1 };
  const L = Math.max(4, Math.ceil(n * 2));
  let best = { cov: 0, s: -1, e: -1 };
  const start0 = Math.max(0, fromToken - L);
  for (let s = start0; s < toks.length; s++) {
    const win = toks.slice(s, s + L);
    const used = new Set<number>();
    let hit = 0;
    let first = -1;
    let last = -1;
    for (const pt of p.toks) {
      for (let k = 0; k < win.length; k++) {
        if (used.has(k)) continue;
        const w = win[k];
        if (w === pt || (pt.length >= 5 && w.length >= 4 && ratio(w, pt) >= 0.84)) {
          used.add(k);
          hit++;
          if (first < 0 || k < first) first = k;
          if (k > last) last = k;
          break;
        }
      }
    }
    const cov = hit / n;
    if (cov > best.cov) best = { cov, s: s + first, e: s + last + 1 };
    if (s + L >= toks.length && cov <= best.cov) break;
  }
  return best;
}

export type JudgeRequest = {
  items: { id: string; kind: string; textRequired: string; matchMode: string; own?: boolean }[];
  beats: { id: string; title: string; cue: string; text?: string }[];
  newText: string;
  context: string;
  transcript: string;
};
export type JudgeResponse = {
  covered: { itemId: string; evidenceQuote: string; confidence: "high" | "medium" }[];
  forbiddenHits: { itemId: string; evidenceQuote: string }[];
  currentBeatId: string | null;
  ms?: number;
};
export type JudgeFn = (req: JudgeRequest) => Promise<JudgeResponse>;

const STATUS_RANK = { missing: 0, maybe: 1, said: 2, forbidden: 3 } as const;

export class CoverageEngine {
  items: MustSayItem[];
  beats: Beat[];
  confusions: Confusion[];
  segments: TranscriptSegment[] = [];
  coverage: Coverage = {};
  currentBeatId: string | null = null;
  lastBeatMatchMs = 0;
  judgeLatencies: number[] = [];
  judgeFailures = 0;
  /** Script mode: only judge points of these segments (current, next, brand). null = all. */
  focusIds: string[] | null = null;
  private judgePending = false;
  beatEvents: { beatId: string; atMs: number; via?: "auto" | "complete" | "manual" | "hint" }[] = [];
  private lastJudgedStartMs?: number;
  private prepared: PreparedItem[];
  private forbiddenPrepared: PreparedItem[];
  private scriptPointers: ScriptPointer[];
  private words: Word[] = [];
  private toks: NToken[] = [];
  private judgedUpToWord = 0;
  private judging = false;
  private lastJudgeAt = 0;
  private judge?: JudgeFn;
  private listeners: ((c: Coverage) => void)[] = [];

  /** Script mode: segment changes come from the local SegmentTracker, not the judge. */
  externalBeats = false;

  constructor(opts: { items: MustSayItem[]; beats?: Beat[]; confusions?: Confusion[]; judge?: JudgeFn; externalBeats?: boolean }) {
    this.externalBeats = !!opts.externalBeats;
    this.items = opts.items.filter((i) => !i.nonSpoken);
    this.beats = opts.beats ?? [];
    this.confusions = [...DEFAULT_CONFUSIONS, ...(opts.confusions ?? [])];
    this.judge = opts.judge;
    this.prepared = this.items.filter((i) => i.matchMode === "exact").map((i) => prepareExactItem(i, this.confusions));
    // Forbidden claims also get a cheap deterministic check on their spoken forms.
    this.forbiddenPrepared = this.items
      .filter((i) => i.matchMode === "forbidden" && i.spokenForms.length)
      .map((i) => prepareExactItem({ ...i, textRequired: i.spokenForms[0] }, this.confusions));
    this.scriptPointers = this.items
      .filter(isScriptPointer)
      .map((item) => ({ item, toks: [...new Set(contentTokens(item.textRequired))] }))
      .filter((p) => p.toks.length >= 2);
    for (const i of this.items) this.coverage[i.id] = { itemId: i.id, status: "missing" };
  }

  onChange(cb: (c: Coverage) => void) {
    this.listeners.push(cb);
  }
  private emit() {
    const snap = { ...this.coverage };
    for (const l of this.listeners) l(snap);
  }

  get text() {
    return transcriptText(this.segments);
  }

  /** Merge an update; never downgrade live (only the final pass may). */
  private set(c: ItemCoverage) {
    const prev = this.coverage[c.itemId];
    if (prev && STATUS_RANK[prev.status] > STATUS_RANK[c.status]) return;
    if (prev && prev.status === c.status && prev.source === "exact" && c.source !== "exact") return;
    this.coverage[c.itemId] = c;
  }

  addFinal(seg: TranscriptSegment) {
    if (!seg.isFinal || !seg.text.trim()) return;
    this.segments.push(seg);
    const prevTokCount = this.toks.length;
    this.words = finalWords(this.segments);
    this.toks = normalizeWords(this.words.map((w) => w.w), this.confusions);
    const from = Math.max(0, prevTokCount - 6);
    for (const p of this.prepared) {
      if (this.coverage[p.item.id]?.status === "said") continue;
      const hit = matchExact(p, this.toks, from);
      if (hit.status !== "missing") this.set(hitToCoverage(p, hit, this.toks, this.words));
    }
    // Own-script pointers: instant local tick on finals (no LLM round trip).
    const T = this.toks.map((t) => t.t);
    for (const sp of this.scriptPointers) {
      if (this.coverage[sp.item.id]?.status === "said") continue;
      const m = scriptCoverage(sp, T, from);
      const need = sp.toks.length <= 3 ? 1 : SCRIPT_SAID;
      if (m.cov >= need && m.s >= 0) {
        const rs = this.toks[m.s].s;
        const re = this.toks[m.e - 1].e;
        const quote = this.words.slice(rs, re).map((w) => w.w).join(" ");
        this.set({
          itemId: sp.item.id,
          status: "said",
          evidenceQuote: quote,
          startMs: this.words[rs]?.startMs,
          endMs: this.words[re - 1]?.endMs,
          confidence: Math.round(m.cov * 100) / 100,
          source: "script_match",
        });
      }
    }
    for (const p of this.forbiddenPrepared) {
      if (this.coverage[p.item.id]?.status === "forbidden") continue;
      const hit = matchExact(p, this.toks, from);
      if (hit.status === "said") {
        const cov = hitToCoverage(p, hit, this.toks, this.words);
        this.set({ ...cov, status: "forbidden", reason: "Forbidden phrase said", source: "exact" });
      }
    }
    this.emit();
  }

  /** Should we call the semantic judge now? (every ~4 s or on each new final) */
  wantsJudge(nowMs: number, minGapMs = 4000) {
    return !!this.judge && !this.judging && this.words.length > this.judgedUpToWord && nowMs - this.lastJudgeAt >= minGapMs;
  }

  semanticOpen() {
    return this.items.filter(
      (i) =>
        ((i.matchMode === "semantic" && this.coverage[i.id]?.status !== "said") ||
          (i.matchMode === "forbidden" && this.coverage[i.id]?.status !== "forbidden")) &&
        (!this.focusIds || !i.segmentId || this.focusIds.includes(i.segmentId)),
    );
  }

  /** Judge now; if a call is already running, run again as soon as it finishes (no fixed cadence). */
  requestJudge(nowMs = Date.now()) {
    if (!this.judge) return;
    if (this.judging) {
      this.judgePending = true;
      return;
    }
    void this.runJudge(nowMs);
  }

  async runJudge(nowMs = Date.now()) {
    if (!this.judge || this.judging) return;
    const open = this.semanticOpen();
    const upTo = this.words.length;
    if ((!open.length && !this.beats.length) || upTo <= this.judgedUpToWord) {
      this.judgedUpToWord = upTo;
      return;
    }
    this.judging = true;
    this.lastJudgeAt = nowMs;
    const newWords = this.words.slice(this.judgedUpToWord, upTo);
    const newStart = newWords[0]?.startMs ?? 0;
    this.lastJudgedStartMs = newStart;
    const ctxWords = this.words.slice(0, this.judgedUpToWord).filter((w) => w.startMs >= newStart - 20000);
    const transcript = this.text;
    const req: JudgeRequest = {
      items: open.map((i) => ({ id: i.id, kind: i.kind, textRequired: i.textRequired, matchMode: i.matchMode, own: isScriptPointer(i) })),
      beats: this.beats.map((b) => ({ id: b.id, title: b.title, cue: b.cue, text: b.text?.slice(0, 300) })),
      newText: newWords.map((w) => w.w).join(" "),
      context: ctxWords.map((w) => w.w).join(" "),
      transcript,
    };
    const t0 = Date.now();
    try {
      const res = await this.judge(req);
      this.judgeLatencies.push(res.ms ?? Date.now() - t0);
      this.applyJudge(res, transcript);
      this.judgedUpToWord = upTo;
    } catch (e) {
      console.warn("judge failed", e);
      this.judgeFailures++;
      // back off so a down LLM doesn't get hammered (next try in ~15 s)
      this.lastJudgeAt = nowMs + 11_000;
    } finally {
      this.judging = false;
      if (this.judgePending) {
        this.judgePending = false;
        setTimeout(() => void this.runJudge(Date.now()), 0);
      }
    }
  }

  applyJudge(res: JudgeResponse, transcript: string) {
    const ids = new Set(this.items.map((i) => i.id));
    for (const c of res.covered) {
      const item = this.items.find((i) => i.id === c.itemId);
      if (!item || item.matchMode !== "semantic" || !isVerbatim(c.evidenceQuote, transcript)) continue;
      const span = locateQuote(c.evidenceQuote, this.words);
      this.set({
        itemId: c.itemId,
        status: c.confidence === "high" ? "said" : "maybe",
        evidenceQuote: c.evidenceQuote,
        heard: c.confidence === "high" ? undefined : c.evidenceQuote,
        reason: c.confidence === "high" ? undefined : `Maybe: "${c.evidenceQuote}"`,
        startMs: span?.startMs,
        endMs: span?.endMs,
        confidence: c.confidence,
        source: "live_judge",
      });
    }
    for (const f of res.forbiddenHits) {
      if (!ids.has(f.itemId) || !isVerbatim(f.evidenceQuote, transcript)) continue;
      const item = this.items.find((i) => i.id === f.itemId);
      if (item?.matchMode !== "forbidden") continue;
      const span = locateQuote(f.evidenceQuote, this.words);
      this.set({ itemId: f.itemId, status: "forbidden", evidenceQuote: f.evidenceQuote, startMs: span?.startMs, endMs: span?.endMs, source: "live_judge" });
    }
    if (res.currentBeatId && this.beats.some((b) => b.id === res.currentBeatId)) {
      const at = this.words[this.words.length - 1]?.endMs ?? 0;
      if (res.currentBeatId !== this.currentBeatId && !this.externalBeats) {
        // time the beat started ≈ start of the speech we just judged
        this.beatEvents.push({ beatId: res.currentBeatId, atMs: this.lastJudgedStartMs ?? at });
      }
      this.currentBeatId = res.currentBeatId;
      this.lastBeatMatchMs = at;
    }
    this.emit();
  }

  /** Final-pass results replace semantic/forbidden states (may upgrade or downgrade). */
  applyFinal(results: ItemCoverage[]) {
    const transcript = this.text;
    for (const r of results) {
      const item = this.items.find((i) => i.id === r.itemId);
      if (!item || item.matchMode === "exact") continue; // exact items stay deterministic
      if (r.status !== "missing" && !isVerbatim(r.evidenceQuote, transcript)) continue;
      if (r.evidenceQuote) {
        const span = locateQuote(r.evidenceQuote, this.words);
        r.startMs = span?.startMs;
        r.endMs = span?.endMs;
      }
      this.coverage[r.itemId] = { ...r, source: "final_pass" };
    }
    this.emit();
  }

  /**
   * Preview on interim text: exact items that WOULD tick if this partial becomes final.
   * Never sets coverage (✓ only on finals) — the UI shows a "hearing it" state.
   */
  peekPartial(partial: string): Set<string> {
    const out = new Set<string>();
    if (!partial.trim()) return out;
    const extra = normalizeWords(partial.split(/\s+/).filter(Boolean), this.confusions);
    const toks = [...this.toks.slice(-8), ...extra];
    for (const p of this.prepared) {
      if (this.coverage[p.item.id]?.status === "said") continue;
      if (matchExact(p, toks, Math.max(0, toks.length - extra.length)).status === "said") out.add(p.item.id);
    }
    const T = [...this.toks.slice(-30), ...extra].map((t) => t.t);
    for (const sp of this.scriptPointers) {
      if (this.coverage[sp.item.id]?.status === "said") continue;
      if (scriptCoverage(sp, T, Math.max(0, T.length - extra.length)).cov >= SCRIPT_HEARING) out.add(sp.item.id);
    }
    return out;
  }

  get wordList() {
    return this.words;
  }
}

/** Items still needing attention at stop: required, spoken, not ✓. Forbidden hits too. */
export function missingAtStop(items: MustSayItem[], cov: Coverage) {
  const missing = items.filter(
    (i) => i.required && !i.nonSpoken && i.matchMode !== "forbidden" && cov[i.id]?.status !== "said",
  );
  const forbidden = items.filter((i) => i.matchMode === "forbidden" && cov[i.id]?.status === "forbidden");
  return { missing, forbidden };
}
