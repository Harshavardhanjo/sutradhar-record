// Canonical transcript text and word list. Evidence quotes must be exact substrings
// of transcriptText() after whitespace normalisation (FOUNDATION §8).

import type { TranscriptSegment, Word } from "../types";
import { wsNorm } from "./normalize";
import { contentTokens } from "./segments";
import { ratio } from "./exact";

/** Words for a segment; estimates timings when the provider gave none. */
export function segmentWords(seg: TranscriptSegment): Word[] {
  if (seg.words && seg.words.length) return seg.words.filter((w) => w.w.trim());
  const parts = seg.text.split(/\s+/).filter(Boolean);
  const dur = Math.max(1, seg.endMs - seg.startMs);
  return parts.map((w, i) => ({
    w,
    startMs: Math.round(seg.startMs + (dur * i) / parts.length),
    endMs: Math.round(seg.startMs + (dur * (i + 1)) / parts.length),
  }));
}

export function segmentText(seg: TranscriptSegment): string {
  return segmentWords(seg).map((w) => w.w).join(" ");
}

export function finalWords(segments: TranscriptSegment[]): Word[] {
  return segments.filter((s) => s.isFinal).flatMap(segmentWords);
}

export function transcriptText(segments: TranscriptSegment[]): string {
  return wsNorm(segments.filter((s) => s.isFinal).map(segmentText).join(" "));
}

const WORD_CHAR = /[\p{L}\p{N}\p{M}]/u;

/** Start offsets of `q` in `t` that sit on word boundaries ("ugar free" is not in "sugar free"). */
function boundedHits(q: string, t: string): number[] {
  const out: number[] = [];
  if (!q) return out;
  const edgeL = WORD_CHAR.test(q[0]);
  const edgeR = WORD_CHAR.test(q[q.length - 1]);
  for (let at = t.indexOf(q); at >= 0; at = t.indexOf(q, at + 1)) {
    if (edgeL && at > 0 && WORD_CHAR.test(t[at - 1])) continue;
    const end = at + q.length;
    if (edgeR && end < t.length && WORD_CHAR.test(t[end])) continue;
    out.push(at);
  }
  return out;
}

/** Verbatim check: is `quote` an exact substring of `text` (whitespace-normalised), on word boundaries? */
export function isVerbatim(quote: string | undefined | null, text: string): boolean {
  if (!quote) return false;
  const q = wsNorm(quote);
  return q.length > 0 && boundedHits(q, wsNorm(text)).length > 0;
}

/** Words that flip a claim ("NimbuFresh is NOT sugar free", "guarantee ILLA", "sugar free NAHI hai"). */
export const NEGATORS = new Set([
  "not", "no", "never", "nothing", "none", "without", "zero", "isnt", "arent", "wasnt", "werent", "dont", "doesnt", "didnt",
  "wont", "cant", "cannot", "couldnt", "shouldnt", "neither", "nor",
  "illa", "illai", "ille", "illaye", "kidayathu", "kidaiyathu", "kidayadhu", "kidaiyadhu", "alla", "venam", "vendam",
  "nahi", "nahin", "nai", "mat", "bina",
]);
/** Negators that come AFTER the words they negate in Tamil and Hindi ("sugar free illa", "free nahi hai"). */
const POST_NEGATORS = new Set(["illa", "illai", "ille", "illaye", "kidayathu", "kidaiyathu", "kidayadhu", "kidaiyadhu", "alla", "nahi", "nahin", "nai"]);

