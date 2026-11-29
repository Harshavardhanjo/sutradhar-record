// N1 test brief, Hinglish: Meera's skincare video sponsored by "GlowLab" (a made-up brand), code GLOW15.
// Used by `npm run eval` (simulated-ASR Hinglish clips) and `npm run selftest`. Not shown in the app.
// Every sourceQuote below is an exact substring of GLOW_BRIEF.
import type { MustSayItem } from "./types";

export const GLOW_BRIEF = `BRAND BRIEF — GlowLab (fictional) · Instagram reel · 30 sec

Mandatory:
1. Say the brand name "GlowLab".
2. Promo code GLOW15 for 15% off.
3. Launch price ₹499.
4. Link: glowlab.example/meera
5. Spoken disclosure: "This video is sponsored by GlowLab".

Do NOT say:
- "Guaranteed results".`;

export const GLOW_ITEMS: MustSayItem[] = [
  {
    id: "brand",
    kind: "brand_name",
    textRequired: "GlowLab",
    matchMode: "exact",
    spokenForms: ["glow lab", "glowlab"],
    aliases: ["Glow Lab"],
    required: true,
    sourceQuote: 'Say the brand name "GlowLab".',
  },
  {
    id: "promo",
    kind: "promo_code",
    textRequired: "GLOW15",
    matchMode: "exact",
    // English, Hindi and Tamil forms: each pack keeps only the forms whose digits it can read.
    spokenForms: ["glow fifteen", "glow pandrah", "glow one five", "G L O W 15", "glow pathinanju"],
    aliases: [],
    required: true,
    sourceQuote: "Promo code GLOW15 for 15% off.",
  },
  {
    id: "price",
    kind: "price_offer",
    textRequired: "₹499",
    matchMode: "exact",
    spokenForms: ["four ninety nine", "chaar sau ninyanve", "499 rupees"],
    aliases: [],
    required: true,
    sourceQuote: "Launch price ₹499.",
  },
  {
    id: "url",
    kind: "url",
    textRequired: "glowlab.example/meera",
    matchMode: "exact",
    spokenForms: ["glowlab dot example slash meera", "glow lab dot example slash meera"],
    aliases: [],
    required: true,
    sourceQuote: "Link: glowlab.example/meera",
  },
  {
    id: "disclosure",
    kind: "disclosure",
    short: "Sponsored by GlowLab",
    textRequired: "This video is sponsored by GlowLab",
    matchMode: "semantic",
    spokenForms: ["is video ko GlowLab ne sponsor kiya hai"],
    aliases: [],
    required: true,
    sourceQuote: '"This video is sponsored by GlowLab"',
  },
  {
    id: "no-guarantee",
    kind: "forbidden_claim",
    textRequired: "Guaranteed results",
    matchMode: "forbidden",
    spokenForms: ["guaranteed results", "results guaranteed"],
    aliases: [],
    required: false,
    sourceQuote: '"Guaranteed results"',
  },
];
