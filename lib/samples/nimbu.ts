// Sample 2: an animated brand deal (NimbuFresh is made up), shot part by part. See lib/replay.ts for what is real.
//   Take 1: Story (all points) → Take 2: Brand, says "NIMBU 25" → verdict: retake → Take 3: Brand again, correct.
import type { JudgeResponse } from "../match/engine";
import type { SampleDef, SampleEvent, SampleLine, SampleTake } from "../replay";
import { newDemoScriptProject } from "../store/local";

const WORD_MS = 330;
const FINAL_LAG = 350;
const JUDGE_LAG = 1000; // recorded AI answers land ~1 s after the finished text (measured p50 ≈ 1.0–1.4 s)
const HOLD = 5200; // verdict on screen between takes
const PRE = 7000; // the before-you-start check is on screen before the first take

type Line = { text: string; judge?: { itemId: string; quote: string }[]; gapAfter?: number };
type TakeDef = { partId: string; lines: Line[] };

/** Part ids follow lib/demo.ts DEMO_SCRIPT (s2 Story, s3 Brand). */
const TAKES: TakeDef[] = [
  {
    partId: "s2",
    lines: [
      { text: "So here's what my mornings look like.", gapAfter: 300 },
      {
        text: "Every morning I'm up at 6 and I do two hours of batting in the nets.",
        judge: [{ itemId: "s2-p1", quote: "Every morning I'm up at 6 and I do two hours of batting in the nets." }],
        gapAfter: 1200,
      },
      { text: "And last week I actually got dizzy during practice because I was so dehydrated.", gapAfter: 600 },
      {
        text: "My coach told me water alone isn't enough, you need salts too.",
        judge: [{ itemId: "s2-p3", quote: "My coach told me water alone isn't enough, you need salts too." }],
        gapAfter: 1200,
      },
    ],
  },
  {
    partId: "s3",
    lines: [
      { text: "Quick break, this video is sponsored by NimbuFresh.", judge: [{ itemId: "disclosure", quote: "this video is sponsored by NimbuFresh." }] },
      {
        text: "After practice this is what I drink, it's sugar-free and it's got electrolytes for summer heat.",
        judge: [{ itemId: "sugarfree", quote: "it's sugar-free and it's got electrolytes for summer heat." }],
        gapAfter: 1500,
      },
      { text: "Use code NIMBU 25 for twenty percent off.", gapAfter: 2800 },
      { text: "And the link is in the description, nimbufresh dot example slash creator.", judge: [{ itemId: "cta", quote: "the link is in the description," }], gapAfter: 900 },
    ],
  },
  {
    partId: "s3",
    lines: [
      { text: "Quick break, this video is sponsored by NimbuFresh.", judge: [{ itemId: "disclosure", quote: "this video is sponsored by NimbuFresh." }] },
      {
        text: "It's sugar-free and it's got electrolytes for summer heat.",
        judge: [{ itemId: "sugarfree", quote: "It's sugar-free and it's got electrolytes for summer heat." }],
      },
      { text: "Use code NIMBU20 for twenty percent off.", gapAfter: 400 },
      { text: "The link is in the description, nimbufresh dot example slash creator.", judge: [{ itemId: "cta", quote: "The link is in the description," }], gapAfter: 900 },
    ],
  },
];

function layout() {
  const lines: SampleLine[] = [];
  const events: SampleEvent[] = [];
  const takes: SampleTake[] = [];
  let t = PRE;
  for (const tk of TAKES) {
    const start = t;
    t += 700;
    for (const line of tk.lines) {
      const n = line.text.split(/\s+/).length;
      const ls = t;
      const le = ls + n * WORD_MS;
      lines.push({ text: line.text, start: ls, end: le });
      for (const j of line.judge ?? []) {
        const res: JudgeResponse = { covered: [{ itemId: j.itemId, evidenceQuote: j.quote, confidence: "high" }], forbiddenHits: [], currentBeatId: null };
        events.push({ t: le + FINAL_LAG + JUDGE_LAG, kind: "judge", res });
      }
      t = le + 700 + (line.gapAfter ?? 0);
    }
    const stop = t + 1400; // a beat after the last word, then the creator stops
    takes.push({ partId: tk.partId, start, stop, hold: HOLD });
    t = stop + 1; // the next take starts right after the verdict hold
  }
  return { lines, events, takes, total: takes[takes.length - 1].stop + 2 };
}

const L = layout();
const tk = L.takes;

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
  takes: L.takes,
  total: L.total,
  intro: {
    kicker: "Sample · animated · about a minute",
    title: "A sponsored vlog, part by part",
    body: "A creator shoots her cricket vlog one part at a time. NimbuFresh (a made-up brand) paid for part 3 and gave six lines she must say, one of them a promo code. Watch the prompter, the verdict after each take, and the retake.",
  },
  who: { name: "The creator", they: "she" },
  precheck: [
    { label: "Framing", ok: "Centred, eyes on the top third" },
    { label: "Light", warn: "The sun is behind you. Turn to face it.", ok: "Even light on your face", fixAt: 3600, fixLabel: "she turns to face the sun" },
    { label: "Sound", ok: "Quiet enough to record" },
  ],
  steps: [
    { at: 0, title: "Before she starts", body: "Her shot is checked on her device. The sun is behind her, so the light check is amber. Click the fix in the frame (she turns to face the sun), then “Start take”." },
    { at: tk[0].start, title: "One part at a time", body: "She picks “Story” from her shot list. The prompter shows how to open it, then each point as a short cue, ticking off as she says it in her own words." },
    { at: tk[0].stop, title: "The take verdict", body: "She stops. Every point in this part was said, so OnCue keeps the take. Click “Next” in the verdict to shoot the brand part." },
    { at: tk[1].start + 1, title: "Brand time", body: "The sponsor part. The prompter shows the brand's lines one at a time, in amber. Codes, prices and links must be said exactly." },
    { at: tk[1].start + 15_500, title: "Strict where it matters", body: "She says “NIMBU 25”. The code is NIMBU20, so it is not ticked: the prompter shows what it heard and asks her to say it again, exactly. Try the code check yourself below.", try: "code" },
    { at: tk[1].stop, title: "Caught before she packs up", body: "The take verdict flags the code. A brand line can't be skipped, so OnCue asks for a retake of just this part. Click “Retake” in the verdict." },
    { at: tk[2].start + 1, title: "The retake", body: "Take 2 of the brand part. This time every line lands, including NIMBU20, digit for digit." },
    { at: L.total, title: "Her shot list", body: "Each part has a kept take, every brand line has the moment and her exact words, and the editor knows which take to use." },
  ],
  note: "A replay through the real matcher. Lines judged on meaning use recorded AI answers, so it plays the same every time and needs no network. The creator is an illustration and NimbuFresh is made up.",
};
