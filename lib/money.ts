// The judge's own shoot (/try): a long-form talking-head video, "5 money mistakes I made in my 20s", with a
// mid-roll from Paisaurus (a made-up savings app). About 12 minutes in 7 parts. The judge shoots two of them in
// their own words (a story part and the sponsor part); the other five come already shot (MONEY_PRESHOT), so the
// report reads like a whole long-form video. No lines to read: each point is a short cue, and only the brand's
// must-says (name, code, link, disclosure) are exact.
// Every sourceQuote below is an exact substring of MONEY_BRIEF; every pre-shot quote is an exact substring of its
// take's lines (checked in scripts/selftest.ts).
import type { MustSayItem } from "./types";

export const MONEY_TITLE = "5 money mistakes I made in my 20s × Paisaurus";

export const MONEY_SCRIPT = `## Hook
- I wasted about four lakh rupees in my twenties
- Five mistakes, and what I'd do instead

## Mistake 1: no emergency fund
- My laptop died the week rent was due
- I put it all on a credit card
- Now I keep six months of expenses aside

## Mistake 2: every raise went into spending
- Every raise went straight into spending
- A new phone every year, and way more food delivery
- Save the raise before you get used to it

SPONSOR (Paisaurus):
The brand's must-says go here.

## Mistake 3: insurance as an investment
- A relative sold me a policy because it would save tax
- Ten years in, the returns barely beat inflation
- Buy insurance for cover, and invest separately

## Mistakes 4 and 5
- I never asked for a raise
- I waited to invest until I knew enough
- Start small, but start now

## Sign-off
- Comment the mistake you'd warn your younger self about
- Subscribe for the investing basics video`;

export const MONEY_BRIEF = `BRAND BRIEF — Paisaurus (fictional) · YouTube mid-roll integration · 60–90 sec

Mandatory:
1. Say the brand name "Paisaurus" at least once.
2. Explain that Paisaurus "rounds up every UPI payment and saves the change".
3. Promo code: PAISA50 for ₹50 in your first jar — must be said clearly.
4. Call to action: "Link in description" — paisaurus.example/oncue
5. Spoken disclosure at the start of the integration: "This video is sponsored by Paisaurus".

Do NOT say:
- "Guaranteed returns" or that savings will grow by a fixed amount.
- "Risk-free".
- That it's "better than an FD" or any comparison with a bank.`;

export const MONEY_ITEMS: MustSayItem[] = [
  {
    id: "brand",
    kind: "brand_name",
    textRequired: "Paisaurus",
    matchMode: "exact",
    spokenForms: ["paisa saurus", "pie saurus", "pi saurus", "paisa sorus"],
    aliases: [],
    required: true,
    sourceQuote: 'Say the brand name "Paisaurus" at least once.',
  },
  {
    id: "claim",
    kind: "talking_point",
    short: "Rounds up UPI, saves the change",
    textRequired: 'Paisaurus "rounds up every UPI payment and saves the change"',
    matchMode: "semantic",
    spokenForms: [],
    aliases: [],
    required: true,
    sourceQuote: 'Explain that Paisaurus "rounds up every UPI payment and saves the change".',
  },
  {
    id: "promo",
    kind: "promo_code",
    textRequired: "PAISA50",
    matchMode: "exact",
    spokenForms: ["paisa fifty", "paisa five zero", "paisa 50", "p a i s a 50", "code paisa fifty"],
    aliases: [],
    required: true,
    sourceQuote: "Promo code: PAISA50 for ₹50 in your first jar — must be said clearly.",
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
    textRequired: "paisaurus.example/oncue",
    matchMode: "exact",
    spokenForms: ["paisaurus dot example slash on cue", "paisaurus dot example slash oncue", "paisa saurus dot example slash oncue"],
    aliases: [],
    required: true,
    sourceQuote: "paisaurus.example/oncue",
  },
  {
    id: "disclosure",
    kind: "disclosure",
    short: "Sponsor disclosure",
    textRequired: "This video is sponsored by Paisaurus",
    matchMode: "semantic",
    spokenForms: ["today's video is sponsored by Paisaurus", "thanks to Paisaurus for sponsoring this video"],
    aliases: [],
    required: true,
    sourceQuote: 'Spoken disclosure at the start of the integration: "This video is sponsored by Paisaurus".',
  },
  {
    id: "no-guarantee",
    kind: "forbidden_claim",
    short: "“Guaranteed returns”",
    textRequired: '"Guaranteed returns" or that savings will grow by a fixed amount',
    matchMode: "forbidden",
    spokenForms: ["guaranteed returns", "guaranteed return", "guaranteed growth"],
    aliases: [],
    required: false,
    sourceQuote: '"Guaranteed returns" or that savings will grow by a fixed amount.',
  },
  {
    id: "no-riskfree",
    kind: "forbidden_claim",
    short: "“Risk-free”",
    textRequired: '"Risk-free"',
    matchMode: "forbidden",
    spokenForms: ["risk free", "risk-free", "zero risk"],
    aliases: [],
    required: false,
    sourceQuote: '"Risk-free".',
  },
  {
    id: "no-bank",
    kind: "forbidden_claim",
    short: "Compares with a bank or FD",
    textRequired: 'That it\'s "better than an FD" or any comparison with a bank',
    matchMode: "forbidden",
    spokenForms: ["better than an fd", "better than fd", "better than a fixed deposit", "better than a bank", "better than your bank"],
    aliases: [],
    required: false,
    sourceQuote: 'That it\'s "better than an FD" or any comparison with a bank.',
  },
];

