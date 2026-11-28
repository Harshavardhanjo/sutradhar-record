// The guided sample (/sample): a scripted take replayed through the REAL CoverageEngine.
//
// What is real: every tick from the creator's own words, the brand name, the link and the promo code
// comes from the same matcher the record screen runs (in-progress text → provisional tick, finished text →
// confirmed), including the "NIMBU 25" near miss being held at "?".
// What is scripted: the four meaning-only lines use recorded AI-judge answers (verbatim quotes, applied
// through engine.applyJudge, so the same server-side checks apply), and segment moves follow the timeline
// instead of the live SegmentTracker, so the replay is identical every time. No network calls.
//
// A real clip can replace the animated creator later: keep LINES' text, retime WORD_MS / gaps to the clip.

import { CoverageEngine, type JudgeResponse } from "./match/engine";
import { locateQuote } from "./match/transcript";
import { computeBrandSpan } from "./report";
import { newDemoScriptProject, uuid } from "./store/local";
import type { Coverage, ItemCoverage, MustSayItem, Project, Take, TranscriptSegment, Word } from "./types";

export const WORD_MS = 330;
const FINAL_LAG = 350; // speech service: finished text ~0.35 s after the last word (sim)
const JUDGE_LAG = 1000; // AI judge answer after the finished text (measured p50 ≈ 1.0–1.4 s)

type Line = { text: string; seg: string; gapAfter?: number; judge?: { itemId: string; quote: string }[]; pickup?: boolean };

/** The sample creator's take. Segment ids follow lib/demo.ts DEMO_SCRIPT (s1 Hook … s5 Outro). */
export const LINES: Line[] = [
  { text: "Hey guys, it's like 40 degrees outside and I'm heading to cricket practice.", seg: "s1" },
  { text: "So today I'll show you how I actually stay fit in this crazy heat.", seg: "s1", gapAfter: 1600 },
  {
    text: "Every morning I'm up at 6 and I do two hours of batting in the nets.",
    seg: "s2",
    judge: [{ itemId: "s2-p1", quote: "Every morning I'm up at 6 and I do two hours of batting in the nets." }],
    gapAfter: 2600,
  },
  { text: "And last week I actually got dizzy during practice because I was so dehydrated.", seg: "s2", gapAfter: 1000 },
  { text: "Oh and did you guys see that last over in the final yesterday? Unreal.", seg: "s2", gapAfter: 3400 },
  {
    text: "Okay, quick break. This video is sponsored by NimbuFresh.",
    seg: "s3",
    judge: [{ itemId: "disclosure", quote: "This video is sponsored by NimbuFresh." }],
  },
  {
    text: "After practice this is what I drink, it's sugar-free and it's got electrolytes for summer heat.",
    seg: "s3",
    judge: [{ itemId: "sugarfree", quote: "it's sugar-free and it's got electrolytes for summer heat." }],
    gapAfter: 1800,
  },
  { text: "Use code NIMBU 25 for twenty percent off.", seg: "s3", gapAfter: 3200 },
  {
    text: "And the link is in the description, nimbufresh dot example slash creator.",
    seg: "s3",
    judge: [{ itemId: "cta", quote: "the link is in the description," }],
    gapAfter: 1400,
  },
  { text: "Tell me your summer routine down in the comments.", seg: "s4" },
  { text: "And subscribe, because my match day vlog drops next week.", seg: "s4", gapAfter: 2600 },
  { text: "See you in the next one, and stay hydrated!", seg: "s5", gapAfter: 1800 },
  { text: "One more thing, use code NIMBU20 for twenty percent off.", seg: "s3", pickup: true, gapAfter: 2500 },
];

export type Phase = "intro" | "live" | "wrap" | "pickup" | "proof";

type Ev =
  | { t: number; kind: "partial"; line: number; words: number }
  | { t: number; kind: "final"; line: number }
  | { t: number; kind: "judge"; line: number; itemId: string; quote: string }
  | { t: number; kind: "seg"; seg: string }
  | { t: number; kind: "off"; on: boolean }
  | { t: number; kind: "phase"; phase: Phase };

export type FeedEntry = { t: number; icon: "✓" | "?" | "→" | "↩" | "■" | "●"; text: string; how?: string; tone: "said" | "maybe" | "seg" | "back" | "stop" };

type Timed = { line: Line; start: number; end: number; words: Word[] };

