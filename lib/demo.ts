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
5. Spoken disclosure at the start of the integration: "This video is sponsored by NimbuFresh" (or Tamil equivalent).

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
    spokenForms: ["nimbu fresh", "nimboo fresh", "நிம்பு ஃப்ரெஷ்"],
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
      "nimbu irupathu",
      "N I M B U 20",
      "nimboo twenty",
      "nimbu 20",
      "code nimbu twenty",
      "நிம்பு இருபது",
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
    spokenForms: ["link description la irukku", "description la link irukku"],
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
    spokenForms: ["indha video NimbuFresh sponsor pannirukaanga", "indha video oda sponsor NimbuFresh"],
    aliases: [],
    placement: { rule: "in_integration_beat", value: "start" },
    required: true,
    sourceQuote: 'Spoken disclosure at the start of the integration: "This video is sponsored by NimbuFresh" (or Tamil equivalent).',
  },
  {
    id: "no-cure",
    kind: "forbidden_claim",
    short: "Cures dehydration",
    textRequired: "That it cures dehydration or any medical condition",
    matchMode: "forbidden",
    spokenForms: ["cures dehydration", "dehydration cure", "dehydration cure pannum", "cure pannum", "dehydration sari pannum"],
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
- Chennai la innaikku 40 degree, naan cricket practice ku kelambitten
- Indha heat la epdi fit ah irukken nu kaattaren

STORY:
- Morning 6 manikku net practice, rendu mani neram batting
- Last week practice la dizzy aayiduchu, dehydration naala
- Coach sonnaru thanni kooda salts um mukkiyam

BRAND (NimbuFresh):
Sponsor segment — the brand's must-says go here.

CTA:
- Comment la sollunga unga summer routine enna
- Channel subscribe pannunga, next week match day vlog varudhu

OUTRO:
- Next video la paakalam, adhu varaikkum hydrated ah irunga`;