/** The two parts the judge shoots, in order. The rest are pre-shot. */
export const MONEY_SHOOT = ["s3", "s4"] as const;

/** Shoot prep (what /api/prep would suggest): a target length per part and a short cue per point. No openers:
 *  the judge starts each part however they like. */
export const MONEY_PREP: { parts: Record<string, { targetSec: number }>; cues: Record<string, string> } = {
  parts: {
    s1: { targetSec: 30 },
    s2: { targetSec: 150 },
    s3: { targetSec: 90 },
    s4: { targetSec: 75 },
    s5: { targetSec: 150 },
    s6: { targetSec: 150 },
    s7: { targetSec: 20 },
  },
  cues: {
    "s1-p1": "₹4 lakh wasted",
    "s1-p2": "5 mistakes + the fix",
    "s2-p1": "Laptop died, rent due",
    "s2-p2": "Put it on the credit card",
    "s2-p3": "Now: 6 months aside",
    "s3-p1": "Raises → spending",
    "s3-p2": "New phone yearly, more delivery",
    "s3-p3": "Save the raise first",
    "s5-p1": "Policy sold to “save tax”",
    "s5-p2": "Barely beat inflation",
    "s5-p3": "Insure and invest separately",
    "s6-p1": "Never asked for a raise",
    "s6-p2": "Waited to “know enough”",
    "s6-p3": "Start small, start now",
    "s7-p1": "Comment your mistake",
    "s7-p2": "Subscribe: investing basics",
  },
};

/**
 * The five parts that come already shot: what the creator said in each take, and for each point the exact words
 * that covered it. Mistake 1's first take forgot the last point; OnCue caught it and the retake was kept.
 */
export type PreShotTake = { lines: string[]; quotes: Record<string, string>; keep: boolean };
export const MONEY_PRESHOT: Record<string, PreShotTake[]> = {
  s1: [
    {
      keep: true,
      lines: [
        "Okay, confession time.",
        "Between twenty-two and twenty-nine I wasted about four lakh rupees.",
        "So here are the five money mistakes I made, and what I'd do instead.",
      ],
      quotes: { "s1-p1": "I wasted about four lakh rupees", "s1-p2": "the five money mistakes I made, and what I'd do instead" },
    },
  ],
  s2: [
    {
      keep: false,
      lines: [
        "Mistake one: I had no emergency fund.",
        "My laptop died the exact week rent was due.",
        "So I just put everything on my credit card, and paid interest on it for almost a year.",
      ],
      quotes: { "s2-p1": "My laptop died the exact week rent was due", "s2-p2": "put everything on my credit card" },
    },
    {
      keep: true,
      lines: [
        "Mistake one: I had no emergency fund.",
        "My laptop died the exact week rent was due.",
        "So I put everything on my credit card, and paid interest on it for almost a year.",
        "These days I keep six months of expenses aside, in an account I never touch.",
      ],
      quotes: { "s2-p1": "My laptop died the exact week rent was due", "s2-p2": "put everything on my credit card", "s2-p3": "I keep six months of expenses aside" },
    },
  ],
  s5: [
    {
      keep: true,
      lines: [
        "Mistake three: I bought insurance as an investment.",
        "A relative sold me a policy because it would save tax.",
        "Ten years in, the returns have barely beaten inflation.",
        "Buy insurance for cover, and invest separately. Keep the two apart.",
      ],
      quotes: {
        "s5-p1": "A relative sold me a policy because it would save tax",
        "s5-p2": "the returns have barely beaten inflation",
        "s5-p3": "Buy insurance for cover, and invest separately",
      },
    },
  ],
  s6: [
    {
      keep: true,
      lines: [
        "Mistakes four and five, quickly.",
        "Four: I never once asked for a raise, I just waited to be noticed.",
        "Five: I didn't invest anything until I felt I knew enough, which took six years.",
        "Start small, even five hundred rupees a month, but start now.",
      ],
      quotes: {
        "s6-p1": "I never once asked for a raise",
        "s6-p2": "I didn't invest anything until I felt I knew enough",
        "s6-p3": "Start small, even five hundred rupees a month, but start now",
      },
    },
  ],
  s7: [
    {
      keep: true,
      lines: ["Tell me in the comments which mistake you'd warn your younger self about.", "And subscribe, the investing basics video is next."],
      quotes: { "s7-p1": "which mistake you'd warn your younger self about", "s7-p2": "subscribe, the investing basics video is next" },
    },
  ],
};
