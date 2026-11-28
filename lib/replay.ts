// The guided samples (/sample): a take replayed through the REAL CoverageEngine.
//
// Every word of the take is fed to the same engine the record screen runs: in-progress text word by word
// (provisional ticks), then the finished text a moment later (confirmed ticks). So every tick from the
// creator's own words, exact codes and links, and near misses like "NIMBU 25" come from the real matcher.
// Recorded parts, stated on the page:
//   - meaning-only lines use recorded AI-judge answers (verbatim quotes, applied through engine.applyJudge,
//     so the same verbatim check applies). For the real video they were recorded from a real judge run
//     (scripts/build-real-sample.ts); for the animated take they were written by hand;
//   - segment moves are replayed from the timeline (for the real video: what the real tracker did in that run).
// So it plays the same every time and needs no network.

import { CoverageEngine, type JudgeResponse } from "./match/engine";
import { locateQuote } from "./match/transcript";
import { computeBrandSpan } from "./report";
import { uuid } from "./store/local";
import type { Coverage, ItemCoverage, MustSayItem, Project, Take, TranscriptSegment, Word } from "./types";

export const FINAL_LAG = 350; // speech service: finished text ~0.35 s after the last word

export type Phase = "intro" | "live" | "wrap" | "pickup" | "proof";
export type SampleLine = { text: string; start: number; end: number; pickup?: boolean };
export type SampleEvent =
  | { t: number; kind: "seg"; seg: string }
  | { t: number; kind: "judge"; res: JudgeResponse }
  | { t: number; kind: "off"; on: boolean };
export type Step = { at: number; title: string; body: string };

export type SampleDef = {
  key: string;
  label: string;
  project: () => Project;
  lines: SampleLine[];
  events: SampleEvent[];
  /** end of the replay (proof shows from here) */
  total: number;
  /** recording stops here (wrap card) */
  stopAt: number;
  /** a pickup recording starts here (optional) */
  pickupAt?: number;
  steps: Step[];
  intro: { kicker: string; title: string; body: string };
  note: string;
  /** real footage played through YouTube's own player, times in ms of the video */
  video?: { id: string; start: number; end: number; credit: { title: string; channel: string; url: string; licence: string } };
};

type Ev =
  | { t: number; kind: "partial"; line: number; words: number }
  | { t: number; kind: "final"; line: number }
  | { t: number; kind: "phase"; phase: Phase }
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

const order = (e: Ev) => ({ phase: 0, seg: 1, off: 2, partial: 3, final: 4, judge: 5 })[e.kind];

function buildEvents(def: SampleDef): Ev[] {
  const evs: Ev[] = [...speechEvents(def.lines), ...def.events];
  evs.push({ t: def.stopAt, kind: "phase", phase: "wrap" });
  if (def.pickupAt) evs.push({ t: def.pickupAt, kind: "phase", phase: "pickup" });
  evs.push({ t: def.total, kind: "phase", phase: "proof" });
  return evs.sort((a, b) => a.t - b.t || order(a) - order(b));
}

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

/** Steps the real engine through a sample's timeline. Seek backwards = rebuild (cheap). */
export class Replay {
  readonly def: SampleDef;
  readonly project: Project;
  readonly items: MustSayItem[];
  private evs: Ev[];
  private words: Word[][];
  private engine!: CoverageEngine;
  private i = 0;
  private snap!: Snapshot;
  private prevShown = new Map<string, string>();
  private judgedIds = new Map<string, number>(); // item → final time of the line it was judged from

