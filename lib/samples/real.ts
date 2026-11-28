// Sample 1: a real creator, unedited. "My First YouTube Video" by Michelle Manuel (YouTube, licensed Creative
// Commons Attribution, reuse allowed): a singer-songwriter from Calcutta sitting in her room, talking straight to
// camera in one continuous shot. Played through YouTube's own embedded player, never downloaded or re-hosted.
// We treat three uncut stretches as three part takes of her channel intro. Her words and line timings come from
// the video's English captions. Her notes below are written by us as a creator's plan for those parts (not her
// exact words). Cues, openers and target times come from the real shoot-prep AI, and the AI-judge answers were
// recorded from one real run of the engine and judge per take (scripts/build-real-sample.ts → real.events.json).
import type { SampleDef, SampleEvent, SampleLine, SampleTake } from "../replay";
import { parseScript } from "../script/parse";
import { newProject } from "../store/local";
import recorded from "./real.events.json";

export const REAL_SCRIPT = `WHY I STARTED:
- I practically live on YouTube
- I've talked about starting a channel for years
- Lockdown means no more excuses

ABOUT ME:
- I'm a singer-songwriter from Calcutta
- I perform on stage a lot
- I used to think talent alone was enough
- My first London show changed my mind

WHAT'S ON MY CHANNEL:
- Hair, makeup and lifestyle videos
- Ask them to subscribe
- Follow me on Instagram`;

/** Three uncut stretches of the video, each one take of one part. Caption lines: [ms into the video, text]. */
const STRETCHES: { partId: string; stop: number; lines: [number, string][] }[] = [
  {
    partId: "s1",
    stop: 70_400,
    lines: [
      [35_760, "and what you can expect from my channel so let's talk"],
      [38_399, "about why i started this channel for those of you who know me you know that i"],
      [43_200, "practically live on youtube sometimes i average"],
      [47_120, "six to seven hours on youtube so i guess it was only a matter of time before i"],
      [52_320, "picked up a camera and started my own channel and filming"],
      [55_840, "for myself i have been talking about starting a"],
      [59_440, "channel for years now and now that we're in lockdown"],
      [63_199, "and the world is going through what it is i thought it was high time i had no"],
      [67_840, "more excuses anymore i thought let me just do this"],
    ],
  },
  {
    partId: "s2",
    stop: 104_400,
    lines: [
      [70_560, "i live in calcutta and i'm a singer songwriter"],
      [74_159, "vocalist whatever you want to call me so yeah"],
      [77_520, "i'm a singer which means that i perform a lot on stage i have been over the"],
      [82_479, "years and i guess when i first started singing"],
      [85_439, "i didn't believe that makeup hair looks presentation"],
      [89_759, "i didn't think all of these things were factors in life performances"],
      [93_600, "i felt like my talent should speak for itself if people have come there to"],
      [97_280, "listen to me sing how does it matter what i look like so"],
      [100_560, "yeah i was very very naive going into the whole music thing"],
    ],
  },
  {
    partId: "s3",
    stop: 665_600,
    lines: [
      [629_839, "on my channel you'll see a lot of hair makeup and lifestyle content and"],
      [634_959, "hopefully that's something that you're interested in"],
      [637_440, "if you are then consider subscribing i'll leave my"],
      [641_040, "instagram handle down below if you want to see more from me"],
      [644_560, "you can follow me on instagram so that was it"],
      [648_560, "that was my introduction video i don't want to make it too long that's all i"],
      [652_079, "had to say hopefully this is a channel that you"],
      [654_880, "enjoy and you like and if you do then don't forget to like"],
      [658_240, "this video subscribe notification bell ding ding do all of that and i'll see"],
      [663_519, "you in the next one"],
    ],
  },
];
const HOLD = 6500;
const LEAD = 400; // the take starts a moment before her first word
const TAIL = 1900; // after her last word: the finished line and the last AI check land, then she stops
export const PRE = 7000; // the before-you-start check is on screen before the first take

/** Takes laid out one after another on the replay clock; each maps back to its stretch of the video. */
function layout() {
  const lines: SampleLine[] = [];
  const takes: SampleTake[] = [];
  let t = PRE;
  for (const st of STRETCHES) {
    const from = st.lines[0][0] - LEAD; // video ms where this take starts
    const offset = t - from; // replay ms = video ms + offset
    st.lines.forEach(([start, text], k) => lines.push({ text, start: start + offset, end: (st.lines[k + 1]?.[0] ?? st.stop) - 120 + offset }));
    const videoEnd = st.stop + offset;
    const stop = videoEnd + TAIL;
    takes.push({ partId: st.partId, start: t, stop, hold: HOLD, videoOffset: offset, videoEnd });
    t = stop + 1;
  }
  return { lines, takes };
}
const LAYOUT = layout();
export const REAL_LINES: SampleLine[] = LAYOUT.lines;
export const REAL_TAKES: SampleTake[] = LAYOUT.takes;