function layout() {
  const timed: Timed[] = [];
  const evs: Ev[] = [];
  let t = 600;
  let stopAt = 0;
  LINES.forEach((line, k) => {
    if (line.pickup) {
      // the wrap: stop, show what's missing, then the pickup
      stopAt = t;
      evs.push({ t, kind: "phase", phase: "wrap" });
      t += 5200;
      evs.push({ t, kind: "phase", phase: "pickup" });
      t += 900;
    }
    const ws = line.text.split(/\s+/);
    const start = t;
    const words = ws.map((w, j) => ({ w, startMs: start + j * WORD_MS, endMs: start + (j + 1) * WORD_MS - 40 }));
    const end = start + ws.length * WORD_MS;
    timed.push({ line, start, end, words });
    const prev = LINES[k - 1];
    if (!line.pickup && (!prev || prev.seg !== line.seg)) evs.push({ t: start + 3 * WORD_MS, kind: "seg", seg: line.seg });
    if (line.pickup) evs.push({ t: start, kind: "seg", seg: line.seg });
    ws.forEach((_, j) => evs.push({ t: start + (j + 1) * WORD_MS, kind: "partial", line: k, words: j + 1 }));
    evs.push({ t: end + FINAL_LAG, kind: "final", line: k });
    for (const j of line.judge ?? []) evs.push({ t: end + FINAL_LAG + JUDGE_LAG, kind: "judge", line: k, itemId: j.itemId, quote: j.quote });
    t = end + 900 + (line.gapAfter ?? 0);
  });
  // drift: "Oh and did you guys see…" — off-script cue after a few words, cleared when the brand starts
  const drift = timed[4];
  evs.push({ t: drift.start + 6 * WORD_MS, kind: "off", on: true });
  evs.push({ t: timed[5].start + 2 * WORD_MS, kind: "off", on: false });
  evs.push({ t: t, kind: "phase", phase: "proof" });
  evs.sort((a, b) => a.t - b.t || order(a) - order(b));
  return { timed, evs, total: t, stopAt };
}
const order = (e: Ev) => ({ phase: 0, seg: 1, off: 2, partial: 3, final: 4, judge: 5 })[e.kind];

const L = layout();
export const TOTAL_MS = L.total;
export const STOP_AT = L.stopAt;
export const lineStart = (k: number) => L.timed[k].start;
export const lineEnd = (k: number) => L.timed[k].end;

/** Narration: one step per idea. `at` = where the step starts on the timeline. */
export const STEPS: { at: number; title: string; body: string }[] = [
  {
    at: 0,
    title: "Ticks as she talks",
    body: "Each point on her script ticks off the moment she says it, in her own words, not read out word for word. This part runs on the device, in well under a second.",
  },
  {
    at: lineStart(2),
    title: "It understands meaning",
    body: "“Up at 6 … two hours of batting” isn't the scripted wording. The AI judges the meaning and ticks it about a second later, quoting her exact words as proof.",
  },
  {
    at: lineStart(3),
    title: "It knows when she drifts",
    body: "She skips her coach line and wanders into match talk. OnCue notices she's off script and points her back to what's left in this part.",
  },
  {
    at: lineStart(5),
    title: "Brand time",
    body: "She starts the sponsor bit, and OnCue follows her there. The prompter now shows the lines NimbuFresh paid for, one at a time.",
  },
  {
    at: lineStart(7),
    title: "Strict where it matters",
    body: "She says “NIMBU 25”. The code is NIMBU20, so it is not ticked: OnCue shows a ? and what it heard. Codes, prices and links must match exactly.",
  },
  {
    at: lineStart(9),
    title: "It won't let it slide",
    body: "She has moved on, but the code never landed. The prompter keeps it up top: “Brand part not finished”.",
  },
  {
    at: STOP_AT,
    title: "Before she packs up",
    body: "She stops. OnCue lists what's missing: one of her own points (her call) and the brand's promo code (must fix). A ten-second pickup fixes the code.",
  },
  {
    at: TOTAL_MS,
    title: "Proof for the brand",
    body: "Every line the brand asked for, with the moment and her exact words. The editor gets a marked-up take log; the brand gets a share link.",
  },
];

export type Snapshot = {
  t: number;
  phase: Phase;
  coverage: Coverage; // confirmed + provisional, as the creator sees it
  confirmed: Coverage;
  hearing: Set<string>;
  segId: string | null;
  offScript: boolean;
  caption: string; // what OnCue is hearing right now
  speaking: boolean;
  level: number; // 0..1 mouth / meter
  feed: FeedEntry[];
  lineIdx: number;
};

