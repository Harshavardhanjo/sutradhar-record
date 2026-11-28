// Sample 1: a real creator, one unedited take. "My First Talking Head Video (Why I Stopped Overthinking and
// Just Started)" by Tita edits, YouTube, licensed Creative Commons Attribution (reuse allowed). One man in a
// chair talking straight to camera, the way OnCue is used. Played through YouTube's own embedded player,
// never downloaded or re-hosted. His words and line timings come from the video's English transcript.
// His script below is written as a creator's notes for this stretch (not his exact words). The AI-judge
// answers and segment moves in real.events.json were recorded from one real run of the engine, tracker and
// judge (scripts/build-real-sample.ts).
import type { SampleDef, SampleEvent, SampleLine } from "../replay";
import { parseScript } from "../script/parse";
import { newProject } from "../store/local";
import recorded from "./real.events.json";

export const REAL_SCRIPT = `INTRO:
- This is my first talking head video, a Q&A
- I'm from Cameroon and I speak English and French
- I'm a medical lab technician

WHY NOW:
- I want to get out of my comfort zone
- I put this off for ages because of my doubts

THE MESSAGE:
- If you don't do it, nobody will do it for you
- Perfectionism and procrastination hold you back
- Ask viewers what's holding them back, in the comments`;

/** Transcript lines (seconds into the video). Each line runs until the next one starts. */
const LINES_S: [number, string][] = [
  [2, "Hello. So, this is my first talking head video. This video is just going to be like a question and answer session. So, I have some questions that I'm going to"],
  [10, "be asking and I will answer them at the same time. My name is TA. I'm from Cameroon aka the Contin. I am bilingual"],
  [20, "with my first language being English and my second language being French. And I'm a medical lab technician by profession."],
  [29, "So the reason I'm doing this is because I want to take myself out of my comfort zone. This is because I have procrastinated a lot. I have had so many"],
  [37, "doubts like I am not yet ready to do this and every negative thing I've had in my mind. But there just have to come"],
  [45, "a time that you just have to do it. If you don't do it, nobody's going to do it for you. So this my journey should be like a little motivation. Do you want to"],
  [54, "start and you are still scared? My friend, my brother, my sister, nobody cares. You just have to start. Nobody is going to come and do it for you."],
  [63, "Perfectionism and procrastination are very bad and they will prevent you from stopping. So to avoid that, you just have to start."],
];
const LAST_END = 70_500;
const CLIP_END = 72_000;

export const REAL_LINES: SampleLine[] = LINES_S.map(([s, text], k) => ({ text, start: s * 1000, end: (LINES_S[k + 1] ? LINES_S[k + 1][0] * 1000 : LAST_END) - 150 }));

export function realProject() {
  const parsed = parseScript(REAL_SCRIPT);
  return newProject({
    title: "My first talking head video: Tita edits (sample, CC BY)",
    mode: "script",
    script: { rawText: REAL_SCRIPT, source: "paste" },
    beats: parsed.segments,
    items: parsed.pointers,
    isDemo: true,
    confirmed: true,
  });
}

const EVENTS = (recorded.events ?? []) as SampleEvent[];
const STOP_AT = CLIP_END + 300;
const firstSeg = (seg: string, fallback: number) => EVENTS.find((e) => e.kind === "seg" && e.seg === seg)?.t ?? fallback;

export const REAL: SampleDef = {
  key: "real",
  label: "A real creator",
  project: realProject,
  lines: REAL_LINES,
  events: EVENTS,
  stopAt: STOP_AT,
  total: STOP_AT + 6500,
  video: {
    id: "7gZrE-HHYXw",
    start: 0,
    end: CLIP_END,
    credit: {
      title: "My First Talking Head Video (Why I Stopped Overthinking and Just Started)",
      channel: "Tita edits",
      url: "https://www.youtube.com/watch?v=7gZrE-HHYXw",
      licence: "CC BY",
    },
  },
  intro: {
    kicker: "Sample · real creator · one take",
    title: "A real creator, one unedited take",
    body: "A real YouTube video (CC BY), with sound: one man in a chair, talking to camera, recording his first talking-head video. We loaded his talking points as a script, the way he'd plan it. Press play and watch OnCue follow him.",
  },
  steps: [
    { at: 0, title: "It listens to his voice", body: "His notes sit on screen while he talks. He never reads them word for word, and doesn't need to." },
    { at: 9000, title: "Ticks in his own words", body: "Clear matches tick on the device the moment he says them. The rest are judged on meaning by the AI, quoting his exact words. A ? means it isn't sure yet, so it doesn't tick." },
    { at: firstSeg("s2", 29000) - 1500, title: "It knows where he is", body: "“So the reason I'm doing this…”: OnCue moves to the next part on its own. No clicker, no buttons." },
    { at: firstSeg("s3", 45000) - 1500, title: "On to his message", body: "It follows him into the last part and puts the next point up top, so he always knows what's left." },
    { at: STOP_AT, title: "What he missed", body: "He stops. He never asked viewers to comment, so OnCue flags it before he packs up. It's his own point, so it's his call." },
    { at: STOP_AT + 6500, title: "His take log", body: "Every point with the moment he said it and his exact words. His editor jumps straight to each one." },
  ],
  note: "Real video and voice, played from YouTube, unedited. His words and timings come from the video's transcript and run through the real matcher; meaning-based ticks replay answers recorded from the real AI judge, so it plays the same every time.",
};
