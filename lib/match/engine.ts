// Live coverage engine: exact matching on finals + throttled semantic judge.
// Used by the Record page and by `npm run eval` (same code path).

import type { Beat, Coverage, ItemCoverage, MustSayItem, TranscriptSegment, Word } from "../types";
import { addTally, emptyTally, type UsageTally } from "../usage";
import { hitToCoverage, matchExact, prepareExactItem, type PreparedItem } from "./exact";
import { normalizeWords, type Confusion, type NToken, DEFAULT_CONFUSIONS } from "./normalize";
import { clauseBefore, finalWords, isEvidence, localTickBlocked, isVerbatim, locateQuote, negatedEvidence, transcriptText } from "./transcript";

/** A judge ✓ whose quote failed only the negation rules: ? with what was heard, never ✓ and never a silent ✗. */
const negatedReason = (q: string) => `Heard "${q}", but there's a "not" or "no" near it. Check it.`;
import { contentTokens } from "./segments";
import { LEGACY_LANG, type MatchLang } from "./lang";
import { ratio } from "./exact";

/** Creator's own script pointer: ticked locally by word overlap (they say close to what they wrote). */
type ScriptPointer = { item: MustSayItem; toks: string[] };
export const SCRIPT_SAID = 0.75;
export const SCRIPT_HEARING = 0.5;
/** At most this many AI checks at once; a second may start this long after the first. */
const MAX_IN_FLIGHT = 2;
const OVERLAP_MS = 700;

/** The creator's own point (lenient, local tick). `fromScript: false` marks a script line that is a brand line. */
function isScriptPointer(i: MustSayItem) {
  return i.matchMode === "semantic" && !!i.segmentId && (i.fromScript ?? /^s\d+-/.test(i.id));
}

/** Kinds where every character counts: a line that names one of these can't be ✓ before that item is ✓. */
const STRICT_EMBEDDED = new Set(["promo_code", "url", "price_offer"]);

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
  items: { id: string; kind: string; textRequired: string; matchMode: string; own?: boolean; topic?: string }[];
  beats: { id: string; title: string; cue: string; text?: string }[];
  newText: string;
  context: string;
  transcript: string;
};
export type JudgeResponse = {
  covered: { itemId: string; evidenceQuote: string; confidence: "high" | "medium" }[];
  forbiddenHits: { itemId: string; evidenceQuote: string }[];
  currentBeatId: string | null;
  /** The still-open point the creator would most naturally make next, given what they just said (AI's pick). */
  nextItemId?: string | null;
  ms?: number;
  /** Tokens and estimated $ for this call (N6, /ops). */
  usage?: Partial<UsageTally>;
};
export type JudgeFn = (req: JudgeRequest) => Promise<JudgeResponse>;

const STATUS_RANK = { missing: 0, maybe: 1, said: 2, forbidden: 3 } as const;

