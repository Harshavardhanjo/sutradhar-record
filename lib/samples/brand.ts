// Sample 2: an animated brand deal, shot part by part: the chai machine review, sponsored by ChaiGPT (made up).
//   Take 1: The review (all points) → Take 2: Sponsor, says "CHAI 24" → verdict: retake → Take 3: Sponsor, correct.
// See lib/replay.ts for what is real (the matcher) and what is written by hand (the meaning-only AI answers).
import type { JudgeResponse } from "../match/engine";
import type { SampleDef, SampleEvent, SampleLine, SampleTake } from "../replay";
import { newChaiProject } from "../store/local";

const WORD_MS = 330;
const FINAL_LAG = 350;
const JUDGE_LAG = 1000; // recorded AI answers land ~1 s after the finished text (measured p50 ≈ 1.0–1.4 s)
const HOLD = 5200; // verdict on screen between takes
const PRE = 7000; // the before-you-start check is on screen before the first take

type Line = { text: string; judge?: { itemId: string; quote: string }[]; gapAfter?: number; mark?: string };
type TakeDef = { partId: string; lines: Line[] };

/** Part ids follow lib/chai.ts CHAI_SCRIPT (s1 Hook, s2 The review, s3 Sponsor, s4 Sign-off). */
const TAKES: TakeDef[] = [
  {
    partId: "s2",
    lines: [
      { text: "So, the review.", gapAfter: 300 },
      { text: "This machine makes about four hundred cups a day.", gapAfter: 900 },
      {
        text: "Everyone swears they never use it, but somehow the cups keep disappearing.",
        judge: [{ itemId: "s2-p2", quote: "Everyone swears they never use it," }],
        gapAfter: 900,
      },
      {
        text: "And honestly? It has heard every single secret in this office.",
        judge: [{ itemId: "s2-p3", quote: "It has heard every single secret in this office." }],
        gapAfter: 1200,
      },
    ],
  },
  {
    partId: "s3",
    lines: [
      { text: "Quick break, this video is sponsored by ChaiGPT.", judge: [{ itemId: "disclosure", quote: "this video is sponsored by ChaiGPT." }] },
      {
        text: "It's an AI that answers every question with a chai recipe. Even my tax questions.",
        judge: [{ itemId: "claim", quote: "an AI that answers every question with a chai recipe." }],
        gapAfter: 1500,
      },
      { text: "Use code CHAI 24 for forty two percent off.", gapAfter: 2800, mark: "wrong-code" },
      { text: "And the link is in the description, chai gpt dot example slash on cue.", judge: [{ itemId: "cta", quote: "the link is in the description," }], gapAfter: 900 },
    ],
  },
  {
    partId: "s3",
    lines: [
      { text: "Quick break, this video is sponsored by ChaiGPT.", judge: [{ itemId: "disclosure", quote: "this video is sponsored by ChaiGPT." }] },
      {
        text: "It answers every question with a chai recipe.",
        judge: [{ itemId: "claim", quote: "It answers every question with a chai recipe." }],
      },
      { text: "Use code CHAI 42 for forty two percent off.", gapAfter: 400 },
      { text: "The link is in the description, chai gpt dot example slash on cue.", judge: [{ itemId: "cta", quote: "The link is in the description," }], gapAfter: 900 },
    ],
  },
];

function layout() {
  const lines: SampleLine[] = [];
  const events: SampleEvent[] = [];
  const takes: SampleTake[] = [];
  let wrongCodeEnd = 0;
  let t = PRE;
  for (const tk of TAKES) {
    const start = t;
    t += 700;
    for (const line of tk.lines) {
      const n = line.text.split(/\s+/).length;
      const ls = t;
      const le = ls + n * WORD_MS;
      lines.push({ text: line.text, start: ls, end: le });
      if (line.mark === "wrong-code") wrongCodeEnd = le;
      for (const j of line.judge ?? []) {
        const res: JudgeResponse = { covered: [{ itemId: j.itemId, evidenceQuote: j.quote, confidence: "high" }], forbiddenHits: [], currentBeatId: null };
        events.push({ t: le + FINAL_LAG + JUDGE_LAG, kind: "judge", res });
      }
      t = le + 700 + (line.gapAfter ?? 0);
    }
    const stop = t + 1400; // a beat after the last word, then the creator stops
    takes.push({ partId: tk.partId, start, stop, hold: HOLD });
    t = stop + 1; // the next take starts right after the verdict
  }
  return { lines, events, takes, total: takes[takes.length - 1].stop + 2, wrongCodeEnd };
}

const L = layout();
const tk = L.takes;

export const BRAND: SampleDef = {
  key: "brand",
  label: "A brand deal",
  project: () => {
    const p = newChaiProject();
    p.title = "The office chai machine: a review × ChaiGPT (sample)";
    return p;
  },
  lines: L.lines,
  events: L.events,
  takes: L.takes,
  total: L.total,
  intro: {
    kicker: "Sample · animated · about a minute",
    title: "A sponsored review, part by part",
    body: "A creator reviews the most dangerous thing in her office: the chai machine. ChaiGPT (a made-up brand) paid for the sponsor part, with five lines she must say, one of them a promo code. Watch the prompter, the verdict after each take, and the retake.",
  },
  who: { name: "The creator", they: "she" },
  precheck: [
    { label: "Framing", ok: "Centred, eyes on the top third" },
    { label: "Light", warn: "The window is behind you. Turn to face it.", ok: "Even light on your face", fixAt: 3600, fixLabel: "she turns to the window" },
    { label: "Sound", ok: "Quiet enough to record" },
  ],
  steps: [
    { at: 0, title: "Before she starts", body: "Her shot is checked on her device. The window is behind her, so the light check is amber. Click the fix in the frame (she turns to face the window), then “Start take”." },
    { at: tk[0].start, title: "One part at a time", body: "She picked “The review” from her shot list. The prompter shows how to open it, then each point as a short cue, ticking off as she says it in her own words." },
    { at: tk[0].stop, title: "The take verdict", body: "She stops. Every point in this part was said, so OnCue keeps the take. Click “Next” in the verdict to shoot the sponsor part." },
    { at: tk[1].start + 1, title: "Sponsor time", body: "The sponsor part. The prompter shows the brand's lines one at a time, in amber. Codes and links must be said exactly." },
    { at: L.wrongCodeEnd + 900, title: "Strict where it matters", body: "She says “CHAI 24”. The code is CHAI42, so it is not ticked: the prompter shows what it heard and asks her to say it again, exactly. Try the code check yourself below.", try: "code" },
    { at: tk[1].stop, title: "Caught before she packs up", body: "The take verdict flags the code. A brand line can't be skipped, so OnCue asks for a retake of just this part. Click “Retake” in the verdict." },
    { at: tk[2].start + 1, title: "The retake", body: "Take 2 of the sponsor part. This time every line lands, including CHAI42, digit for digit." },
    { at: L.total, title: "Her shot list", body: "Each part has a kept take, every brand line has the moment and her exact words, and the editor knows which take to use." },
  ],
  note: "A replay through the real matcher. Lines judged on meaning use recorded AI answers, so it plays the same every time and needs no network. The creator is an illustration and ChaiGPT is made up.",
};
