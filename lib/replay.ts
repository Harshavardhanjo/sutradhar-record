// The guided samples (/sample): part takes replayed through the REAL CoverageEngine.
//
// A sample is a short shoot, part by part: each take is one part of the creator's script. Every word of a
// take is fed to the same engine the record screen runs: in-progress text word by word (provisional ticks),
// then the finished text a moment later (confirmed ticks). So own-words ticks, exact codes and links, and
// near misses like "NIMBU 25" come from the real matcher. After each take the sample holds on the take
// verdict (what was said, what's missing), exactly like the record screen.
// Recorded parts, stated on the page: meaning-only lines use recorded AI-judge answers (verbatim quotes,
// applied through engine.applyJudge, so the same verbatim check applies). For a real video they were
// recorded from a real judge run (scripts/build-real-sample.ts); for the animated take, written by hand.
// So a sample plays the same every time and needs no network.

import { CoverageEngine, type JudgeResponse } from "./match/engine";
import { locateQuote } from "./match/transcript";
import { computeBrandSpan } from "./report";
import { uuid } from "./store/local";
import type { Coverage, ItemCoverage, MustSayItem, Project, Take, TranscriptSegment, Word } from "./types";

export const FINAL_LAG = 350; // speech service: finished text ~0.35 s after the last word

export type Phase = "intro" | "live" | "verdict" | "proof";
export type SampleLine = { text: string; start: number; end: number };
export type SampleEvent = { t: number; kind: "judge"; res: JudgeResponse } | { t: number; kind: "off"; on: boolean };
/** A stop in the walkthrough. `try` shows a hands-on box for the viewer at this step. */
export type Step = { at: number; title: string; body: string; try?: "code" | "meaning" };
/**
 * One take of one part: live from start to stop, then the verdict holds the screen for `hold` ms.
 * With real footage: video time = replay time - videoOffset, and the video pauses at videoEnd (the end of the
 * speech) while the take runs on to `stop` so the last finished line and AI check land, like pressing stop.
 */
export type SampleTake = { partId: string; start: number; stop: number; hold: number; videoOffset?: number; videoEnd?: number };

export type SampleDef = {
  key: string;
  label: string;
  project: () => Project;
  lines: SampleLine[];
  events: SampleEvent[];
  takes: SampleTake[];
  /** end of the replay (the shot list / proof shows from here) */
  total: number;
  steps: Step[];
  intro: { kicker: string; title: string; body: string };
  note: string;
  /** Who is on camera, for the labels ("Michelle"), and their pronoun for the copy. */
  who: { name: string; they: "she" | "he" | "they" };
  /** The before-you-start check shown before the first take: rows, a warning may be fixed after `fixAt` ms. */
  precheck: { label: string; ok: string; warn?: string; fixAt?: number; fixLabel?: string }[];
  /** real footage played through YouTube's own player, times in ms of the video (= replay time) */
  video?: { id: string; credit: { title: string; channel: string; url: string; licence: string } };
};

type Ev =
  | { t: number; kind: "partial"; line: number; words: number }
  | { t: number; kind: "final"; line: number }
  | { t: number; kind: "take"; take: number }
  | { t: number; kind: "verdict"; take: number }
  | { t: number; kind: "proof" }
  | SampleEvent;

export type FeedEntry = { t: number; icon: "✓" | "?" | "→" | "↩" | "■" | "●"; text: string; how?: string; tone: "said" | "maybe" | "seg" | "back" | "stop" };

/** Words of a line, spread evenly over its time span (same in the browser and in the build script). */
export function lineWords(l: SampleLine): Word[] {
  const ws = l.text.split(/\s+/).filter(Boolean);
  const dur = (l.end - l.start) / ws.length;
  return ws.map((w, j) => ({ w, startMs: Math.round(l.start + j * dur), endMs: Math.round(l.start + (j + 1) * dur - 40) }));
}

/** The speech-service stream for a take: a partial after every word, the finished line just after. */
export function speechEvents(lines: SampleLine[]) {
  const evs: ({ t: number; kind: "partial"; line: number; words: number } | { t: number; kind: "final"; line: number })[] = [];
  lines.forEach((l, k) => {
    const words = lineWords(l);
    words.forEach((w, j) => evs.push({ t: w.endMs + 40, kind: "partial", line: k, words: j + 1 }));
    evs.push({ t: l.end + FINAL_LAG, kind: "final", line: k });
  });
  return evs;
}

const ORDER: Record<Ev["kind"], number> = { take: 0, proof: 0, off: 2, partial: 3, final: 4, judge: 5, verdict: 6 };

