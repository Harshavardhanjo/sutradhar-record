// The demo everyone sees (judges' own shoot, the brand-deal sample, "Try it with your voice"):
// "The office chai machine: a review", sponsored by ChaiGPT (a made-up brand). Short, a little silly, easy to
// say naturally, with one brand line that's easy to fumble (the promo code CHAI42).
// (The older NimbuFresh demo in lib/demo.ts stays only because the eval's recordings and expectations use it.)
// Every sourceQuote below is an exact substring of CHAI_BRIEF.
import type { MustSayItem } from "./types";

export const CHAI_SCRIPT = `HOOK:
- Today I'm reviewing the most dangerous thing in my office
- It's the chai machine, and nobody has ever cleaned it

THE REVIEW:
- It makes four hundred cups a day
- Everyone swears they never use it
- It has heard every secret in this office

SPONSOR (ChaiGPT):
The brand's must-says go here.

SIGN-OFF:
- Comment your worst office chai story
- Subscribe before the chai machine finds you`;

export const CHAI_BRIEF = `BRAND BRIEF — ChaiGPT (fictional) · YouTube integration · 30–45 sec

Mandatory:
1. Say the brand name "ChaiGPT" at least once.
2. Mention that ChaiGPT "answers every question with a chai recipe".
3. Promo code: CHAI42 for 42% off — must be said clearly.
4. Call to action: "Link in description" — chaigpt.example/oncue
5. Spoken disclosure at the start of the sponsor bit: "This video is sponsored by ChaiGPT".

Do NOT say:
- That it "cures Mondays".
- "Better than coffee" or any comparison with coffee brands.
- "Guaranteed" results.`;

export const CHAI_ITEMS: MustSayItem[] = [
  {
    id: "brand",
    kind: "brand_name",
    textRequired: "ChaiGPT",
    matchMode: "exact",
    spokenForms: ["chai gpt", "chai g p t", "chai jee pee tee"],
    aliases: ["Chai GPT"],
    required: true,
    sourceQuote: 'Say the brand name "ChaiGPT" at least once.',
  },
  {
    id: "claim",
    kind: "talking_point",
    short: "Answers with chai recipes",
    textRequired: 'ChaiGPT "answers every question with a chai recipe"',
    matchMode: "semantic",
    spokenForms: [],
    aliases: [],
    required: true,
    sourceQuote: 'Mention that ChaiGPT "answers every question with a chai recipe".',
  },
  {
    id: "promo",
    kind: "promo_code",
    textRequired: "CHAI42",
    matchMode: "exact",
    spokenForms: ["chai forty two", "chai four two", "chai 42", "c h a i 42", "code chai forty two"],
    aliases: [],
    required: true,
    sourceQuote: "Promo code: CHAI42 for 42% off — must be said clearly.",
  },
  {
    id: "cta",
    kind: "cta",
    short: "Link in description",
    textRequired: "Link in description",
    matchMode: "semantic",
    spokenForms: ["the link is in the description", "link's in the description", "check the link below"],
    aliases: [],
    required: true,
    sourceQuote: 'Call to action: "Link in description"',
  },
  {
    id: "url",
    kind: "url",
    textRequired: "chaigpt.example/oncue",
    matchMode: "exact",
    spokenForms: ["chai gpt dot example slash on cue", "chaigpt dot example slash oncue", "chai gpt dot example slash oncue"],
    aliases: [],
    required: true,
    sourceQuote: "chaigpt.example/oncue",
  },
  {
    id: "disclosure",
    kind: "disclosure",
    short: "Sponsor disclosure",
    textRequired: "This video is sponsored by ChaiGPT",
    matchMode: "semantic",
    spokenForms: ["today's video is sponsored by ChaiGPT", "thanks to ChaiGPT for sponsoring this video"],
    aliases: [],
    required: true,
    sourceQuote: 'Spoken disclosure at the start of the sponsor bit: "This video is sponsored by ChaiGPT".',
  },
  {
    id: "no-mondays",
    kind: "forbidden_claim",
    short: "“Cures Mondays”",
    textRequired: 'That it "cures Mondays"',
    matchMode: "forbidden",
    spokenForms: ["cures mondays", "cure mondays", "cures monday"],
    aliases: [],
    required: false,
    sourceQuote: 'That it "cures Mondays".',
  },
  {
    id: "no-coffee",
    kind: "forbidden_claim",
    short: "Compares with coffee",
    textRequired: '"Better than coffee" or any comparison with coffee brands',
    matchMode: "forbidden",
    spokenForms: ["better than coffee"],
    aliases: [],
    required: false,
    sourceQuote: '"Better than coffee" or any comparison with coffee brands.',
  },
  {
    id: "no-guarantee",
    kind: "forbidden_claim",
    short: "“Guaranteed”",
    textRequired: '"Guaranteed" results',
    matchMode: "forbidden",
    spokenForms: ["guaranteed results", "guaranteed"],
    aliases: [],
    required: false,
    sourceQuote: '"Guaranteed" results.',
  },
];

/** Shoot prep for the chai script (what /api/prep would suggest), so the demo needs no AI wait. */
export const CHAI_PREP: { parts: Record<string, { opener: string; targetSec: number }>; cues: Record<string, string> } = {
  parts: {
    s1: { opener: "Okay. We need to talk about the chai machine.", targetSec: 15 },
    s2: { opener: "So, the review.", targetSec: 25 },
    s3: { opener: "Quick break: this video is sponsored by ChaiGPT.", targetSec: 30 },
    s4: { opener: "Before the machine hears this…", targetSec: 12 },
  },
  cues: {
    "s1-p1": "Most dangerous thing here",
    "s1-p2": "Never been cleaned",
    "s2-p1": "400 cups a day",
    "s2-p2": "Nobody admits using it",
    "s2-p3": "It knows our secrets",
    "s4-p1": "Worst chai story?",
    "s4-p2": "Subscribe · it's watching",
  },
};

/** The lines a first-timer can read out, part by part (the /try page shows these).
 *  A plain string is filler; `say` marks a point OnCue checks (in your own words is fine);
 *  `exact` marks a brand line that must be said exactly. */
export type ReadBit = string | { say: string; exact?: boolean };
export const CHAI_READ: Record<string, { lines: ReadBit[][]; note?: string }> = {
  s1: {
    lines: [
      ["Okay. We need to talk about the chai machine."],
      ["Today I'm reviewing ", { say: "the most dangerous thing in my office" }, "."],
      ["It's the chai machine, and ", { say: "nobody has ever cleaned it" }, "."],
    ],
  },
  s2: {
    lines: [
      ["So, the review."],
      ["This machine makes about ", { say: "four hundred cups a day" }, "."],
      [{ say: "Everyone swears they never use it" }, "."],
      ["And honestly? ", { say: "It has heard every secret in this office" }, "."],
    ],
  },
  s3: {
    lines: [
      ["Quick break: ", { say: "this video is sponsored by" }, " ", { say: "ChaiGPT", exact: true }, "."],
      ["It's an AI that ", { say: "answers every question with a chai recipe" }, "."],
      ["Use code ", { say: "CHAI42", exact: true }, " for forty-two percent off."],
      [{ say: "The link is in the description" }, ": ", { say: "chaigpt.example/oncue", exact: true }, "."],
    ],
    note: "Say the link as “chai GPT dot example slash on cue”.",
  },
  s4: {
    lines: [
      ["Before the machine hears this…"],
      [{ say: "Comment your worst office chai story" }, "."],
      ["And ", { say: "subscribe" }, ", before the chai machine finds you."],
    ],
  },
};
