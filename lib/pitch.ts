// The submission's demo video, shot in OnCue itself (/pitch): the creator pitches OnCue to camera while OnCue
// cues them through five short parts and ticks each point. Screen-record the browser while shooting, and the
// video shows both the pitch and the live ticks. Part 4 treats OnCue as the brand: its name and the live link
// must be said exactly. About 2 minutes.
// Every sourceQuote below is an exact substring of PITCH_BRIEF.
import type { MustSayItem } from "./types";

export const PITCH_TITLE = "OnCue: the demo video (shot in OnCue)";
export const LIVE_LINK = "oncue-app.vercel.app";

export const PITCH_SCRIPT = `## Cold open
- This whole video is being shot inside OnCue
- Every tick you see on screen is live
- It's listening to me right now

## The problem
- Creators shoot long videos part by part
- Halfway through, you forget a point
- Or you fumble a line the brand paid for
- And you only find out in the edit

## What OnCue does
- OnCue is a teleprompter that listens
- Talking points, not a script to read
- Each point ticks the moment you say it
- It works in English, Tanglish and Hinglish

## Brand lines: try it yourself
The brand's must-says go here.

## Close
- Every slip is caught before you pack up
- Your video stays on your device
- Made for India Runs on Voice`;

export const PITCH_BRIEF = `BRAND BRIEF — OnCue (the product itself) · closing call to action · 20–30 sec

Mandatory:
1. Say the name "OnCue".
2. Say the live link exactly: ${LIVE_LINK}
3. Mention that it's "free, with no sign-up".`;

export const PITCH_ITEMS: MustSayItem[] = [
  {
    id: "brand",
    kind: "brand_name",
    textRequired: "OnCue",
    matchMode: "exact",
    spokenForms: ["on cue", "on queue", "oncue"],
    aliases: [],
    required: true,
    sourceQuote: 'Say the name "OnCue".',
  },
  {
    id: "url",
    kind: "url",
    textRequired: LIVE_LINK,
    matchMode: "exact",
    spokenForms: ["oncue app dot vercel dot app", "on cue app dot vercel dot app", "oncue dash app dot vercel dot app", "on queue app dot vercel dot app"],
    aliases: [],
    required: true,
    sourceQuote: LIVE_LINK,
  },
  {
    id: "free",
    kind: "cta",
    short: "Free, no sign-up",
    textRequired: 'It\'s "free, with no sign-up"',
    matchMode: "semantic",
    spokenForms: ["it's free and there's no sign-up", "no sign-up needed"],
    aliases: [],
    required: true,
    sourceQuote: 'Mention that it\'s "free, with no sign-up".',
  },
];

/** A target length per part and a short cue per point (what /api/prep would suggest), so there's no AI wait. */
export const PITCH_PREP: { parts: Record<string, { targetSec: number }>; cues: Record<string, string> } = {
  parts: {
    s1: { targetSec: 15 },
    s2: { targetSec: 25 },
    s3: { targetSec: 30 },
    s4: { targetSec: 20 },
    s5: { targetSec: 20 },
  },
  cues: {
    "s1-p1": "Shot inside OnCue",
    "s1-p2": "Every tick is live",
    "s1-p3": "It's listening now",
    "s2-p1": "Long videos, part by part",
    "s2-p2": "Forget a point midway",
    "s2-p3": "Fumble a paid line",
    "s2-p4": "Found in the edit",
    "s3-p1": "A teleprompter that listens",
    "s3-p2": "Points, not a script",
    "s3-p3": "Ticks as you say it",
    "s3-p4": "English, Tanglish, Hinglish",
    "s5-p1": "Slips caught before you wrap",
    "s5-p2": "Video stays on your device",
    "s5-p3": "India Runs on Voice",
  },
};
