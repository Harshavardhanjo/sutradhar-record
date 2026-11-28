// Sample 1: a real creator. "Watch THIS BEFORE You Buy The iPhone 18 Pro!" by The Tech Girl, YouTube,
// licensed Creative Commons Attribution (reuse allowed). Played through YouTube's own embedded player,
// never downloaded or re-hosted. Her words and timings come from the video's own English captions.
// Her script below is written as a creator's notes for this stretch (not her exact words); nothing here
// is presented as a brand brief. The AI-judge answers and segment moves in techgirl.events.json were
// recorded from one real run of the engine, tracker and judge (scripts/build-real-sample.ts).
import type { SampleDef, SampleEvent, SampleLine } from "../replay";
import { parseScript } from "../script/parse";
import { newProject } from "../store/local";
import recorded from "./techgirl.events.json";

export const TECHGIRL_SCRIPT = `HOOK:
- Best traditional iPhone Apple has ever made
- Camera, battery, performance and Siri are all better
- But next to the 17 Pro it doesn't feel revolutionary

CAMERA:
- The headline feature is variable aperture
- The aperture goes from F1.48 to F4
- It's real camera hardware moving inside the phone

PHOTOS:
- Show a 17 Pro photo next to an 18 Pro photo
- In good light you can barely tell them apart
- It starts at $1199`;

/** Caption lines (ms of the video). Each line runs until the next one starts. */
const CAPTIONS: [number, string][] = [
  [320, "The iPhone 18 Pro is a weird phone because I think this is probably the"],
  [4920, "best traditional iPhone Apple has ever made. The camera is better, battery life"],
  [9760, "is better, performance is ridiculous, Siri is finally becoming genuinely"],
  [14600, "useful, and Apple has improved a lot of the little things that annoyed me"],
  [19240, "before. But at the same time, if you gave me an iPhone 17 Pro and an iPhone"],
  [24360, "18 Pro and asked me which generation feels more revolutionary, I don't think"],
  [29240, "there is even a competition. The iPhone 18 Pro feels like Apple taking an"],
  [34760, "already excellent phone and obsessively polishing it. And whether that's"],
  [39000, "exciting or boring completely depends on what kind of user you are. Let's start"],
  [44160, "with the camera because this is probably where I have the strongest opinion."],
  [47920, "Apple's big headline feature this year is variable aperture. And technically,"],
  [52280, "this is a pretty major change. The main camera can physically change its"],
  [57080, "aperture between F1.48, F1.8, F2.8, and F4. That's real camera"],
  [64720, "hardware moving inside your iPhone. And that sounds incredible. But here's why"],
  [69920, "I'm not calling the camera revolutionary. Look at these two photos."],
  [73560, "One is from iPhone 17 Pro, and the other one is from iPhone 18 Pro. If I don't"],
  [78440, "tell you which is which, can you immediately identify the iPhone 18 Pro?"],
  [83000, "Maybe some of you can. You may notice slightly different processing, detail,"],
  [87920, "or dynamic range. But for an average photo taken in good lighting and viewed"],
  [92800, "at normal size, you're not talking about the kind of difference where you look at"],
  [96600, "the iPhone 17 Pro image and suddenly think it looks outdated. And that's"],
  [101480, "important because sometimes we hear new camera systems and imagine every photo"],
  [106960, "is going to look dramatically better. That's not really what happened."],
];
const CLIP_END = 110_600;

export const TECHGIRL_LINES: SampleLine[] = CAPTIONS.map(([start, text], k) => ({ text, start, end: (CAPTIONS[k + 1]?.[0] ?? CLIP_END) - 80 }));

export function techGirlProject() {
  const parsed = parseScript(TECHGIRL_SCRIPT);
  return newProject({
    title: "iPhone 18 Pro review: The Tech Girl (sample, CC BY)",
    mode: "script",
    script: { rawText: TECHGIRL_SCRIPT, source: "paste" },
    beats: parsed.segments,
    items: parsed.pointers,
    isDemo: true,
    confirmed: true,
  });
}

const EVENTS = recorded.events as SampleEvent[];
const STOP_AT = CLIP_END + 400;
const firstSeg = (seg: string) => EVENTS.find((e) => e.kind === "seg" && e.seg === seg)?.t ?? 0;

export const TECHGIRL: SampleDef = {
  key: "real",
  label: "A real creator",
  project: techGirlProject,
  lines: TECHGIRL_LINES,
  events: EVENTS,
  stopAt: STOP_AT,
  total: STOP_AT + 6500,
  video: {
    id: "lDEirFBOIUs",
    start: 0,
    end: CLIP_END,
    credit: {
      title: "Watch THIS BEFORE You Buy The iPhone 18 Pro!",
      channel: "The Tech Girl",
      url: "https://www.youtube.com/watch?v=lDEirFBOIUs",
      licence: "CC BY",
    },
  },
  intro: {
    kicker: "Sample · real creator · 2 minutes",
    title: "A real creator, a real review",
    body: "This is a real YouTube review (CC BY) with sound. We loaded her talking points as a script, the way she'd plan the video. Press play and watch OnCue follow her, tick each point as she makes it, and flag what she never got to.",
  },
  steps: [
    { at: 0, title: "It listens to her voice", body: "Her notes sit on screen while she talks. She never reads them word for word, and doesn't need to." },
    { at: 6000, title: "Ticks in her own words", body: "Clear matches tick on the device the moment she says them. The rest are judged on meaning by the AI a second or two later, quoting her exact words. A ? means it isn't sure yet, so it doesn't tick." },
    { at: firstSeg("s2") - 2500, title: "It knows where she is", body: "“Let's start with the camera”: OnCue moves to the Camera part on its own. No clicker, no buttons." },
    { at: 56500, title: "Numbers must match", body: "Her note says F1.48 to F4. The number F1.48 ticks the instant she says it, on the device, because the digits match exactly. The AI confirms the whole point a moment later. A wrong number would get a ?, never a tick." },
    { at: firstSeg("s3") - 2500, title: "On to the next part", body: "“Look at these two photos”: it follows her into the Photos part and puts the next point up top." },
    { at: STOP_AT, title: "What she missed", body: "The clip ends. Her note about the price never came up, so OnCue flags it before she packs up. It's her own point, so it's her call." },
    { at: STOP_AT + 6500, title: "Her take log", body: "Every point with the moment she said it and her exact words. Her editor jumps straight to each one." },
  ],
  note: "Real video and voice, played from YouTube. Her words and timings come from the video's captions and run through the real matcher; meaning-based ticks replay answers recorded from the real AI judge, so it plays the same every time.",
};