type Prep = { parts: { id: string; opener: string; targetSec: number; cues: { id: string; cue: string }[] }[] };

export function realProject(prep: Prep | undefined = (recorded as { prep?: Prep }).prep) {
  const parsed = parseScript(REAL_SCRIPT);
  const cue = new Map((prep?.parts ?? []).flatMap((p) => p.cues.map((c) => [c.id, c.cue] as const)));
  return newProject({
    title: "My channel intro: Michelle Manuel (sample, CC BY)",
    mode: "script",
    script: { rawText: REAL_SCRIPT, source: "paste" },
    beats: parsed.segments.map((b) => {
      const p = prep?.parts.find((x) => x.id === b.id);
      return p ? { ...b, opener: p.opener, targetSec: p.targetSec } : b;
    }),
    items: parsed.pointers.map((i) => (cue.has(i.id) && i.matchMode === "semantic" ? { ...i, short: cue.get(i.id) } : i)),
    isDemo: true,
    confirmed: true,
  });
}

const EVENTS = ((recorded as { events?: SampleEvent[] }).events ?? []) as SampleEvent[];
const T = REAL_TAKES;

export const REAL: SampleDef = {
  key: "real",
  label: "A real creator",
  project: () => realProject(),
  lines: REAL_LINES,
  events: EVENTS,
  takes: REAL_TAKES,
  total: T[T.length - 1].stop + 2,
  video: {
    id: "puvUnhwv7fc",
    credit: {
      title: "My First YouTube Video",
      channel: "Michelle Manuel",
      url: "https://www.youtube.com/watch?v=puvUnhwv7fc",
      licence: "CC BY",
    },
  },
  intro: {
    kicker: "Sample · real creator · unedited",
    title: "A real creator, one part at a time",
    body: "A real YouTube video (CC BY), with sound: Michelle, a singer from Calcutta, introducing her new channel in one continuous shot. We loaded her plan as three parts. Watch OnCue cue her through each part and give a verdict after every take.",
  },
  who: { name: "Michelle", they: "she" },
  precheck: [
    { label: "Framing", ok: "Centred, eyes on the top third" },
    { label: "Light", ok: "Soft, even light on her face" },
    { label: "Sound", ok: "Quiet room" },
  ],
  steps: [
    { at: 0, title: "Before she starts", body: "OnCue checks her shot first, on her device: framing, light on her face, and room noise. Then a 10-second brief: how to open this part and the points to cover. All clear, so click “Start take” in the frame, as she would." },
    { at: T[0].start, title: "Her plan, as cues", body: "She picked “Why I started” from her shot list. The prompter shows only this part: each point as a 2–4 word cue, so she can glance at it mid-sentence." },
    { at: T[0].start + 14_000, title: "Ticks in her own words", body: "She never reads her notes. Clear matches tick on the device instantly; the AI judges the rest on meaning and quotes her exact words. A ? means it isn't sure yet. Try it yourself below: say one of her points your way.", try: "meaning" },
    { at: T[0].stop, title: "The take verdict", body: "She stops. All three points said, so the take is kept. Click “Next: About me” in the verdict, as she would." },
    { at: T[1].start + 1, title: "Next part: About me", body: "A fresh take of a new part. The time bar shows how long she's been going against the part's target." },
    { at: T[1].stop, title: "One point missed", body: "Her note about her first London show never came up in this take. It's her own point, so it's her call: retake the part, or keep the take and move on. Here she keeps it: click “Next”." },
    { at: T[2].start + 1, title: "Last part", body: "What's on her channel, and the asks at the end: subscribe, follow on Instagram." },
    { at: T[T.length - 1].stop + 2, title: "Her shot list", body: "Every part with its kept take, the moment each point was said, and her exact words. Her editor knows exactly what to use." },
  ],
  note: "Real video and voice, played from YouTube, unedited. Her words and timings come from the video's captions and run through the real matcher; meaning-based ticks replay answers recorded from the real AI judge, so it plays the same every time.",
};