/** Lowercase, drop apostrophes and edge punctuation: "Isn't," → "isnt". */
export function bareWord(w: string): string {
  return w.toLowerCase().replace(/[‘’'`]/g, "").replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");
}
const endsClause = (w: string) => /[,.;:!?।]$/.test(w);

/** A negator in the same clause, up to `before` words before or `after` words after [at, end) of `t`. */
function negatedAround(t: string, at: number, end: number, before = 3, after = 2): boolean {
  const prev = t.slice(0, at).split(" ").filter(Boolean);
  if (at > 0 && t[at - 1] !== " ") prev.pop(); // quote started mid-token (after punctuation): that token is the quote's
  for (let k = prev.length - 1, n = 0; k >= 0 && n < before; k--, n++) {
    if (endsClause(prev[k])) break;
    if (NEGATORS.has(bareWord(prev[k]))) return true;
  }
  const q = t.slice(at, end);
  if (endsClause(q)) return false;
  const next = t.slice(end).split(" ").filter(Boolean);
  for (let k = 0; k < Math.min(after, next.length); k++) {
    if (POST_NEGATORS.has(bareWord(next[k]))) return true;
    if (endsClause(next[k])) break;
  }
  return false;
}

/**
 * Negators that flip a claim even when they sit inside a judge's quote. Leaves out words that often state a
 * claim rather than deny one ("zero sugar", "no added sugar", "without preservatives", "nothing artificial",
 * "never sticky", "bina cheeni").
 */
const CLAIM_NEGATORS = new Set([...NEGATORS].filter((w) => !["no", "zero", "without", "none", "nothing", "never", "bina"].includes(w)));

/**
 * Is the item's own wording a negative claim ("sugar free", "sugar-free", "no added sugar", "non-sticky",
 * "fragrance-less")? Only then may "zero/no/without/..." restate it; for a positive claim ("with electrolytes",
 * "contains caffeine") those words deny it, so the full NEGATORS set applies.
 */
function isNegativeClaim(itemText: string): boolean {
  return itemText.split(/[\s-]+/).map(bareWord).some((w) => /^(no|zero|without|never|none|nothing|non|bina|nil)$/.test(w) || /(free|less)$/.test(w));
}

/** Is any word of `words` a negator that the item's own text doesn't have? (for local script ticks) */
export function hasNewNegator(words: string[], itemText: string, negators: Set<string> = NEGATORS): boolean {
  const own = new Set(itemText.split(/\s+/).map(bareWord));
  return words.some((w) => {
    const b = bareWord(w);
    return negators.has(b) && !own.has(b);
  });
}

/** Same word with a different ending: subscribe/subscribing, sponsor/sponsored, description/descriptionla. */
function sameStem(a: string, b: string, min = 4): boolean {
  const n = Math.min(a.length, b.length);
  if (n < min || /^[0-9]+$/.test(a) || /^[0-9]+$/.test(b)) return false;
  let k = 0;
  while (k < n && a[k] === b[k]) k++;
  return k >= Math.max(min, n - 2);
}

/**
 * Consonant skeleton, so an English word written out of Tamil script still meets its English original:
 * "elegtrolaids" (எலெக்ட்ரோலைட்ஸ்) and "electrolytes" → lktrlts; "sakarai" (சக்கரை) and "sugar" → skr;
 * "ling" (லிங்க்) and "link" → lnk.
 */
function skeleton(w: string): string {
  return w
    .replace(/[^a-z]/g, "")
    .replace(/[cqg]/g, "k")
    .replace(/d/g, "t")
    .replace(/b/g, "p")
    .replace(/z/g, "s")
    .replace(/w/g, "v")
    .replace(/h/g, "")
    .replace(/[aeiouy]/g, "")
    .replace(/(.)\1+/g, "$1");
}

export type EvidenceItem = { textRequired: string; spokenForms?: string[]; short?: string };

/**
 * Is `quote` real evidence for `item`? Stronger than isVerbatim (which only proves the characters exist):
 * - verbatim on word boundaries;
 * - at least `minWords` content words (a 1-letter quote like "a" proves nothing);
 * - at least one content word overlaps the item's own words or spoken forms (fuzzy, for misheard words);
 * - at least one occurrence with no negator in the 3 words before it ("is not sugar free" cropped to "sugar free"),
 *   or a Tamil/Hindi negator right after it ("sugar free illa");
 * - no claim-flipping negator inside the quote itself ("is not sugar free", "sugar free illa") unless the
 *   item's own wording has it ("zero sugar"-style words pass only when the item is itself a negative claim). For forbidden items this is the same rule: a negated claim is not an assertion.
 */
export function isEvidence(quote: string | undefined | null, text: string, item: EvidenceItem, minWords = 2): boolean {
  if (!quote) return false;
  const q = wsNorm(quote);
  const t = wsNorm(text);
  const hits = boundedHits(q, t);
  if (!hits.length) return false;
  const qt = contentTokens(q);
  const it = new Set([item.textRequired, ...(item.spokenForms ?? []), item.short ?? ""].flatMap((s) => contentTokens(s)));
  if (qt.length < Math.min(minWords, Math.max(1, it.size))) return false;
  const overlaps = qt.some((w) => it.has(w) || [...it].some((x) => (x.length >= 5 && w.length >= 4 && ratio(w, x) >= 0.84) || sameStem(w, x) || sameStem(skeleton(w), skeleton(x), 3)));
  if (!overlaps) return false;
  const itemText = [item.textRequired, ...(item.spokenForms ?? []), item.short ?? ""].join(" ");
  if (hasNewNegator(q.split(" "), itemText, isNegativeClaim(itemText) ? CLAIM_NEGATORS : NEGATORS)) return false;
  return hits.some((at) => !negatedAround(t, at, at + q.length));
}

/**
 * Map a verified quote to its time span using the word list. `fromWords`: word indexes to search from, in
 * order (the words the judge was given: new words first, then its context); falls back to the first match.
 */
export function locateQuote(quote: string, words: Word[], fromWords: number[] = []): { startMs: number; endMs: number } | null {
  const q = wsNorm(quote);
  // Build text with word char offsets
  let text = "";
  const starts: number[] = [];
  words.forEach((w, i) => {
    if (i > 0) text += " ";
    starts.push(text.length);
    text += w.w;
  });
  const t = wsNorm(text) === text ? text : wsNorm(text);
  const hits = boundedHits(q, t);
  if (!hits.length) return null;
  let at = hits[0];
  for (const fw of fromWords) {
    const from = starts[Math.max(0, fw)];
    if (from === undefined) continue;
    const h = hits.find((x) => x >= from);
    if (h !== undefined) {
      at = h;
      break;
    }
  }
  const end = at + q.length;
  let si = 0;
  let ei = words.length - 1;
  for (let i = 0; i < starts.length; i++) {
    if (starts[i] <= at) si = i;
    if (starts[i] < end) ei = i;
  }
  return { startMs: words[si].startMs, endMs: words[ei].endMs };
}

export function fmtMs(ms: number | undefined): string {
  if (ms === undefined || ms === null || Number.isNaN(ms)) return "--:--";
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
