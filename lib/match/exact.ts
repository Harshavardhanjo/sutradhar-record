// SPEC §5.4 exact matching. Deterministic, runs on FINAL segments only.
// "Digits are sacred": a code/price is never ✓ when any digit differs.

import type { ItemCoverage, MustSayItem } from "../types";
import { fold, normalizeText, type Confusion, type NToken } from "./normalize";
import { LEGACY_LANG, langWords, type MatchLang } from "./lang";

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

export type PreparedForm = {
  source: string;
  tokens: string[];
  compact: string;
  letters: string;
  /**
   * A cue word must be near for a ✓, else ? at most.
   * "code": a word + number code ("nimbu twenty" is also a lemon for twenty rupees).
   * "price": a bare price ("one ninety nine") with no "rupees" in it.
   */
  needsCue?: "code" | "price";
};
export type PreparedItem = {
  item: MustSayItem;
  forms: PreparedForm[];
  /** digits that must match exactly; "" when the item has none */
  requiredDigits: string;
  /** cue words of the project's language pack (N1) */
  cues: { code: Set<string>; price: Set<string> };
};

const DIGIT_KINDS = new Set(["promo_code", "price_offer"]);

/** Cue words per language pack (lib/match/lang.ts), folded like the transcript. */
const CUE_CACHE = new Map<MatchLang, { code: Set<string>; price: Set<string> }>();
function cuesFor(lang: MatchLang) {
  let c = CUE_CACHE.get(lang);
  if (!c) {
    const w = langWords(lang);
    c = { code: new Set(w.codeCues.map(fold)), price: new Set(w.priceCues.map(fold)) };
    CUE_CACHE.set(lang, c);
  }
  return c;
}
const CUE_RADIUS = 4;

function hasCue(toks: NToken[], s: number, e: number, cues: Set<string>): boolean {
  for (let k = Math.max(0, s - CUE_RADIUS); k < Math.min(toks.length, e + CUE_RADIUS); k++) if (cues.has(toks[k].t)) return true;
  return false;
}

/** The code was heard as ONE written token ("NIMBU20", "Chai42") or spelled out ("N I M B U 20"): the
 *  speech recogniser already formatted it as a code, so no cue word is needed. */
function heardAsCode(win: NToken[]): boolean {
  for (const t of win) {
    if (/^[a-z]+$/.test(t.t) && t.e - t.s >= 3) return true; // spelled letters
    if (/^[a-z]+$/.test(t.t) && win.some((d) => d !== t && /^[0-9]+$/.test(d.t) && d.s === t.s && d.e === t.e)) return true; // glued
  }
  return false;
}

/** URL parts between "." and "/" ("nimbu fresh . example / creator" → nimbufresh, example, creator). */
function urlParts(toks: string[]): string[] {
  const out: string[] = [];
  let cur = "";
  for (const t of toks) {
    if (t === "." || t === "/") {
      out.push(cur);
      out.push(t);
      cur = "";
    } else cur += t.replace(/[^a-z0-9]/g, "");
  }
  out.push(cur);
  return out;
}

export function prepareExactItem(item: MustSayItem, confusions?: Confusion[], lang: MatchLang = LEGACY_LANG): PreparedItem {
  const sources = [item.textRequired, ...item.spokenForms, ...item.aliases];
  const seen = new Set<string>();
  const forms: PreparedForm[] = [];
  for (const src of sources) {
    const tokens = normalizeText(src, confusions, lang).map((t) => t.t);
    const c = compact(tokens);
    // A bare price ("one ninety nine" → 199) is kept, but only counts next to a price word.
    const barePrice = item.kind === "price_offer" && tokens.length > 0 && tokens.every((t) => /^[0-9]+$/.test(t)) && c.length >= 3;
    // Very short forms ("nimbu") are too easy to hit by accident.
    if ((c.length < 4 && !barePrice) || seen.has(c)) continue;
    seen.add(c);
    forms.push({ source: src, tokens, compact: c, letters: letters(c), needsCue: barePrice ? "price" : undefined });
  }
  let requiredDigits = digitsOf(normalizeText(item.textRequired, confusions, lang).map((t) => t.t));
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
  const out = filtered.length ? filtered : forms;
  if (item.kind === "promo_code" && requiredDigits) for (const f of out) f.needsCue = "code";
  return { item, forms: out, requiredDigits, cues: cuesFor(lang) };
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
        const hit = judgeWindow(p, f, win, wc, sim, s, s + w, toks);
        if (rank(hit) > rank(best) || (rank(hit) === rank(best) && hit.score > best.score)) best = hit;
      }
    }
  }
  return best;
}

function rank(h: ExactHit): number {
  return h.status === "said" ? 2 : h.status === "maybe" ? 1 : 0;
}

function judgeWindow(p: PreparedItem, f: PreparedForm, win: string[], wc: string, sim: number, s: number, e: number, toks: NToken[]): ExactHit {
  const hit = judgeWindowRaw(p, f, win, wc, sim, s, e);
  if (hit.status !== "said") return hit;
  const capped = (reason: string): ExactHit => ({ ...hit, status: "maybe", heardNorm: hit.heardNorm ?? win.join(" "), reason });
  const nt = toks.slice(s, e);
  // S1-4: digits with a pause between them ("nimbu two, zero sugar") are two numbers, not one code
  const digitToks = nt.filter((t) => /^[0-9]+$/.test(t.t));
  if (digitToks.slice(0, -1).some((t) => t.brk)) return capped("digits split");
  // S1-3: every part of a link (domain, path) must match exactly; one letter off is a different page
  if (p.item.kind === "url") {
    const a = urlParts(win);
    const b = urlParts(f.tokens);
    if (a.length !== b.length || a.some((x, k) => x !== b[k])) return capped("link differs");
  }
  // S1-2 / S3-2: a word + number, or a bare number, needs a cue word nearby
  if (f.needsCue === "code" && !heardAsCode(nt) && !hasCue(toks, s, e, p.cues.code)) return capped("no code cue");
  if (f.needsCue === "price" && !hasCue(toks, s, e, p.cues.price)) return capped("no price cue");
  return hit;
}

function judgeWindowRaw(p: PreparedItem, f: PreparedForm, win: string[], wc: string, sim: number, s: number, e: number): ExactHit {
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
    const why: Record<string, string> = {
      "digits differ": `Heard "${quote}", expected ${p.item.textRequired}`,
      "digits split": `Heard "${quote}" with a pause inside the number — say ${p.item.textRequired} in one go`,
      "link differs": `Heard "${quote}" — the link must match ${p.item.textRequired} exactly`,
      "no code cue": `Heard "${quote}" but no "code" nearby — not sure it was the code ${p.item.textRequired}`,
      "no price cue": `Heard "${quote}" but not as a price — not sure it was ${p.item.textRequired}`,
    };
    cov.reason = why[hit.reason ?? ""] ?? `Heard "${quote}" — not sure it was ${p.item.textRequired}`;
  }
  return cov;
}