function buildEvents(def: SampleDef): Ev[] {
  // An AI answer that lands just after the creator pressed stop still counts for that take, as the record
  // screen's double-check after stop would catch it: move it to just before the verdict.
  const events = def.events.map((e) => {
    const tk = def.takes.find((k) => e.t > k.stop && e.t <= k.stop + 4000);
    return e.kind === "judge" && tk ? { ...e, t: tk.stop - 1 } : e;
  });
  const evs: Ev[] = [...speechEvents(def.lines), ...events];
  def.takes.forEach((tk, i) => {
    evs.push({ t: tk.start, kind: "take", take: i });
    evs.push({ t: tk.stop, kind: "verdict", take: i });
  });
  evs.push({ t: def.total, kind: "proof" });
  return evs.sort((a, b) => a.t - b.t || ORDER[a.kind] - ORDER[b.kind]);
}

/** Part items (spoken, not ruled-out) for a part. */
export const partItems = (p: Project, partId: string) => p.items.filter((i) => i.segmentId === partId && !i.nonSpoken && i.matchMode !== "forbidden");

export type TakeResult = { take: number; partId: string; coverage: Coverage; durationMs: number; missing: MustSayItem[] };

export type Snapshot = {
  t: number;
  phase: Phase;
  take: number; // index into def.takes (-1 before the first)
  partId: string;
  takeStart: number;
  coverage: Coverage; // confirmed + provisional, as the creator sees it
  confirmed: Coverage;
  hearing: Set<string>;
  offScript: boolean;
  caption: string; // what OnCue is hearing right now (shown to viewers of the sample, not on the creator's screen)
  speaking: boolean;
  level: number; // 0..1 mouth / meter
  feed: FeedEntry[];
  results: TakeResult[];
  lineIdx: number;
  /** Before the first take: the before-you-start check is on screen. */
  checking: boolean;
  /** Words of the current take said so far; `hit` = the point this word helped tick (for the viewer's transcript). */
  spoken: { id: string; w: string; hit?: string; last?: boolean }[];
};

/** Steps the real engine through a sample's takes. Seek backwards = rebuild (cheap). */
export class Replay {
  readonly def: SampleDef;
  readonly project: Project;
  private evs: Ev[];
  private words: Word[][];
  private engine!: CoverageEngine;
  private i = 0;
  private snap!: Snapshot;
  private prevShown = new Map<string, string>();
  private judgedIds = new Set<string>();

  constructor(def: SampleDef) {
    this.def = def;
    this.project = def.project();
    this.evs = buildEvents(def);
    this.words = def.lines.map(lineWords);
    this.reset();
  }

  /** Items of the part currently on screen. */
  get items(): MustSayItem[] {
    return partItems(this.project, this.snap.partId);
  }

  private newEngine(partId: string) {
    const items = this.project.items.filter((i) => !i.nonSpoken && (i.segmentId === partId || i.matchMode === "forbidden"));
    this.engine = new CoverageEngine({ items, beats: this.project.beats, externalBeats: true });
    this.engine.focusIds = [partId];
    this.prevShown.clear();
    this.judgedIds.clear();
  }

  private reset() {
    const first = this.def.takes[0].partId;
    this.newEngine(first);
    this.i = 0;
    this.snap = {
      t: 0,
      phase: "intro",
      take: -1,
      partId: first,
      takeStart: this.def.takes[0].start,
      coverage: { ...this.engine.coverage },
      confirmed: { ...this.engine.coverage },
      hearing: new Set(),
      offScript: false,
      caption: "",
      speaking: false,
      level: 0,
      feed: [],
      results: [],
      lineIdx: -1,
      checking: false,
      spoken: [],
    };
  }

  label(id: string) {
    const it = this.project.items.find((x) => x.id === id);
    if (!it) return id;
    if (it.matchMode === "exact") return it.textRequired;
    return it.short?.trim() || (it.textRequired.length > 46 ? `${it.textRequired.slice(0, 44)}…` : it.textRequired);
  }

  private refresh(t: number) {
    const conf = { ...this.engine.coverage };
    const shown: Coverage = { ...conf };
    for (const id of this.engine.provisional) shown[id] = { ...(conf[id] ?? { itemId: id }), itemId: id, status: "said", source: "provisional" };
    for (const [id, c] of Object.entries(shown)) {
      const before = this.prevShown.get(id) ?? "missing";
      if (c.status === before) continue;
      this.prevShown.set(id, c.status);
      if (c.status === "said" && before !== "said") {
        const how = this.judgedIds.has(id) ? "AI judged the meaning, quoting the exact words" : "matched on the device · instant";
        this.snap.feed.push({ t, icon: "✓", text: this.label(id), how, tone: "said" });
      } else if (c.status === "maybe") {
        this.snap.feed.push({ t, icon: "?", text: `${this.label(id)}: heard “${c.heard ?? ""}”`, how: c.source === "exact" ? "digits don't match, not ticked" : "AI not sure yet, so no tick", tone: "maybe" });
      }
    }
    this.snap.coverage = shown;
    this.snap.confirmed = conf;
  }

