// Records the real-creator sample's live run: feeds The Tech Girl clip's words (from its captions) through
// the real CoverageEngine + SegmentTracker + live AI judge exactly like the record screen does (partials word
// by word, a judge call after each finished line with the same focus rules, tracker hints, auto-advance),
// in virtual time. Saves the judge answers (at finished-line time + measured latency) and the segment moves
// to lib/samples/techgirl.events.json, which the browser replays. Run: npx tsx scripts/build-real-sample.ts
import { existsSync, writeFileSync } from "node:fs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

import { CoverageEngine, type JudgeRequest, type JudgeResponse } from "../lib/match/engine";
import { SegmentTracker } from "../lib/match/segments";
import { lineWords, speechEvents, FINAL_LAG, type SampleEvent } from "../lib/replay";
import { TECHGIRL_LINES, techGirlProject } from "../lib/samples/techgirl";
import type { Coverage, TranscriptSegment } from "../lib/types";

async function main() {
  const services = await import("../lib/llm/services");
  const project = techGirlProject();
  const items = project.items;
  const beats = project.beats;
  const out: SampleEvent[] = [];
  let now = 0;
  const latencies: number[] = [];
  let lastReq: JudgeRequest | null = null;

  const judge = async (req: JudgeRequest): Promise<JudgeResponse> => {
    lastReq = req;
    const r = await services.judgeLive(req, { provider: "claude" });
    latencies.push(r.ms ?? 0);
    const res: JudgeResponse = { covered: r.covered, forbiddenHits: r.forbiddenHits, currentBeatId: r.currentBeatId };
    if (res.covered.length || res.forbiddenHits.length) out.push({ t: Math.round(now + (r.ms ?? 1200)), kind: "judge", res });
    return res;
  };

  const e = new CoverageEngine({ items, beats, judge, externalBeats: true });
  const tracker = new SegmentTracker(beats, items);
  let seg: string | null = null;
  const changeSeg = (next: string | null, at: number) => {
    if (!next || next === seg) return;
    seg = next;
    out.push({ t: Math.round(at), kind: "seg", seg: next });
    const ids = beats.map((b) => b.id);
    const i = ids.indexOf(next);
    e.focusIds = [next, ids[i + 1]].filter((x): x is string => !!x);
    e.currentBeatId = next;
  };
  const track = (partial: string) => {
    const words = e.wordList.slice(-30).map((w) => w.w);
    const pw = partial.split(/\s+/).filter(Boolean);
    const st = tracker.update([...words, ...pw].join(" "), e.wordList.length + pw.length);
    if (st.currentId !== seg) changeSeg(st.currentId, now);
  };

  // same reactions to new ticks as the record screen
  let prevSaid = new Set<string>();
  const adv: { v: { at: number; from: string; to: string } | null } = { v: null };
  e.onChange((confirmed: Coverage, prov: Set<string>) => {
    const c: Coverage = { ...confirmed };
    for (const id of prov) c[id] = { ...(c[id] ?? { itemId: id }), itemId: id, status: "said" };
    for (const it of items) {
      if (c[it.id]?.status === "said" && !prevSaid.has(it.id) && it.segmentId && it.matchMode === "semantic") {
        tracker.hint(it.segmentId, e.wordList.length);
        if (tracker.currentId !== seg) changeSeg(tracker.currentId, now);
      }
    }
    const order = beats.map((b) => b.id);
    const nextId = seg ? order[order.indexOf(seg) + 1] : undefined;
    const req = items.filter((i) => i.segmentId === seg && i.required);
    if (seg && nextId && req.length && req.every((i) => c[i.id]?.status === "said") && !adv.v) adv.v = { at: now + 900, from: seg, to: nextId };
    prevSaid = new Set(Object.values(c).filter((x) => x.status === "said").map((x) => x.itemId));
  });

  tracker.hint(beats[0].id, 0);
  changeSeg(beats[0].id, 0);

  const words = TECHGIRL_LINES.map(lineWords);
  for (const ev of speechEvents(TECHGIRL_LINES)) {
    now = ev.t;
    const pa = adv.v;
    if (pa && pa.at <= now) {
      if (seg === pa.from) {
        tracker.hint(pa.to, e.wordList.length, true);
        changeSeg(pa.to, pa.at);
      }
      adv.v = null;
    }
    if (ev.kind === "partial") {
      const text = words[ev.line].slice(0, ev.words).map((w) => w.w).join(" ");
      e.updatePartial(text);
      track(text);
    } else {
      const l = TECHGIRL_LINES[ev.line];
      const s: TranscriptSegment = { id: `f${ev.line}`, text: l.text, startMs: l.start, endMs: l.end, words: words[ev.line], isFinal: true };
      e.addFinal(s);
      track("");
      await e.runJudge(Date.now());
    }
  }

  out.sort((a, b) => a.t - b.t);
  writeFileSync(
    "lib/samples/techgirl.events.json",
    JSON.stringify({ note: "Recorded by scripts/build-real-sample.ts: real engine + tracker + live AI judge (claude-haiku-5-5) on the clip's caption words.", recordedAt: new Date().toISOString(), finalLagMs: FINAL_LAG, events: out }, null, 1) + "\n",
  );
  const said = items.filter((i) => e.coverage[i.id]?.status === "said").map((i) => i.id);
  console.log("segments:", out.filter((x) => x.kind === "seg").map((x) => `${x.kind === "seg" ? x.seg : ""}@${(x.t / 1000).toFixed(1)}`).join(" "));
  console.log("judge events:", out.filter((x) => x.kind === "judge").map((x) => (x.kind === "judge" ? `${x.res.covered.map((c) => c.itemId + ":" + c.confidence).join(",")}@${(x.t / 1000).toFixed(1)}` : "")).join("  "));
  console.log("said:", said.join(", "));
  console.log("not said:", items.filter((i) => e.coverage[i.id]?.status !== "said").map((i) => `${i.id} (${e.coverage[i.id]?.status})`).join(", "));
  console.log("judge latency ms:", latencies.join(", "), "| last focus:", lastReq ? (lastReq as JudgeRequest).items.map((i) => i.id).join(",") : "");
  for (const i of items) {
    const c = e.coverage[i.id];
    console.log(`  ${i.id.padEnd(6)} ${String(c?.status).padEnd(8)} ${(c?.source ?? "").padEnd(12)} ${i.textRequired}  <= ${c?.evidenceQuote ?? ""}`);
  }
}
main();