export class CoverageEngine {
  items: MustSayItem[];
  beats: Beat[];
  confusions: Confusion[];
  /** N3: the confusion table without rows taught with "I said it". Codes, prices and links match against
   *  this, so teaching a name never loosens an exact-only item that contains it. */
  private strictConfusions: Confusion[];
  /** N1: the project's language pack (number words, negators, cue words). */
  lang: MatchLang;
  segments: TranscriptSegment[] = [];
  coverage: Coverage = {};
  currentBeatId: string | null = null;
  /** The AI's pick for the point to make next (any order): an open item of the part, or null. */
  suggestedNext: string | null = null;
  private nextSeq = 0;
  /** A different pick seen once: it replaces the shown one only if the next check picks it again (no flicker). */
  private pendingPick: string | null = null;
  lastBeatMatchMs = 0;
  judgeLatencies: number[] = [];
  /**
   * What each live check answered (take time of the last word it saw, ms, ids it called high / medium), saved
   * with the take. The demo shoot's slow ticks (5–26 s) couldn't be explained without it. Capped per take.
   */
  judgeLog: { atMs: number; ms: number; high: string[]; medium: string[] }[] = [];
  /** Sum of the judge calls' tokens and estimated $ this take (N6, /ops). */
  judgeUsage: UsageTally = emptyTally();
  judgeFailures = 0;
  /** Script mode: only judge points of these segments (current, next, brand). null = all. */
  focusIds: string[] | null = null;
  private judgePending = false;
  /**
   * Live-only ticks from IN-PROGRESS speech (Deepgram interim text, ~1 s after the words). Shown as ✓ on
   * screen right away, then confirmed when the finished text arrives (or quietly dropped). Never saved:
   * the take log and proof page only ever use `coverage`, which is final-text-only.
   */
  provisional = new Set<string>();
  private provLocal = new Set<string>(); // from exact / own-script matching on interim text
  private pendingJudge: Record<string, { quote: string; confidence: "high" | "medium"; finalsSeen: number }> = {};
  private partialWords: string[] = [];
  private partialJudgedLen = 0;
  beatEvents: { beatId: string; atMs: number; via?: "auto" | "complete" | "manual" | "hint" }[] = [];
  private lastJudgedStartMs?: number;
  private prepared: PreparedItem[];
  private forbiddenPrepared: PreparedItem[];
  private scriptPointers: ScriptPointer[];
  /** semantic item id → exact items (codes, links, prices) its text names */
  private embedded: Record<string, MustSayItem[]> = {};
  /** ✓ held back at ? until the embedded code/link is ✓ too */
  private capped: Record<string, ItemCoverage> = {};
  private words: Word[] = [];
  private toks: NToken[] = [];
  /** `toks` normalised with `strictConfusions` (the same array when nothing is taught) */
  private strictToks: NToken[] = [];
  private judgedUpToWord = 0;
  /** AI checks in flight. A second one may start once the first has run a moment, so a point said while a
   *  check is running doesn't wait for that check AND a whole new one (friend's real session: 4–8 s ticks). */
  private inFlight = 0;
  private lastStartAt = 0;
  private judgeSeq = 0;
  private beatSeq = 0;
  private lastJudgeAt = 0;
  private judge?: JudgeFn;
  private listeners: ((c: Coverage, provisional: Set<string>, next: string | null) => void)[] = [];

  /** Script mode: segment changes come from the local SegmentTracker, not the judge. */
  externalBeats = false;

  constructor(opts: { items: MustSayItem[]; beats?: Beat[]; confusions?: Confusion[]; judge?: JudgeFn; externalBeats?: boolean; lang?: MatchLang }) {
    this.lang = opts.lang ?? LEGACY_LANG;
    this.externalBeats = !!opts.externalBeats;
    this.items = opts.items.filter((i) => !i.nonSpoken);
    this.beats = opts.beats ?? [];
    this.confusions = [...DEFAULT_CONFUSIONS, ...(opts.confusions ?? [])];
    this.strictConfusions = this.confusions.some((c) => c.taught) ? this.confusions.filter((c) => !c.taught) : this.confusions;
    this.judge = opts.judge;
    this.prepared = this.items
      .filter((i) => i.matchMode === "exact")
      .map((i) => prepareExactItem(i, this.isStrict(i) ? this.strictConfusions : this.confusions, this.lang));
    // Forbidden claims also get a cheap deterministic check on their spoken forms.
    this.forbiddenPrepared = this.items
      .filter((i) => i.matchMode === "forbidden" && i.spokenForms.length)
      .map((i) => prepareExactItem({ ...i, textRequired: i.spokenForms[0] }, this.confusions, this.lang));
    this.scriptPointers = this.items
      .filter(isScriptPointer)
      .map((item) => ({ item, toks: [...new Set(contentTokens(item.textRequired))] }))
      .filter((p) => p.toks.length >= 2);
    const strict = this.items.filter((i) => i.matchMode === "exact" && STRICT_EMBEDDED.has(i.kind) && i.textRequired.length >= 4);
    for (const i of this.items) {
      if (i.matchMode !== "semantic") continue;
      const t = i.textRequired.toLowerCase();
      const emb = strict.filter((x) => t.includes(x.textRequired.toLowerCase()));
      if (emb.length) this.embedded[i.id] = emb;
    }
    for (const i of this.items) this.coverage[i.id] = { itemId: i.id, status: "missing" };
  }

  /** Exact items named in this line that are not ✓ yet. */
  private openEmbedded(id: string): MustSayItem[] {
    return (this.embedded[id] ?? []).filter((x) => this.coverage[x.id]?.status !== "said");
  }

  /** S1-1: a line naming a code/link is ✓ only once that code/link is ✓; until then it shows ?. */
  private capEmbedded(c: ItemCoverage): ItemCoverage {
    if (c.status !== "said") return c;
    const open = this.openEmbedded(c.itemId);
    if (!open.length) {
      delete this.capped[c.itemId];
      return c;
    }
    this.capped[c.itemId] = c;
    return { ...c, status: "maybe", heard: c.evidenceQuote, reason: `This line names ${open.map((x) => x.textRequired).join(", ")}, which isn't ✓ yet` };
  }