  private title(partId: string) {
    return this.project.beats.find((b) => b.id === partId)?.title ?? partId;
  }

  private apply(e: Ev) {
    const s = this.snap;
    switch (e.kind) {
      case "take": {
        const tk = this.def.takes[e.take];
        this.newEngine(tk.partId);
        s.take = e.take;
        s.partId = tk.partId;
        s.takeStart = tk.start;
        s.phase = "live";
        s.coverage = { ...this.engine.coverage };
        s.confirmed = { ...this.engine.coverage };
        s.hearing = new Set();
        const n = this.def.takes.slice(0, e.take + 1).filter((x) => x.partId === tk.partId).length;
        s.feed.push({ t: e.t, icon: "●", text: `${this.title(tk.partId)} · take ${n}`, how: n > 1 ? "a fresh take of the same part" : "recording this part", tone: "seg" });
        break;
      }
      case "verdict": {
        const tk = this.def.takes[e.take];
        const missing = partItems(this.project, tk.partId).filter((i) => i.required && this.engine.coverage[i.id]?.status !== "said");
        s.results = [...s.results.filter((r) => r.take !== e.take), { take: e.take, partId: tk.partId, coverage: { ...this.engine.coverage }, durationMs: tk.stop - tk.start, missing }];
        s.phase = "verdict";
        s.caption = "";
        s.speaking = false;
        s.hearing = new Set();
        s.feed.push({ t: e.t, icon: "■", text: missing.length ? `Stopped: ${missing.length} ${missing.length === 1 ? "point" : "points"} missing` : "Stopped: every point said", tone: "stop" });
        break;
      }
      case "proof":
        s.phase = "proof";
        s.caption = "";
        s.speaking = false;
        break;
      case "off":
        s.offScript = e.on;
        if (e.on) s.feed.push({ t: e.t, icon: "↩", text: "Off script: nudged back", how: "nothing said matches the part", tone: "back" });
        break;
      case "partial": {
        if (s.phase !== "live") break;
        const text = this.words[e.line].slice(0, e.words).map((w) => w.w).join(" ");
        s.caption = text;
        s.lineIdx = e.line;
        s.hearing = this.engine.updatePartial(text);
        this.refresh(e.t);
        break;
      }
      case "final": {
        if (s.phase !== "live") break;
        const l = this.def.lines[e.line];
        const seg: TranscriptSegment = { id: `r${e.line}`, text: l.text, startMs: l.start, endMs: l.end, words: this.words[e.line], isFinal: true };
        this.engine.addFinal(seg);
        s.hearing = new Set();
        this.refresh(e.t);
        break;
      }
      case "judge": {
        if (s.phase !== "live") break;
        for (const c of e.res.covered) if (this.engine.coverage[c.itemId]?.status !== "said") this.judgedIds.add(c.itemId);
        this.engine.applyJudge(e.res, this.engine.text);
        this.refresh(e.t);
        break;
      }
    }
  }

  /** Advance (or rewind) to time t and return the snapshot. */
  at(t: number): Snapshot {
    if (t < this.snap.t) this.reset();
    while (this.i < this.evs.length && this.evs[this.i].t <= t) this.apply(this.evs[this.i++]);
    const s = this.snap;
    s.t = t;
    const words = s.lineIdx >= 0 ? this.words[s.lineIdx] : undefined;
    const l = s.lineIdx >= 0 ? this.def.lines[s.lineIdx] : undefined;
    const inLine = !!l && t >= l.start && t <= l.end && s.phase === "live";
    s.speaking = inLine;
    if (inLine && words) {
      const w = words.find((x) => t >= x.startMs && t <= x.endMs);
      const ph = w ? (t - w.startMs) / Math.max(1, w.endMs - w.startMs) : 0;
      s.level = w ? Math.sin(Math.PI * ph) * (0.55 + 0.45 * ((w.w.length % 4) / 3)) : 0.08;
    } else s.level = 0;
    if (!inLine && s.phase === "live" && l && t > l.end + 1500) s.caption = "";
    s.checking = s.phase === "intro" && t >= 0;
    s.spoken = this.spokenAt(t);
    return { ...s, feed: [...s.feed], hearing: new Set(s.hearing), results: [...s.results] };
  }

