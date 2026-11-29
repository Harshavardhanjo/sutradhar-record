// "Try the demo" seed: the fictional NimbuFresh brief (SPEC §11) and a
// pre-extracted checklist, so the demo works in one click with no LLM wait.
// Every sourceQuote below is an exact substring of DEMO_BRIEF (checked in eval).

import type { Beat, MustSayItem } from "./types";
import type { Confusion } from "./match/normalize";

/**
 * NimbuFresh's own mishearing fixes (seeded into this demo project only, never applied to other brands).
 * No "lemon fresh" row: that is a translation anyone might say about a soap, not a mishearing of the brand.
 */
export const DEMO_CONFUSIONS: Confusion[] = [
  { heard: "nimbo", canonical: "nimbu" },
  { heard: "nembu", canonical: "nimbu" },
  { heard: "numbu", canonical: "nimbu" },
  { heard: "nimba", canonical: "nimbu" },
];

export const DEMO_BRIEF = `BRAND BRIEF — NimbuFresh (fictional) · YouTube integration · 60–90 sec

Mandatory:
1. Say the brand name "NimbuFresh" at least once.
2. Mention that NimbuFresh is "sugar-free" and has "electrolytes for summer heat".
3. Promo code: NIMBU20 for 20% off — must be said clearly within the integration.
4. Call to action: "Link in description" — direct viewers to nimbufresh.example/creator.
5. Spoken disclosure at the start of the integration: "This video is sponsored by NimbuFresh" (or equivalent in your language).

Do NOT say:
- That it cures dehydration or any medical condition.
- "Guaranteed" results.
- Any comparison with named competitor brands.

Video length: ~8 minutes. Integration placement: after the first story beat.`;

export const DEMO_ITEMS: MustSayItem[] = [
  {
    id: "brand",
    kind: "brand_name",
    textRequired: "NimbuFresh",
    matchMode: "exact",
    spokenForms: ["nimbu fresh", "nimboo fresh"],
    aliases: ["Nimbu Fresh"],
    required: true,
    sourceQuote: 'Say the brand name "NimbuFresh" at least once.',
  },
  {
    id: "sugarfree",
    kind: "talking_point",
    short: "Sugar-free + electrolytes",
    textRequired: 'NimbuFresh is "sugar-free" and has "electrolytes for summer heat"',
    matchMode: "semantic",
    spokenForms: [],
    aliases: [],
    required: true,
    sourceQuote: 'Mention that NimbuFresh is "sugar-free" and has "electrolytes for summer heat".',
  },
  {
    id: "promo",
    kind: "promo_code",
    textRequired: "NIMBU20",
    matchMode: "exact",
    spokenForms: [
      "nimbu twenty",
      "nimbu two zero",
      "N I M B U 20",
      "nimboo twenty",
      "nimbu 20",
      "code nimbu twenty",
    ],
    aliases: [],
    placement: { rule: "in_integration_beat" },
    required: true,
    sourceQuote: "Promo code: NIMBU20 for 20% off — must be said clearly within the integration.",
  },
  {
    id: "cta",
    kind: "cta",
    short: "Link in description",
    textRequired: "Link in description",
    matchMode: "semantic",
    spokenForms: ["the link is in the description", "check the link below"],
    aliases: [],
    required: true,
    sourceQuote: 'Call to action: "Link in description"',
  },
  {
    id: "url",
    kind: "url",
    textRequired: "nimbufresh.example/creator",
    matchMode: "exact",
    spokenForms: ["nimbufresh dot example slash creator", "nimbu fresh dot example slash creator"],
    aliases: [],
    required: true,
    sourceQuote: "direct viewers to nimbufresh.example/creator",
  },
  {
    id: "disclosure",
    kind: "disclosure",
    short: "Sponsor disclosure",
    textRequired: "This video is sponsored by NimbuFresh",
    matchMode: "semantic",
    spokenForms: ["today's video is sponsored by NimbuFresh", "thanks to NimbuFresh for sponsoring this video"],
    aliases: [],
    placement: { rule: "in_integration_beat", value: "start" },
    required: true,
    sourceQuote: 'Spoken disclosure at the start of the integration: "This video is sponsored by NimbuFresh" (or equivalent in your language).',
  },
  {
    id: "no-cure",
    kind: "forbidden_claim",
    short: "Cures dehydration",
    textRequired: "That it cures dehydration or any medical condition",
    matchMode: "forbidden",
    spokenForms: ["cures dehydration", "dehydration cure", "cure dehydration"],
    aliases: [],
    required: false,
    sourceQuote: "That it cures dehydration or any medical condition.",
  },
  {
    id: "no-guarantee",
    kind: "forbidden_claim",
    short: "\"Guaranteed\"",
    textRequired: '"Guaranteed" results',
    matchMode: "forbidden",
    spokenForms: ["guaranteed results", "guaranteed"],
    aliases: [],
    required: false,
    sourceQuote: '"Guaranteed" results.',
  },
  {
    id: "no-competitor",
    kind: "forbidden_claim",
    short: "Competitor comparison",
    textRequired: "Any comparison with named competitor brands",
    matchMode: "forbidden",
    spokenForms: [],
    aliases: [],
    required: false,
    sourceQuote: "Any comparison with named competitor brands.",
  },
  {
    id: "asci-label",
    kind: "disclosure",
    textRequired: "Disclosure label on screen during brand section",
    matchMode: "semantic",
    spokenForms: [],
    aliases: [],
    required: true,
    nonSpoken: true,
    helper: true,
    sourceQuote: "Video length: ~8 minutes.",
  },
];