  /** Lines held at ? whose code/link has now been ✓: release the ✓. */
  private releaseCaps() {
    for (const [id, c] of Object.entries(this.capped)) {
      if (this.openEmbedded(id).length || this.coverage[id]?.status !== "maybe") continue;
      delete this.capped[id];
      this.coverage[id] = c;
    }
  }

  /** Content words a quote needs: 2 for a brand line, 1 for the creator's own point or a forbidden phrase. */
  private evidenceMinWords(i: MustSayItem) {
    return i.matchMode === "forbidden" || isScriptPointer(i) ? 1 : 2;
  }

  /** An own point the AI is sure of may be made in context, without reusing its words (see evidenceCheck). */
  private loose(i: MustSayItem, sure: boolean) {
    return sure && isScriptPointer(i);
  }

  onChange(cb: (c: Coverage, provisional: Set<string>, next: string | null) => void) {
    this.listeners.push(cb);
  }
  private emit() {
    const snap = { ...this.coverage };
    this.provisional = new Set([
      ...[...this.provLocal].filter((id) => this.coverage[id]?.status !== "said"),
      ...Object.entries(this.pendingJudge)
        .filter(([id, p]) => p.confidence === "high" && this.coverage[id]?.status !== "said" && !this.openEmbedded(id).length)
        .map(([id]) => id),
    ]);
    const prov = new Set(this.provisional);
    const next = this.suggestedNext && this.coverage[this.suggestedNext]?.status !== "said" ? this.suggestedNext : null;
    for (const l of this.listeners) l(snap, prov, next);
  }

  get text() {
    return transcriptText(this.segments);
  }

  /** Codes, prices and links: matched without taught confusions. */
  private isStrict(i: MustSayItem) {
    return STRICT_EMBEDDED.has(i.kind);
  }

  /** Normalise words twice only when a taught row makes the two tables differ. */
  private normalizeBoth(words: string[]): [NToken[], NToken[]] {
    const all = normalizeWords(words, this.confusions, this.lang);
    return [all, this.strictConfusions === this.confusions ? all : normalizeWords(words, this.strictConfusions, this.lang)];
  }

  /** Merge an update; never downgrade live (only the final pass may). */
  private set(c0: ItemCoverage) {
    const c = this.capEmbedded(c0);
    const prev = this.coverage[c.itemId];
    if (prev && STATUS_RANK[prev.status] > STATUS_RANK[c.status]) return;
    if (prev && prev.status === c.status && prev.source === "exact" && c.source !== "exact") return;
    this.coverage[c.itemId] = c;
  }