  /** The current take's words up to t, marking those inside a ticked point's quote (from the confirmed spans). */
  private spokenAt(t: number) {
    const s = this.snap;
    const tk = this.def.takes[s.take];
    if (!tk || s.phase === "intro") return [];
    const spans = Object.values(s.confirmed)
      .filter((c) => c.status === "said" && c.startMs !== undefined && c.endMs !== undefined)
      .map((c) => ({ id: c.itemId, a: c.startMs!, b: c.endMs! }));
    const out: { id: string; w: string; hit?: string; last?: boolean }[] = [];
    this.def.lines.forEach((l, k) => {
      if (l.start < tk.start || l.end > tk.stop) return;
      this.words[k].forEach((w, j) => {
        if (w.startMs > t) return;
        const sp = spans.find((x) => w.startMs >= x.a - 5 && w.endMs <= x.b + 5);
        // a stable id per spoken word, so the viewer's transcript doesn't rebuild (and re-animate) as it scrolls
        out.push({ id: `${k}.${j}`, w: w.w, hit: sp?.id, last: !!sp && Math.abs(w.endMs - sp.b) <= 5 });
      });
    });
    return out.slice(-90);
  }

  /** A real project with its part takes, so "Open the take log" shows exactly these takes. */
  toProject(): { project: Project; takeId: string } {
    const p: Project = { ...this.project, id: uuid(), takes: [], confirmed: true };
    const judged = this.evs.filter((e): e is Extract<Ev, { kind: "judge" }> => e.kind === "judge");
    let lastId = "";
    this.def.takes.forEach((tk, k) => {
      const tl = this.def.lines.map((l, i) => ({ l, words: this.words[i] })).filter((x) => x.l.start >= tk.start && x.l.end <= tk.stop);
      if (!tl.length) return;
      const t0 = tk.start;
      const segs: TranscriptSegment[] = tl.map((x, i) => ({
        id: `t${k}-${i}`,
        text: x.l.text,
        startMs: x.l.start - t0,
        endMs: x.l.end - t0,
        words: x.words.map((w) => ({ ...w, startMs: w.startMs - t0, endMs: w.endMs - t0 })),
        isFinal: true,
      }));
      const items = p.items.filter((i) => !i.nonSpoken && (i.segmentId === tk.partId || i.matchMode === "forbidden"));
      const e = new CoverageEngine({ items, beats: p.beats, externalBeats: true });
      for (const sg of segs) e.addFinal(sg);
      for (const j of judged.filter((x) => x.t >= tk.start && x.t <= tk.stop + 3000))
        for (const c of j.res.covered) {
          if (!items.some((i) => i.id === c.itemId) || e.coverage[c.itemId]?.status === "said") continue;
          const span = locateQuote(c.evidenceQuote, e.wordList);
          if (!span) continue;
          const cov: ItemCoverage = { itemId: c.itemId, status: c.confidence === "high" ? "said" : "maybe", evidenceQuote: c.evidenceQuote, startMs: span.startMs, endMs: span.endMs, confidence: c.confidence, source: "live_judge" };
          e.coverage[c.itemId] = cov;
        }
      const durationMs = tk.stop - tk.start;
      const coverage = { ...e.coverage };
      const done = items.every((i) => !i.required || i.matchMode === "forbidden" || coverage[i.id]?.status === "said");
      const idx = this.def.takes.slice(0, k + 1).filter((x) => x.partId === tk.partId).length;
      const isBrand = !!p.beats.find((b) => b.id === tk.partId)?.isIntegration;
      const take: Take = {
        id: uuid(),
        projectId: p.id,
        idx,
        parentTakeId: null,
        startedAt: new Date(Date.now() - (8 - k) * 60_000).toISOString(),
        endedAt: new Date(Date.now() - (7 - k) * 60_000).toISOString(),
        durationMs,
        segments: segs,
        coverage,
        brandSpan: isBrand ? computeBrandSpan(items, coverage, durationMs) : null,
        hasVideo: false,
        hasAudio: false,
        sttProvider: "sample",
        beatEvents: [{ beatId: tk.partId, atMs: 0, via: "manual" }],
        finalPassDone: true,
        partId: tk.partId,
        keep: done && !p.takes.some((x) => x.partId === tk.partId && x.keep),
      };
      p.takes.push(take);
      lastId = take.id;
    });
    return { project: p, takeId: lastId };
  }
}