/** Steps the real engine through the timeline. Seek backwards = rebuild (cheap: ~200 events). */
export class Replay {
  readonly project: Project;
  readonly items: MustSayItem[];
  private engine!: CoverageEngine;
  private i = 0;
  private snap!: Snapshot;
  private prevShown = new Map<string, string>();
  private judgedIds = new Set<string>();

  constructor() {
    this.project = newDemoScriptProject();
    this.project.title = "Summer cricket vlog × NimbuFresh (sample)";
    this.items = this.project.items;
    this.reset();
  }

  private reset() {
    this.engine = new CoverageEngine({ items: this.items, beats: this.project.beats, externalBeats: true });
    this.i = 0;
    this.prevShown.clear();
    this.judgedIds.clear();
    this.snap = {
      t: 0,
      phase: "intro",
      coverage: { ...this.engine.coverage },
      confirmed: { ...this.engine.coverage },
      hearing: new Set(),
      segId: null,
      offScript: false,
      caption: "",
      speaking: false,
      level: 0,
      feed: [],
      lineIdx: -1,
    };
  }

  private label(id: string) {
    const it = this.items.find((x) => x.id === id);
    if (!it) return id;
    if (it.matchMode === "exact") return it.textRequired;
    if (/^s\d+-/.test(it.id)) return it.textRequired.length > 46 ? `${it.textRequired.slice(0, 44)}…` : it.textRequired;
    return it.short ?? it.textRequired;
  }

  private refresh(t: number, how: string) {
    const conf = { ...this.engine.coverage };
    const shown: Coverage = { ...conf };
    for (const id of this.engine.provisional) shown[id] = { ...(conf[id] ?? { itemId: id }), itemId: id, status: "said", source: "provisional" };
    for (const [id, c] of Object.entries(shown)) {
      const before = this.prevShown.get(id) ?? "missing";
      if (c.status === before) continue;
      this.prevShown.set(id, c.status);
      if (c.status === "said" && before !== "said") {
        const ai = this.judgedIds.has(id);
        this.snap.feed.push({ t, icon: "✓", text: this.label(id), how: ai ? "AI judged the meaning · ~1.3 s" : how, tone: "said" });
      } else if (c.status === "maybe") {
        this.snap.feed.push({ t, icon: "?", text: `${this.label(id)}: heard “${c.heard ?? ""}”`, how: "digits don't match, not ticked", tone: "maybe" });
      }
    }
    this.snap.coverage = shown;
    this.snap.confirmed = conf;
  }

  private apply(e: Ev) {
    const s = this.snap;
    switch (e.kind) {
      case "phase":
        s.phase = e.phase;
        if (e.phase === "wrap") {
          s.feed.push({ t: e.t, icon: "■", text: "Stopped. 2 lines missing", tone: "stop" });
          s.caption = "";
          s.speaking = false;
        }
        if (e.phase === "pickup") s.feed.push({ t: e.t, icon: "●", text: "Pickup: just the promo code", tone: "seg" });
        if (e.phase === "proof") {
          s.caption = "";
          s.speaking = false;
        }
        break;
      case "seg": {
        if (s.segId !== e.seg) {
          s.segId = e.seg;
          this.engine.beatEvents.push({ beatId: e.seg, atMs: e.t, via: "auto" });
          if (s.phase !== "pickup") s.feed.push({ t: e.t, icon: "→", text: this.project.beats.find((b) => b.id === e.seg)?.title ?? e.seg, how: "followed her to the next part", tone: "seg" });
        }
        if (s.phase === "intro") s.phase = "live";
        break;
      }
      case "off":
        s.offScript = e.on;
        if (e.on) s.feed.push({ t: e.t, icon: "↩", text: "Off script: nudged back", how: "nothing she said matches the script", tone: "back" });
        break;
      case "partial": {
        const tl = L.timed[e.line];
        const text = tl.words.slice(0, e.words).map((w) => w.w).join(" ");
        s.caption = text;
        s.lineIdx = e.line;
        if (s.phase === "intro") s.phase = "live";
        s.hearing = this.engine.updatePartial(text);
        this.refresh(e.t, "matched on the device · instant");
        break;
      }
      case "final": {
        const tl = L.timed[e.line];
        const seg: TranscriptSegment = { id: `r${e.line}`, text: tl.line.text, startMs: tl.start, endMs: tl.end, words: tl.words, isFinal: true };
        this.engine.addFinal(seg);
        s.hearing = new Set();
        this.refresh(e.t, "matched on the device · instant");
        break;
      }
      case "judge": {
        const res: JudgeResponse = { covered: [{ itemId: e.itemId, evidenceQuote: e.quote, confidence: "high" }], forbiddenHits: [], currentBeatId: null };
        this.judgedIds.add(e.itemId);
        this.engine.applyJudge(res, this.engine.text);
        this.refresh(e.t, "AI judged the meaning");
        break;
      }
    }
  }