  constructor(def: SampleDef) {
    this.def = def;
    this.project = def.project();
    this.items = this.project.items;
    this.evs = buildEvents(def);
    this.words = def.lines.map(lineWords);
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

  label(id: string) {
    const it = this.items.find((x) => x.id === id);
    if (!it) return id;
    if (it.matchMode === "exact") return it.textRequired;
    if (/^s\d+-/.test(it.id)) return it.textRequired.length > 46 ? `${it.textRequired.slice(0, 44)}…` : it.textRequired;
    return it.short ?? it.textRequired;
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
        const ai = this.judgedIds.get(id);
        const how = ai !== undefined ? "AI judged the meaning, quoting the exact words" : "matched on the device · instant";
        this.snap.feed.push({ t, icon: "✓", text: this.label(id), how, tone: "said" });
      } else if (c.status === "maybe") {
        this.snap.feed.push({ t, icon: "?", text: `${this.label(id)}: heard “${c.heard ?? ""}”`, how: c.source === "exact" ? "digits don't match, not ticked" : "AI not sure yet, so no tick", tone: "maybe" });
      }
    }
    this.snap.coverage = shown;
    this.snap.confirmed = conf;
  }

  private apply(e: Ev) {
    const s = this.snap;
    switch (e.kind) {
      case "phase": {
        s.phase = e.phase;
        if (e.phase === "wrap") {
          const n = this.missing(s.confirmed).length;
          s.feed.push({ t: e.t, icon: "■", text: n ? `Stopped. ${n} ${n === 1 ? "point" : "lines"} missing` : "Stopped. Nothing missing", tone: "stop" });
          s.caption = "";
          s.speaking = false;
        }
        if (e.phase === "pickup") s.feed.push({ t: e.t, icon: "●", text: "Pickup: just the promo code", tone: "seg" });
        if (e.phase === "proof") {
          s.caption = "";
          s.speaking = false;
        }
        break;
      }
      case "seg": {
        if (s.segId !== e.seg) {
          s.segId = e.seg;
          this.engine.beatEvents.push({ beatId: e.seg, atMs: e.t, via: "auto" });
          if (s.phase !== "pickup") s.feed.push({ t: e.t, icon: "→", text: this.project.beats.find((b) => b.id === e.seg)?.title ?? e.seg, how: "followed the creator to this part", tone: "seg" });
        }
        if (s.phase === "intro") s.phase = "live";
        break;
      }
      case "off":
        s.offScript = e.on;
        if (e.on) s.feed.push({ t: e.t, icon: "↩", text: "Off script: nudged back", how: "nothing said matches the script", tone: "back" });
        break;
      case "partial": {
        const text = this.words[e.line].slice(0, e.words).map((w) => w.w).join(" ");
        s.caption = text;
        s.lineIdx = e.line;
        if (s.phase === "intro") s.phase = "live";
        s.hearing = this.engine.updatePartial(text);
        this.refresh(e.t);
        break;
      }
      case "final": {
        const l = this.def.lines[e.line];
        const seg: TranscriptSegment = { id: `r${e.line}`, text: l.text, startMs: l.start, endMs: l.end, words: this.words[e.line], isFinal: true };
        this.engine.addFinal(seg);
        s.hearing = new Set();
        this.refresh(e.t);
        break;
      }
      case "judge": {
        const spoken = this.lastFinalBefore(e.t);
        for (const c of e.res.covered) if (!this.judgedIds.has(c.itemId) && this.engine.coverage[c.itemId]?.status !== "said") this.judgedIds.set(c.itemId, spoken);
        this.engine.applyJudge(e.res, this.engine.text);
        this.refresh(e.t);
        break;
      }
    }
  }

  private lastFinalBefore(t: number) {
    let end = 0;
    for (const l of this.def.lines) if (l.end + FINAL_LAG <= t) end = l.end + FINAL_LAG;
    return end;
  }

  /** Required spoken lines not said (yet), brand first. */
  missing(cov: Coverage) {
    return this.items
      .filter((i) => i.required && !i.nonSpoken && i.matchMode !== "forbidden" && cov[i.id]?.status !== "said")
      .sort((a, b) => Number(/^s\d+-/.test(a.id)) - Number(/^s\d+-/.test(b.id)));
  }

  /** Advance (or rewind) to time t and return the snapshot. */
  at(t: number): Snapshot {
    if (t < this.snap.t) this.reset();
    while (this.i < this.evs.length && this.evs[this.i].t <= t) this.apply(this.evs[this.i++]);
    const s = this.snap;
    s.t = t;
    const words = s.lineIdx >= 0 ? this.words[s.lineIdx] : undefined;
    const l = s.lineIdx >= 0 ? this.def.lines[s.lineIdx] : undefined;
    const inLine = !!l && t >= l.start && t <= l.end && (s.phase === "live" || s.phase === "pickup");
    s.speaking = inLine;
    if (inLine && words) {
      const w = words.find((x) => t >= x.startMs && t <= x.endMs);
      const ph = w ? (t - w.startMs) / Math.max(1, w.endMs - w.startMs) : 0;
      s.level = w ? Math.sin(Math.PI * ph) * (0.55 + 0.45 * ((w.w.length % 4) / 3)) : 0.08;
    } else s.level = 0;
    if (!inLine && s.phase === "live" && l && t > l.end + 1500) s.caption = "";
    return { ...s, feed: [...s.feed], hearing: new Set(s.hearing) };
  }

  /** A real project + takes from the replay, so "Open the full take log" shows exactly this take. */
  toProject(): { project: Project; takeId: string } {
    const p: Project = { ...this.project, id: uuid(), takes: [], confirmed: true };
    const all = this.def.lines.map((l, k) => ({ l, words: this.words[k] }));
    const judged = this.evs.filter((e): e is Extract<Ev, { kind: "judge" }> => e.kind === "judge" && e.t < this.def.stopAt);
    const brandIds = new Set(p.items.filter((i) => !/^s\d+-/.test(i.id)).map((i) => i.id));
    const mk = (tl: typeof all, items: MustSayItem[], parent: string | null, withJudge: boolean): Take => {
      const t0 = parent ? tl[0].l.start - 600 : 0;
      const segs: TranscriptSegment[] = tl.map((x, k) => ({
        id: `t${k}`,
        text: x.l.text,
        startMs: x.l.start - t0,
        endMs: x.l.end - t0,
        words: x.words.map((w) => ({ ...w, startMs: w.startMs - t0, endMs: w.endMs - t0 })),
        isFinal: true,
      }));
      const e = new CoverageEngine({ items, beats: p.beats, externalBeats: true });
      for (const s of segs) e.addFinal(s);
      if (withJudge)
        for (const j of judged)
          for (const c of j.res.covered) {
            if (!items.some((i) => i.id === c.itemId) || e.coverage[c.itemId]?.status === "said") continue;
            const span = locateQuote(c.evidenceQuote, e.wordList);
            if (!span) continue;
            const cov: ItemCoverage = { itemId: c.itemId, status: c.confidence === "high" ? "said" : "maybe", evidenceQuote: c.evidenceQuote, startMs: span.startMs, endMs: span.endMs, confidence: c.confidence, source: "live_judge" };
            e.coverage[c.itemId] = cov;
          }
      const durationMs = segs[segs.length - 1].endMs + 1500;
      const coverage = { ...e.coverage };
      const segEvents = this.evs.filter((x): x is Extract<Ev, { kind: "seg" }> => x.kind === "seg" && x.t < this.def.stopAt);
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
        brandSpan: parent || !brandIds.size ? null : computeBrandSpan(items, coverage, durationMs),
        hasVideo: false,
        hasAudio: false,
        sttProvider: "sample",
        beatEvents: parent ? [] : segEvents.map((x) => ({ beatId: x.seg, atMs: x.t, via: "auto" as const })),
        finalPassDone: true,
      };
    };
    const main = mk(
      all.filter((x) => !x.l.pickup),
      p.items,
      null,
      true,
    );
    p.takes = [main];
    const pick = all.filter((x) => x.l.pickup);
    if (pick.length) p.takes.push(mk(pick, p.items.filter((i) => i.id === "promo" || i.matchMode === "forbidden"), main.id, false));
    return { project: p, takeId: main.id };
  }
}
