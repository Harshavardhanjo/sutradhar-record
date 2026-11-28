"use client";
// A pre-recorded sample take that opens with NO API calls (HACKATHON §6): judges always
// see a full take log even if STT/LLM are down. Exact items are matched locally by the
// real engine; meaning-based items carry pre-judged evidence quotes (verbatim substrings).
import type { ItemCoverage, Take, TranscriptSegment, Word } from "./types";
import { CoverageEngine } from "./match/engine";
import { computeBrandSpan } from "./report";
import { locateQuote } from "./match/transcript";
import { newDemoProject, uuid } from "./store/local";

const MAIN = [
  "Hey doston, welcome back to the channel, aaj Delhi mein 44 degree hai.",
  "Kal hum log cricket practice gaye the aur garmi se haalat kharab ho gayi.",
  "Achha ek minute, this video is sponsored by NimbuFresh.",
  "Main practice ke baad yeh peeta hoon, sugar-free hai aur isme electrolytes hain summer heat ke liye.",
  "Link description mein hai, nimbufresh dot example slash creator.",
  "Chalo ab wapas practice ki story pe aate hain.",
];
const PICKUP = ["Aur haan, code NIMBU bees use karo, twenty percent off milega."];

const JUDGED: Record<string, { quote: string; take: "main" | "pickup" }> = {
  disclosure: { quote: "this video is sponsored by NimbuFresh.", take: "main" },
  sugarfree: { quote: "sugar-free hai aur isme electrolytes hain summer heat ke liye.", take: "main" },
  cta: { quote: "Link description mein hai,", take: "main" },
};

function segments(lines: string[], startAt = 1200): TranscriptSegment[] {
  let t = startAt;
  return lines.map((text, k) => {
    const words: Word[] = text.split(/\s+/).map((w) => {
      const d = 200 + Math.min(450, w.length * 35);
      const word = { w, startMs: t, endMs: t + d };
      t += d + 70;
      return word;
    });
    t += 700;
    return { id: `sample${k}`, text, startMs: words[0].startMs, endMs: words[words.length - 1].endMs, words, isFinal: true };
  });
}

function buildTake(items: ReturnType<typeof newDemoProject>["items"], lines: string[], which: "main" | "pickup", projectId: string, parentId: string | null, idx: number): Take {
  const segs = segments(lines);
  const engine = new CoverageEngine({ items: parentId ? items.filter((i) => i.id === "promo" || i.matchMode === "forbidden") : items });
  for (const s of segs) engine.addFinal(s);
  for (const [id, j] of Object.entries(JUDGED)) {
    if (j.take !== which) continue;
    const span = locateQuote(j.quote, engine.wordList);
    const c: ItemCoverage = { itemId: id, status: "said", evidenceQuote: j.quote, startMs: span?.startMs, endMs: span?.endMs, confidence: "high", source: "final_pass" };
    engine.coverage[id] = c;
  }
  const durationMs = segs[segs.length - 1].endMs + 1500;
  const coverage = { ...engine.coverage };
  return {
    id: uuid(),
    projectId,
    idx,
    parentTakeId: parentId,
    startedAt: new Date(Date.now() - 10 * 60_000).toISOString(),
    endedAt: new Date(Date.now() - 9 * 60_000).toISOString(),
    durationMs,
    segments: segs,
    coverage,
    brandSpan: parentId ? null : computeBrandSpan(items, coverage, durationMs),
    hasVideo: false,
    hasAudio: false,
    sttProvider: "sample",
    beatEvents: parentId ? [] : [
      { beatId: "hook", atMs: 1200 },
      { beatId: "story", atMs: segs[1].startMs },
      { beatId: "integration", atMs: segs[2].startMs },
      { beatId: "story", atMs: segs[5].startMs },
    ],
    finalPassDone: true,
  };
}

export function newSampleProject() {
  const p = newDemoProject();
  p.title = "NimbuFresh — sample take";
  const main = buildTake(p.items, MAIN, "main", p.id, null, 1);
  const pickup = buildTake(p.items, PICKUP, "pickup", p.id, main.id, 1);
  p.takes = [main, pickup];
  p.confirmed = true;
  return { project: p, takeId: main.id };
}
