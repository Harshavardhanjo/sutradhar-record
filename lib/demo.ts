// "Try the demo" seed: the fictional NimbuFresh brief (SPEC §11) and a
// pre-extracted checklist, so the demo works in one click with no LLM wait.
// Every sourceQuote below is an exact substring of DEMO_BRIEF (checked in eval).

import type { Beat, MustSayItem } from "./types";

export const DEMO_BRIEF = `BRAND BRIEF — NimbuFresh (fictional) · YouTube integration · 60–90 sec

Mandatory:
1. Say the brand name "NimbuFresh" at least once.
2. Mention that NimbuFresh is "sugar-free" and has "electrolytes for summer heat".
3. Promo code: NIMBU20 for 20% off — must be said clearly within the integration.
4. Call to action: "Link in description" — direct viewers to nimbufresh.example/creator.
5. Spoken disclosure at the start of the integration: "This video is sponsored by NimbuFresh" (or Hindi equivalent).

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
    spokenForms: ["nimbu fresh", "nimboo fresh", "नींबू फ्रेश"],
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
      "nimbu bees",
      "N I M B U 20",
      "nimboo twenty",
      "nimbu 20",
      "code nimbu twenty",
      "निम्बू बीस",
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
    spokenForms: ["link description mein hai", "link neeche description mein"],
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
    spokenForms: ["yeh video NimbuFresh ne sponsor kiya hai", "is video ke sponsor hain NimbuFresh"],
    aliases: [],
    placement: { rule: "in_integration_beat", value: "start" },
    required: true,
    sourceQuote: 'Spoken disclosure at the start of the integration: "This video is sponsored by NimbuFresh" (or Hindi equivalent).',
  },
  {
    id: "no-cure",
    kind: "forbidden_claim",
    short: "Cures dehydration",
    textRequired: "That it cures dehydration or any medical condition",
    matchMode: "forbidden",
    spokenForms: ["cures dehydration", "dehydration cure", "cure kar deta", "dehydration theek kar deta"],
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
  { id: "hook", title: "Hook", cue: "Garmi ka scene — why you're sweating today" },
  { id: "story", title: "Story", cue: "The cricket match / commute story" },
  { id: "integration", title: "Integration", cue: "Sponsor line → sugar-free + electrolytes → NIMBU20 → link", isIntegration: true },
  { id: "cta", title: "CTA", cue: "Like, subscribe, link in description" },
  { id: "outro", title: "Outro", cue: "See you next week" },
];

/** Demo creator script (script mode). The brand segment's must-says come from DEMO_ITEMS. */
export const DEMO_SCRIPT = `HOOK:
- Delhi mein 44 degree, aur main cricket practice ke liye nikal raha hoon
- Aaj dikhaunga ki is garmi mein main fit kaise rehta hoon

STORY:
- Subah 6 baje net practice, 2 ghante batting
- Pichle hafte practice mein chakkar aa gaya tha, dehydration ki wajah se
- Coach ne bola paani ke saath salts bhi zaroori hain

BRAND (NimbuFresh):
Yahan sponsor segment — brand ke must-says.

CTA:
- Comment mein batao tumhara summer routine kya hai
- Channel subscribe karo, next week match day vlog aa raha hai

OUTRO:
- Milte hain next video mein, tab tak hydrated raho`;
