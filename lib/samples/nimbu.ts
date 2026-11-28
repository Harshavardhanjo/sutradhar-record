// Sample 2: the animated NimbuFresh brand-deal take (fictional brand). See lib/replay.ts for what is real.
import type { JudgeResponse } from "../match/engine";
import type { SampleDef, SampleEvent, SampleLine } from "../replay";
import { newDemoScriptProject } from "../store/local";

const WORD_MS = 330;
const FINAL_LAG = 350;
const JUDGE_LAG = 1000; // recorded AI answers land ~1 s after the finished text (measured p50 ≈ 1.0–1.4 s)

type Line = { text: string; seg: string; gapAfter?: number; judge?: { itemId: string; quote: string }[]; pickup?: boolean };

/** Segment ids follow lib/demo.ts DEMO_SCRIPT (s1 Hook … s5 Outro). */
const LINES: Line[] = [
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
  { text: "Okay, quick break. This video is sponsored by NimbuFresh.", seg: "s3", judge: [{ itemId: "disclosure", quote: "This video is sponsored by NimbuFresh." }] },
  {
    text: "After practice this is what I drink, it's sugar-free and it's got electrolytes for summer heat.",
    seg: "s3",
    judge: [{ itemId: "sugarfree", quote: "it's sugar-free and it's got electrolytes for summer heat." }],
    gapAfter: 1800,
  },
  { text: "Use code NIMBU 25 for twenty percent off.", seg: "s3", gapAfter: 3200 },
  { text: "And the link is in the description, nimbufresh dot example slash creator.", seg: "s3", judge: [{ itemId: "cta", quote: "the link is in the description," }], gapAfter: 1400 },
  { text: "Tell me your summer routine down in the comments.", seg: "s4" },
  { text: "And subscribe, because my match day vlog drops next week.", seg: "s4", gapAfter: 2600 },
  { text: "See you in the next one, and stay hydrated!", seg: "s5", gapAfter: 1800 },
  { text: "One more thing, use code NIMBU20 for twenty percent off.", seg: "s3", pickup: true, gapAfter: 2500 },
];

function layout() {
  const lines: SampleLine[] = [];
  const events: SampleEvent[] = [];
  let t = 600;
  let stopAt = 0;
  let pickupAt = 0;
  LINES.forEach((line, k) => {
    if (line.pickup) {
      stopAt = t;
      t += 5200;
      pickupAt = t;
      t += 900;
    }
    const n = line.text.split(/\s+/).length;
    const start = t;
    const end = start + n * WORD_MS;
    lines.push({ text: line.text, start, end, pickup: line.pickup });
    const prev = LINES[k - 1];
    if (!line.pickup && (!prev || prev.seg !== line.seg)) events.push({ t: start + 3 * WORD_MS, kind: "seg", seg: line.seg });
    if (line.pickup) events.push({ t: start, kind: "seg", seg: line.seg });
    for (const j of line.judge ?? []) {
      const res: JudgeResponse = { covered: [{ itemId: j.itemId, evidenceQuote: j.quote, confidence: "high" }], forbiddenHits: [], currentBeatId: null };
      events.push({ t: end + FINAL_LAG + JUDGE_LAG, kind: "judge", res });
    }
    t = end + 900 + (line.gapAfter ?? 0);
  });
  // drift: "Oh and did you guys see…": off-script cue after a few words, cleared when the brand starts
  events.push({ t: lines[4].start + 6 * WORD_MS, kind: "off", on: true });
  events.push({ t: lines[5].start + 2 * WORD_MS, kind: "off", on: false });
  return { lines, events, total: t, stopAt, pickupAt };
}

const L = layout();
const at = (k: number) => L.lines[k].start;

export const NIMBU: SampleDef = {
  key: "brand",
  label: "A brand deal",
  project: () => {
    const p = newDemoScriptProject();
    p.title = "Summer cricket vlog × NimbuFresh (sample)";
    return p;
  },
  lines: L.lines,
  events: L.events,
  total: L.total,
  stopAt: L.stopAt,
  pickupAt: L.pickupAt,
  intro: {
    kicker: "Sample · 90 seconds · animated",
    title: "A creator films a sponsored vlog",
    body: "Her script has five parts. NimbuFresh (a made-up brand) paid for a spot in part 3, with six lines she must say. Watch OnCue coach her live, right under the lens.",
  },
  steps: [
    { at: 0, title: "Ticks as she talks", body: "Each point on her script ticks off the moment she says it, in her own words, not read out word for word. This part runs on the device, in well under a second." },
    { at: at(2), title: "It understands meaning", body: "“Up at 6 … two hours of batting” isn't the scripted wording. The AI judges the meaning and ticks it about a second later, quoting her exact words as proof." },
    { at: at(3), title: "It knows when she drifts", body: "She skips her coach line and wanders into match talk. OnCue notices she's off script and points her back to what's left in this part." },
    { at: at(5), title: "Brand time", body: "She starts the sponsor bit, and OnCue follows her there. The prompter now shows the lines NimbuFresh paid for, one at a time." },
    { at: at(7), title: "Strict where it matters", body: "She says “NIMBU 25”. The code is NIMBU20, so it is not ticked: OnCue shows a ? and what it heard. Codes, prices and links must match exactly." },
    { at: at(9), title: "It won't let it slide", body: "She has moved on, but the code never landed. The prompter keeps it up top: “Brand part not finished”." },
    { at: L.stopAt, title: "Before she packs up", body: "She stops. OnCue lists what's missing: one of her own points (her call) and the brand's promo code (must fix). A ten-second pickup fixes the code." },
    { at: L.total, title: "Proof for the brand", body: "Every line the brand asked for, with the moment and her exact words. The editor gets a marked-up take log; the brand gets a share link." },
  ],
  note: "A replay through the real matcher. Lines judged on meaning use recorded AI answers, so it plays the same every time and needs no network. The creator is an illustration and NimbuFresh is made up.",
};