  addFinal(seg: TranscriptSegment) {
    if (!seg.isFinal || !seg.text.trim()) return;
    this.segments.push(seg);
    const prevTokCount = this.toks.length;
    const prevStrictCount = this.strictToks.length;
    this.words = finalWords(this.segments);
    [this.toks, this.strictToks] = this.normalizeBoth(this.words.map((w) => w.w));
    const from = Math.max(0, prevTokCount - 6);
    const strictFrom = Math.max(0, prevStrictCount - 6);
    for (const p of this.prepared) {
      if (this.coverage[p.item.id]?.status === "said") continue;
      const strict = this.isStrict(p.item);
      const toks = strict ? this.strictToks : this.toks;
      const hit = matchExact(p, toks, strict ? strictFrom : from);
      if (hit.status !== "missing") this.set(hitToCoverage(p, hit, toks, this.words));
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
        // "NimbuFresh is NOT sugar free": a negator in (or just before) the matched words → leave it to the AI check
        // (or a Hindi/Tamil one just after: "sugar free nahi hai"; or the line's own "no" dropped: "has added sugar")
        // look back to the start of the clause ("it is not at all sugar free", "you won't get any refund ...")
        const near = [...clauseBefore(this.words.slice(Math.max(0, rs - 6), rs).map((w) => w.w)), ...this.words.slice(rs, re).map((w) => w.w)];
        const after = this.words.slice(re, re + 5).map((w) => w.w);
        if (localTickBlocked(near, after, sp.item.textRequired)) continue;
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
    this.releaseCaps();
    // The finished text is authoritative: local provisional ticks are re-derived from the next interim.
    this.provLocal.clear();
    this.partialWords = [];
    this.partialJudgedLen = 0;
    // Confirm AI ticks made on in-progress speech once their quote appears in the finished text.
    const finalText = this.text;
    for (const [id, p] of Object.entries(this.pendingJudge)) {
      const item = this.items.find((i) => i.id === id);
      if (item && isEvidence(p.quote, finalText, item, this.evidenceMinWords(item), this.loose(item, p.confidence === "high"))) {
        const span = locateQuote(p.quote, this.words, [Math.max(0, this.words.length - 60)]);
        this.set({
          itemId: id,
          status: p.confidence === "high" ? "said" : "maybe",
          evidenceQuote: p.quote,
          heard: p.confidence === "high" ? undefined : p.quote,
          reason: p.confidence === "high" ? undefined : `Maybe: "${p.quote}"`,
          startMs: span?.startMs,
          endMs: span?.endMs,
          confidence: p.confidence,
          source: "live_judge",
        });
        delete this.pendingJudge[id];
      } else if (++p.finalsSeen >= 2) delete this.pendingJudge[id]; // never made it into finished text: drop
    }
    this.emit();
  }

  /**
   * In-progress (interim) speech. Exact items and own-script points that clearly match become provisional
   * ticks right away; weaker matches are "hearing". Returns the hearing set for the UI.
   */
  updatePartial(partialText: string): Set<string> {
    const hearing = new Set<string>();
    const words = partialText.split(/\s+/).filter(Boolean);
    this.partialWords = words;
    if (this.partialJudgedLen > words.length) this.partialJudgedLen = 0; // interim text was replaced
    this.provLocal.clear();
    if (words.length) {
      const [extra, strictExtra] = this.normalizeBoth(words);
      const toks = [...this.toks.slice(-8), ...extra];
      const strictToks = [...this.strictToks.slice(-8), ...strictExtra];
      for (const p of this.prepared) {
        if (this.coverage[p.item.id]?.status === "said") continue;
        // same thresholds as on finished text (digits must match exactly)
        const [tk, ex] = this.isStrict(p.item) ? [strictToks, strictExtra] : [toks, extra];
        if (matchExact(p, tk, Math.max(0, tk.length - ex.length)).status === "said") this.provLocal.add(p.item.id);
      }
      const T = [...this.toks.slice(-30), ...extra].map((t) => t.t);
      const rawTail = [...this.words.slice(-30).map((w) => w.w), ...words];
      for (const sp of this.scriptPointers) {
        if (this.coverage[sp.item.id]?.status === "said") continue;
        const m = scriptCoverage(sp, T, Math.max(0, T.length - extra.length));
        const full = m.cov >= (sp.toks.length <= 3 ? 1 : SCRIPT_SAID);
        // same rules as on finished text: no provisional ✓ with a "not" in it, or before its code/link is heard
        const negated = full && localTickBlocked(rawTail.slice(-(words.length + 8)), [], sp.item.textRequired);
        const blocked = this.openEmbedded(sp.item.id).some((x) => !this.provLocal.has(x.id));
        if (full && !negated && !blocked) this.provLocal.add(sp.item.id);
        else if (m.cov >= SCRIPT_HEARING) hearing.add(sp.item.id);
      }
    }
    this.emit();
    return hearing;
  }

  /** Enough new in-progress words to be worth an AI check before the sentence is finished? */
  partialWorthJudging() {
    return this.partialWords.length - this.partialJudgedLen >= 4;
  }

  /** Should we call the semantic judge now? (every ~4 s or on each new final) */
  wantsJudge(nowMs: number, minGapMs = 4000) {
    return !!this.judge && this.inFlight === 0 && this.words.length > this.judgedUpToWord && nowMs - this.lastJudgeAt >= minGapMs;
  }

  /** No room for another AI check right now: two running, or one that only just started. */
  private busy(nowMs: number) {
    return this.inFlight >= MAX_IN_FLIGHT || (this.inFlight > 0 && nowMs - this.lastStartAt < OVERLAP_MS);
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
    if (this.busy(nowMs)) {
      this.judgePending = true;
      return;
    }
    void this.runJudge(nowMs);
  }

  async runJudge(nowMs = Date.now()) {
    if (!this.judge || this.busy(nowMs)) return;
    const open = this.semanticOpen();
    const upTo = this.words.length;
    const partial = [...this.partialWords];
    const hasNewPartial = partial.length > this.partialJudgedLen;
    // nothing to check and no beat to place (script mode places segments locally): no AI call at all
    if ((!open.length && (!this.beats.length || this.externalBeats)) || (upTo <= this.judgedUpToWord && !hasNewPartial)) {
      this.judgedUpToWord = upTo;
      return;
    }
    this.inFlight++;
    this.lastStartAt = nowMs;
    const seq = ++this.judgeSeq;
    this.lastJudgeAt = nowMs;
    const newWords = this.words.slice(this.judgedUpToWord, upTo);
    const partialSentFrom = this.partialJudgedLen;
    const newStart = newWords[0]?.startMs ?? 0;
    this.lastJudgedStartMs = newStart;
    const ctxWords = this.words.slice(0, this.judgedUpToWord).filter((w) => w.startMs >= newStart - 45000);
    // where the judged words start (new words first, then context): quotes are placed there, not at an earlier repeat
    const prefer = [this.judgedUpToWord, this.judgedUpToWord - ctxWords.length];
    const finalText = this.text;
    // judge the finished words plus the in-progress words (quotes may come from either)
    const transcript = partial.length ? `${finalText} ${partial.join(" ")}`.trim() : finalText;
    const req: JudgeRequest = {
      items: open.map((i) => ({ id: i.id, kind: i.kind, textRequired: i.textRequired, matchMode: i.matchMode, own: isScriptPointer(i), topic: isScriptPointer(i) ? i.short : undefined })),
      beats: this.beats.map((b) => ({ id: b.id, title: b.title, cue: b.cue, text: b.text?.slice(0, 300) })),
      newText: [...newWords.map((w) => w.w), ...partial].join(" "),
      context: ctxWords.map((w) => w.w).join(" "),
      transcript,
    };
    const t0 = Date.now();
    try {
      const res = await this.judge(req);
      this.judgeLatencies.push(res.ms ?? Date.now() - t0);
      if (this.judgeLog.length < 400)
        this.judgeLog.push({
          atMs: Math.round(this.words[upTo - 1]?.endMs ?? 0),
          ms: res.ms ?? Date.now() - t0,
          high: res.covered.filter((c) => c.confidence === "high").map((c) => c.itemId),
          medium: res.covered.filter((c) => c.confidence !== "high").map((c) => c.itemId),
        });
      if (res.usage) this.judgeUsage = addTally(this.judgeUsage, res.usage);
      this.applyJudge(res, finalText, transcript, seq, prefer);
      this.judgedUpToWord = Math.max(this.judgedUpToWord, upTo);
      if (this.partialWords.length >= partialSentFrom) this.partialJudgedLen = Math.max(this.partialJudgedLen, partial.length);
    } catch (e) {
      console.warn("judge failed", e);
      this.judgeFailures++;
      // back off so a down LLM doesn't get hammered (next try in ~15 s)
      this.lastJudgeAt = nowMs + 11_000;
    } finally {
      this.inFlight--;
      if (this.judgePending && !this.busy(Date.now())) {
        this.judgePending = false;
        setTimeout(() => void this.runJudge(Date.now()), 0);
      }
    }
  }

  /**
   * Apply a judge answer. Every quote must be real evidence for its item (isEvidence: verbatim on word
   * boundaries, enough content words, overlaps the item, not negated). `prefer`: word indexes the judged
   * words start at, to place the quote there.
   */
  applyJudge(res: JudgeResponse, transcript: string, withPartial?: string, seq = Infinity, prefer: number[] = []) {
    const ids = new Set(this.items.map((i) => i.id));
    for (const c of res.covered) {
      const item = this.items.find((i) => i.id === c.itemId);
      if (!item || item.matchMode !== "semantic") continue;
      const minWords = this.evidenceMinWords(item);
      const loose = this.loose(item, c.confidence === "high");
      if (!isEvidence(c.evidenceQuote, transcript, item, minWords, loose)) {
        // quote is in the in-progress words only: show it now, confirm when the finished text arrives
        if (withPartial && !isVerbatim(c.evidenceQuote, transcript) && isEvidence(c.evidenceQuote, withPartial, item, minWords, loose) && this.coverage[c.itemId]?.status !== "said")
          this.pendingJudge[c.itemId] = { quote: c.evidenceQuote, confidence: c.confidence, finalsSeen: 0 };
        else if (negatedEvidence(c.evidenceQuote, transcript, item, minWords, loose)) {
          const span = locateQuote(c.evidenceQuote, this.words, prefer);
          // set() never lowers a ✓ already earned elsewhere
          this.set({
            itemId: c.itemId,
            status: "maybe",
            evidenceQuote: c.evidenceQuote,
            heard: c.evidenceQuote,
            reason: negatedReason(c.evidenceQuote),
            startMs: span?.startMs,
            endMs: span?.endMs,
            confidence: "medium",
            source: "live_judge",
          });
        }
        continue;
      }
      const span = locateQuote(c.evidenceQuote, this.words, prefer);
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
      if (!ids.has(f.itemId)) continue;
      const item = this.items.find((i) => i.id === f.itemId);
      if (item?.matchMode !== "forbidden" || !isEvidence(f.evidenceQuote, transcript, item, 1)) continue;
      const span = locateQuote(f.evidenceQuote, this.words, prefer);
      this.set({ itemId: f.itemId, status: "forbidden", evidenceQuote: f.evidenceQuote, startMs: span?.startMs, endMs: span?.endMs, source: "live_judge" });
    }
    // the AI's pick for what to say next; an older check that finished late doesn't override a newer pick
    if (res.nextItemId !== undefined && seq >= this.nextSeq) {
      if (seq !== Infinity) this.nextSeq = seq;
      const item = res.nextItemId ? this.items.find((i) => i.id === res.nextItemId) : undefined;
      const pick = item && item.matchMode !== "forbidden" && this.coverage[item.id]?.status !== "said" ? item.id : null;
      const shown = this.suggestedNext && this.coverage[this.suggestedNext]?.status !== "said" ? this.suggestedNext : null;
      // Stable on screen: a new pick must come back on two checks in a row before it replaces what's shown,
      // and "no pick" keeps the current one. One stray answer never reshuffles the topics.
      if (!pick || pick === shown) this.pendingPick = null;
      else if (pick === this.pendingPick) {
        this.suggestedNext = pick;
        this.pendingPick = null;
      } else this.pendingPick = pick;
    }
    // an older check that finished late doesn't move the beat back
    if (res.currentBeatId && this.beats.some((b) => b.id === res.currentBeatId) && seq >= this.beatSeq) {
      if (seq !== Infinity) this.beatSeq = seq;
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

  /**
   * Final-pass results replace semantic/forbidden states (may upgrade or downgrade), with two limits:
   * a ✓ or ⚠ needs real evidence (isEvidence), and a forbidden phrase the deterministic check heard is
   * never cleared to ✗: at most it becomes ? with the final pass's reason (S2-2).
   */
  applyFinal(results: ItemCoverage[]) {
    const transcript = this.text;
    for (const r0 of results) {
      const r = { ...r0 };
      const item = this.items.find((i) => i.id === r.itemId);
      if (!item || item.matchMode === "exact") continue; // exact items stay deterministic
      const cur = this.coverage[r.itemId];
      if (cur?.status === "forbidden" && cur.source === "exact" && r.status !== "forbidden") {
        this.coverage[r.itemId] = {
          ...cur,
          status: "maybe",
          heard: cur.evidenceQuote,
          reason: `Heard "${cur.evidenceQuote}" — the final check thinks it wasn't a claim${r.reason ? ` (${r.reason})` : ""}. Check it.`,
          source: "final_pass",
        };
        continue;
      }
      const loose = this.loose(item, r.status === "said");
      if (r.status === "said" && cur?.status !== "said" && item.matchMode === "semantic" && !isEvidence(r.evidenceQuote, transcript, item, this.evidenceMinWords(item), loose)) {
        if (negatedEvidence(r.evidenceQuote, transcript, item, this.evidenceMinWords(item), loose)) {
          const span = locateQuote(r.evidenceQuote!, this.words);
          this.coverage[r.itemId] = this.capEmbedded({
            itemId: r.itemId,
            status: "maybe",
            evidenceQuote: r.evidenceQuote,
            heard: r.evidenceQuote,
            reason: negatedReason(r.evidenceQuote!),
            startMs: span?.startMs,
            endMs: span?.endMs,
            confidence: "medium",
            source: "final_pass",
          });
        }
        continue;
      }
      if (r.status === "said" || r.status === "forbidden") {
        if (!isEvidence(r.evidenceQuote, transcript, item, this.evidenceMinWords(item), loose)) continue;
      } else if (r.status === "maybe" && !isVerbatim(r.evidenceQuote, transcript)) continue;
      if (r.evidenceQuote) {
        const span = locateQuote(r.evidenceQuote, this.words);
        r.startMs = span?.startMs;
        r.endMs = span?.endMs;
      }
      this.coverage[r.itemId] = this.capEmbedded({ ...r, source: "final_pass" });
    }
    this.emit();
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
