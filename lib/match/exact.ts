// SPEC §5.4 exact matching. Deterministic, runs on FINAL segments only.
// "Digits are sacred": a code/price is never ✓ when any digit differs.

import type { ItemCoverage, MustSayItem } from "../types";
import { normalizeText, type Confusion, type NToken } from "./normalize";

export const THRESH_SAID = 0.92;
export const THRESH_MAYBE = 0.75;

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = new Array(b.length + 1);
  let cur = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    cur[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

export function ratio(a: string, b: string): number {
  const m = Math.max(a.length, b.length);
  if (m === 0) return 1;
  return 1 - levenshtein(a, b) / m;
}

const compact = (toks: string[]) => toks.join("").replace(/[^a-z0-9]/g, "");
const letters = (s: string) => s.replace(/[^a-z]/g, "");
const digitsOf = (toks: string[]) => toks.filter((t) => /^[0-9]+$/.test(t)).join("");

export type PreparedForm = { source: string; tokens: string[]; compact: string; letters: string };
export type PreparedItem = {
  item: MustSayItem;
  forms: PreparedForm[];
  /** digits that must match exactly; "" when the item has none */
  requiredDigits: string;
};

const DIGIT_KINDS = new Set(["promo_code", "price_offer"]);

export function prepareExactItem(item: MustSayItem, confusions?: Confusion[]): PreparedItem {
  const sources = [item.textRequired, ...item.spokenForms, ...item.aliases];
  const seen = new Set<string>();
  const forms: PreparedForm[] = [];
  for (const src of sources) {
    const tokens = normalizeText(src, confusions).map((t) => t.t);
    const c = compact(tokens);
    // Very short forms ("nimbu") are too easy to hit by accident.
    if (c.length < 4 || seen.has(c)) continue;
    seen.add(c);
    forms.push({ source: src, tokens, compact: c, letters: letters(c) });
  }
  let requiredDigits = digitsOf(normalizeText(item.textRequired, confusions).map((t) => t.t));
  if (!requiredDigits && DIGIT_KINDS.has(item.kind)) {
    // e.g. textRequired "NIMBU twenty": take digits from the first form that has them
    for (const f of forms) {
      const d = digitsOf(f.tokens);
      if (d) {
        requiredDigits = d;
        break;
      }
    }
  }
  // For items with digits, drop any spoken form whose digits disagree (bad LLM output).
  const filtered = requiredDigits ? forms.filter((f) => digitsOf(f.tokens) === requiredDigits) : forms;
  return { item, forms: filtered.length ? filtered : forms, requiredDigits };
}

export type ExactHit = {
  status: "said" | "maybe" | "missing";
  score: number;
  /** token span in the normalised transcript */
  s: number;
  e: number;
  heardNorm?: string;
  reason?: string;
};

/**
 * Scan windows of the normalised transcript. `fromToken` limits the scan to windows that
 * end at or after that token (for incremental matching on new finals).
 */
export function matchExact(p: PreparedItem, toks: NToken[], fromToken = 0): ExactHit {
  let best: ExactHit = { status: "missing", score: 0, s: -1, e: -1 };
  const T = toks.map((t) => t.t);
  for (const f of p.forms) {
    const n = f.tokens.length;
    const minW = Math.max(1, n - 2);
    const maxW = n + 2;
    for (let w = minW; w <= maxW; w++) {
      const startMin = Math.max(0, fromToken - w + 1);
      for (let s = startMin; s + w <= T.length; s++) {
        const win = T.slice(s, s + w);
        const wc = compact(win);
        if (!wc) continue;
        // cheap length prefilter
        if (Math.abs(wc.length - f.compact.length) > Math.max(3, f.compact.length * 0.35)) continue;
        const sim = ratio(wc, f.compact);
        if (sim < THRESH_MAYBE - 0.1) continue;
        const hit = judgeWindow(p, f, win, wc, sim, s, s + w);
        if (rank(hit) > rank(best) || (rank(hit) === rank(best) && hit.score > best.score)) best = hit;
      }
    }
  }
  return best;
}

function rank(h: ExactHit): number {
  return h.status === "said" ? 2 : h.status === "maybe" ? 1 : 0;
}

function judgeWindow(p: PreparedItem, f: PreparedForm, win: string[], wc: string, sim: number, s: number, e: number): ExactHit {
  const heardNorm = win.join(" ");
  if (p.requiredDigits) {
    const d = digitsOf(win);
    if (!d) {
      // letters only, no number heard at all → not evidence for a code
      return { status: "missing", score: sim, s, e };
    }
    if (d !== p.requiredDigits) {
      const ls = ratio(letters(wc), f.letters);
      if (ls >= 0.8 || sim >= THRESH_MAYBE) {
        return { status: "maybe", score: sim, s, e, heardNorm, reason: "digits differ" };
      }
      return { status: "missing", score: sim, s, e };
    }
    if (sim >= THRESH_SAID) return { status: "said", score: sim, s, e, heardNorm };
    if (sim >= THRESH_MAYBE) return { status: "maybe", score: sim, s, e, heardNorm, reason: "unclear" };
    return { status: "missing", score: sim, s, e };
  }
  if (sim >= THRESH_SAID) return { status: "said", score: sim, s, e, heardNorm };
  if (sim >= THRESH_MAYBE) return { status: "maybe", score: sim, s, e, heardNorm, reason: "unclear" };
  return { status: "missing", score: sim, s, e };
}

/** Turn a hit into coverage, with a verbatim evidence quote from raw words. */
export function hitToCoverage(
  p: PreparedItem,
  hit: ExactHit,
  toks: NToken[],
  rawWords: { w: string; startMs: number; endMs: number }[],
): ItemCoverage {
  if (hit.status === "missing" || hit.s < 0) return { itemId: p.item.id, status: "missing", source: "exact" };
  const rs = toks[hit.s].s;
  const re = toks[hit.e - 1].e;
  const quote = rawWords.slice(rs, re).map((w) => w.w).join(" ");
  const cov: ItemCoverage = {
    itemId: p.item.id,
    status: hit.status,
    evidenceQuote: quote,
    startMs: rawWords[rs]?.startMs,
    endMs: rawWords[re - 1]?.endMs,
    confidence: Math.round(hit.score * 100) / 100,
    source: "exact",
  };
  if (hit.status === "maybe") {
    cov.heard = quote;
    cov.reason =
      hit.reason === "digits differ"
        ? `Heard "${quote}", expected ${p.item.textRequired}`
        : `Heard "${quote}" — not sure it was ${p.item.textRequired}`;
  }
  return cov;
}
