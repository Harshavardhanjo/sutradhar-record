// Records the real-creator sample: for each part take, feeds the clip's caption words through the real
// CoverageEngine and live AI judge exactly like the record screen's part mode (partials word by word, a judge
// call after each finished line, only this part's points), in virtual time. Also runs the real shoot-prep AI
// once for cues, openers and target times. Saves everything to lib/samples/real.events.json.
// Run: npx tsx scripts/build-real-sample.ts
import { existsSync, writeFileSync } from "node:fs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");

import { CoverageEngine, type JudgeRequest, type JudgeResponse } from "../lib/match/engine";
import { lineWords, speechEvents, FINAL_LAG, type SampleEvent } from "../lib/replay";
import { REAL_LINES, REAL_TAKES, realProject } from "../lib/samples/real";
import type { TranscriptSegment } from "../lib/types";

async function main() {
  const services = await import("../lib/llm/services");
  const bare = realProject({ parts: [] });

  // 1. shoot prep, as the script page would do it
  const prepParts = await services.shootPrep(
    bare.beats.map((b) => ({ id: b.id, title: b.title, points: bare.items.filter((i) => i.segmentId === b.id && i.matchMode === "semantic").map((i) => ({ id: i.id, text: i.textRequired })) })),
  );
  const project = realProject({ parts: prepParts });

  // 2. one engine per take, judge after each finished line
  const out: SampleEvent[] = [];
  const latencies: number[] = [];
  const summary: string[] = [];
  for (const tk of REAL_TAKES) {
    const lines = REAL_LINES.map((l, k) => ({ l, k })).filter((x) => x.l.start >= tk.start && x.l.end <= tk.stop);
    const items = project.items.filter((i) => !i.nonSpoken && (i.segmentId === tk.partId || i.matchMode === "forbidden"));
    let now = 0;
    const judge = async (req: JudgeRequest): Promise<JudgeResponse> => {
      const r = await services.judgeLive(req, { provider: "claude" });
      latencies.push(r.ms ?? 0);
      const res: JudgeResponse = { covered: r.covered, forbiddenHits: r.forbiddenHits, currentBeatId: r.currentBeatId };
      if (res.covered.length || res.forbiddenHits.length) out.push({ t: Math.round(now + (r.ms ?? 1200)), kind: "judge", res });
      return res;
    };
    const e = new CoverageEngine({ items, beats: project.beats, judge, externalBeats: true });
    e.focusIds = [tk.partId];
    e.currentBeatId = tk.partId;
    const words = lines.map((x) => lineWords(x.l));
    for (const ev of speechEvents(lines.map((x) => x.l))) {
      now = ev.t;
      if (now > tk.stop) break;
      if (ev.kind === "partial") e.updatePartial(words[ev.line].slice(0, ev.words).map((w) => w.w).join(" "));
      else {
        const l = lines[ev.line].l;
        const s: TranscriptSegment = { id: `f${lines[ev.line].k}`, text: l.text, startMs: l.start, endMs: l.end, words: words[ev.line], isFinal: true };
        e.addFinal(s);
        await e.runJudge(Date.now());
      }
    }
    const part = project.beats.find((b) => b.id === tk.partId)?.title;
    summary.push(`${part}: ${items.filter((i) => i.matchMode !== "forbidden").map((i) => `${i.id}=${e.coverage[i.id]?.status}${e.coverage[i.id]?.source ? `(${e.coverage[i.id]?.source})` : ""}`).join(" ")}`);
    for (const i of items) if (e.coverage[i.id]?.evidenceQuote) summary.push(`   ${i.id} "${i.textRequired}" <= "${e.coverage[i.id]?.evidenceQuote}"`);
  }

  out.sort((a, b) => a.t - b.t);
  writeFileSync(
    "lib/samples/real.events.json",
    JSON.stringify(
      { note: "Recorded by scripts/build-real-sample.ts: real shoot-prep AI + real engine + live AI judge (claude-haiku-5-5) per part take, on the clip's caption words.", recordedAt: new Date().toISOString(), finalLagMs: FINAL_LAG, prep: { parts: prepParts }, events: out },
      null,
      1,
    ) + "\n",
  );
  console.log("prep:", JSON.stringify(prepParts));
  console.log(summary.join("\n"));
  console.log("judge latency ms:", latencies.join(", "));
}
main();