  /** Advance (or rewind) to time t and return the snapshot. */
  at(t: number): Snapshot {
    if (t < this.snap.t) this.reset();
    while (this.i < L.evs.length && L.evs[this.i].t <= t) this.apply(L.evs[this.i++]);
    const s = this.snap;
    s.t = t;
    // mouth / meter: speaking while inside a word
    const tl = s.lineIdx >= 0 ? L.timed[s.lineIdx] : undefined;
    const inLine = !!tl && t >= tl.start && t <= tl.end && (s.phase === "live" || s.phase === "pickup");
    s.speaking = inLine;
    if (inLine && tl) {
      const w = tl.words.find((x) => t >= x.startMs && t <= x.endMs);
      const ph = w ? (t - w.startMs) / (w.endMs - w.startMs) : 0;
      s.level = w ? Math.sin(Math.PI * ph) * (0.55 + 0.45 * ((w.w.length % 4) / 3)) : 0.08;
    } else s.level = 0;
    if (!inLine && s.phase === "live" && tl && t > tl.end + 1500) s.caption = "";
    return { ...s, feed: [...s.feed], hearing: new Set(s.hearing) };
  }

  /** A real project + takes from the replay, so "Open the full take log" shows exactly this take. */
  toProject(): { project: Project; takeId: string } {
    const p: Project = { ...this.project, id: uuid(), takes: [], confirmed: true };
    const mainLines = L.timed.filter((x) => !x.line.pickup);
    const pick = L.timed.filter((x) => x.line.pickup);
    const mk = (tl: Timed[], items: MustSayItem[], parent: string | null, judged: boolean): Take => {
      const t0 = tl[0].start - 600;
      const segs: TranscriptSegment[] = tl.map((x, k) => ({
        id: `t${k}`,
        text: x.line.text,
        startMs: x.start - t0,
        endMs: x.end - t0,
        words: x.words.map((w) => ({ ...w, startMs: w.startMs - t0, endMs: w.endMs - t0 })),
        isFinal: true,
      }));
      const e = new CoverageEngine({ items, beats: p.beats, externalBeats: true });
      for (const s of segs) e.addFinal(s);
      if (judged)
        for (const x of tl)
          for (const j of x.line.judge ?? []) {
            const span = locateQuote(j.quote, e.wordList);
            const c: ItemCoverage = { itemId: j.itemId, status: "said", evidenceQuote: j.quote, startMs: span?.startMs, endMs: span?.endMs, confidence: "high", source: "live_judge" };
            e.coverage[j.itemId] = c;
          }
      const durationMs = segs[segs.length - 1].endMs + 1500;
      const coverage = { ...e.coverage };
      const firstOf = (seg: string) => segs[tl.findIndex((x) => x.line.seg === seg)]?.startMs;
      return {
        id: uuid(),
        projectId: p.id,
        idx: 1,
        parentTakeId: parent,
        startedAt: new Date(Date.now() - 6 * 60_000).toISOString(),
        endedAt: new Date(Date.now() - 5 * 60_000).toISOString(),
        durationMs,
        segments: segs,
        coverage,
        brandSpan: parent ? null : computeBrandSpan(items, coverage, durationMs),
        hasVideo: false,
        hasAudio: false,
        sttProvider: "sample",
        beatEvents: parent ? [] : ["s1", "s2", "s3", "s4", "s5"].map((b) => ({ beatId: b, atMs: firstOf(b) ?? 0, via: "auto" as const })),
        finalPassDone: true,
      };
    };
    const main = mk(mainLines, p.items, null, true);
    const pickup = mk(pick, p.items.filter((i) => i.id === "promo" || i.matchMode === "forbidden"), main.id, false);
    p.takes = [main, pickup];
    return { project: p, takeId: main.id };
  }
}