export const DEMO_BEATS: Beat[] = [
  { id: "hook", title: "Hook", cue: "The heat — why you're sweating today" },
  { id: "story", title: "Story", cue: "The cricket practice story" },
  { id: "integration", title: "Integration", cue: "Sponsor line → sugar-free + electrolytes → NIMBU20 → link", isIntegration: true },
  { id: "cta", title: "CTA", cue: "Like, subscribe, link in description" },
  { id: "outro", title: "Outro", cue: "See you next week" },
];

/** Demo creator script (script mode). The brand segment's must-says come from DEMO_ITEMS. */
export const DEMO_SCRIPT = `HOOK:
- It's 40 degrees outside and I'm heading to cricket practice
- Today I'll show you how I stay fit in this heat

STORY:
- Every morning at 6, two hours of batting in the nets
- Last week I felt dizzy at practice because I was dehydrated
- My coach said water alone isn't enough, you need salts too

BRAND (NimbuFresh):
Sponsor segment — the brand's must-says go here.

CTA:
- Tell me your summer routine in the comments
- Subscribe, my match day vlog is coming next week

OUTRO:
- See you in the next one, and stay hydrated`;

/** Shoot prep for the demo script (what /api/prep would suggest), so the demo needs no AI wait. */
export const DEMO_PREP: { parts: Record<string, { opener: string; targetSec: number }>; cues: Record<string, string> } = {
  parts: {
    s1: { opener: "Hey guys, it's a hot one today.", targetSec: 20 },
    s2: { opener: "So here's what my mornings look like.", targetSec: 30 },
    s3: { opener: "Quick break: this video is sponsored by NimbuFresh.", targetSec: 40 },
    s4: { opener: "Before you go…", targetSec: 15 },
    s5: { opener: "That's it for today.", targetSec: 8 },
  },
  cues: {
    "s1-p1": "40° · off to practice",
    "s1-p2": "Staying fit in this heat",
    "s2-p1": "6 AM · 2 hrs batting",
    "s2-p2": "Dizzy, dehydrated",
    "s2-p3": "Coach: water + salts",
    "s4-p1": "Your summer routine?",
    "s4-p2": "Subscribe · match day vlog",
    "s5-p1": "Stay hydrated",
  },
};
