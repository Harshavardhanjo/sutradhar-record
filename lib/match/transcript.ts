// Canonical transcript text and word list. Evidence quotes must be exact substrings
// of transcriptText() after whitespace normalisation (FOUNDATION §8).

import type { TranscriptSegment, Word } from "../types";
import { wsNorm } from "./normalize";
import { contentTokens } from "./segments";
import { ratio } from "./exact";
import { toLatin } from "./translit";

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
/**
 * Key for negator lookups. Folds the spellings toLatin and STT give Tamil negators onto the listed ones:
 * doubled vowels ("kidaiyaadhu" → kidaiyadhu, "vendaam" → vendam) and polite/emphatic endings ("illainga",
 * "illeenga", "illaiye" → illa).
 */
export function negKey(w: string): string {
  const b = bareWord(w).replace(/([aeiou])\1+/g, "$1");
  if (/^illa[a-z]{0,4}$/.test(b) || /^ill[ei](nga|ngo|ngal)$/.test(b) || b === "ille") return "illa";
  if (/^kida[iy]{1,2}a?th?u$|^kida[iy]{1,2}a?dh?u$/.test(b)) return "kidayathu";
  return b;
}
const endsClause = (w: string) => /[,.;:!?।]$/.test(w);

/**
 * A negator in the same clause, up to `before` words before, or a Tamil/Hindi negator up to `after` words after
 * [at, end) of `t` ("sugar free bilkul bhi nahi hai", "free trial abhi available nahi").
 */
function negatedAround(t: string, at: number, end: number, before = 3, after = 5): boolean {
  const prev = t.slice(0, at).split(" ").filter(Boolean);
  if (at > 0 && t[at - 1] !== " ") prev.pop(); // quote started mid-token (after punctuation): that token is the quote's
  for (let k = prev.length - 1, n = 0; k >= 0 && n < before; k--, n++) {
    if (endsClause(prev[k])) break;
    if (NEGATORS.has(negKey(prev[k]))) return true;
  }
  const q = t.slice(at, end);
  if (endsClause(q)) return false;
  const next = t.slice(end).split(" ").filter(Boolean);
  for (let k = 0; k < Math.min(after, next.length); k++) {
    if (POST_NEGATORS.has(negKey(next[k]))) return true;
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

const NEG_CLAIM_WORD = /^(no|zero|without|never|none|nothing|non|bina|nil)$/;
/** Solid "-free"/"-less" words that mean "has none of X" (not "wireless", "stainless", "seamless", "flawless"). */
const SOLID_NEG_COMPOUNDS = new Set(["sugarfree", "glutenfree", "sugarless", "fragranceless", "odorless", "odourless", "scentless", "fatless"]);
/**
 * Words before a lone "free" that make it an offer ("get free shipping", "it's free", "100% free"), not
 * "X free" = "has no X" ("sugar free", "gluten free").
 */
const FREE_OFFER_LEADS = new Set(
  ("a an the and or but to of in on for with is are was be it its this that as at by from so you your our " +
    "get gets getting got enjoy enjoys offer offers offering try claim grab avail include includes including " +
    "totally completely absolutely entirely always now all also ship ships deliver delivers delivered shipping delivery " +
    "day days week weeks month months year years trial").split(" "),
);

/**
 * Is the item's own wording a negative claim ("sugar free", "sugar-free", "no added sugar", "non-sticky",
 * "fragrance-less")? Only then may "zero/no/without/..." restate it; for a positive claim ("with electrolytes",
 * "contains caffeine", "free trial", "free shipping", "wireless charging") those words deny it, so the full
 * NEGATORS set applies. Each phrase (textRequired, a spoken form, short) is read on its own. When in doubt this
 * says "positive": that only makes a restatement like "zero sugar" miss a tick, never adds a false ✓.
 */
function isNegativeClaim(phrases: string[]): boolean {
  return phrases.some((phrase) => {
    const toks = phrase.split(/\s+/).filter(Boolean);
    return toks.some((tok, i) => {
      const parts = tok.split("-").map(bareWord).filter(Boolean);
      if (parts.some((w) => NEG_CLAIM_WORD.test(w))) return true;
      const w = bareWord(tok);
      if (SOLID_NEG_COMPOUNDS.has(w)) return true;
      // "sugar-free", "fragrance-less": a hyphen compound with a word before the suffix.
      if (parts.length >= 2 && /^(free|less)$/.test(parts[parts.length - 1])) return true;
      // "sugar free", "gluten free drink": a lone "free" after a content word, never first ("free trial").
      if (w === "free" && i > 0) {
        const prev = bareWord(toks[i - 1].split("-").pop() ?? ""); // "7-day free trial" → day
        return !!prev && !/^[0-9%]+$/.test(prev) && !FREE_OFFER_LEADS.has(prev) && !NEG_CLAIM_WORD.test(prev);
      }
      return false;
    });
  });
}

/** "free"/"less" markers of a negative claim: "free", "sugar-free", "fragrance-less", "sugarfree". */
function isFreeMarker(word: string): boolean {
  const w = bareWord(word);
  return w === "free" || w === "less" || /-(free|less)$/.test(word.toLowerCase().replace(/[^\p{L}\p{N}-]/gu, "")) || SOLID_NEG_COMPOUNDS.has(w);
}

/**
 * The things a negative-claim item says are absent: "sugar" in "sugar free" / "sugar-free" / "sugarless",
 * "added", "sugar" in "no added sugar". A soft negator ("zero", "no") may only point at these.
 */
function absentWords(phrases: string[]): Set<string> {
  const out = new Set<string>();
  const add = (w: string) => contentTokens(w).forEach((x) => out.add(x));
  for (const phrase of phrases) {
    const toks = phrase.split(/\s+/).filter(Boolean);
    toks.forEach((tok, i) => {
      const parts = tok.split("-").map(bareWord).filter(Boolean);
      const w = bareWord(tok);
      if (NEG_CLAIM_WORD.test(parts[0] ?? "")) parts.slice(1).forEach(add);
      if (NEG_CLAIM_WORD.test(w) || NEGATORS.has(negKey(tok))) toks.slice(i + 1, i + 3).forEach((x) => add(bareWord(x)));
      if (parts.length >= 2 && /^(free|less)$/.test(parts[parts.length - 1])) parts.slice(0, -1).forEach(add);
      if (SOLID_NEG_COMPOUNDS.has(w)) add(w.replace(/(free|less)$/, ""));
      if (w === "free" && i > 0) add(bareWord(toks[i - 1]));
    });
  }
  return out;
}

/**
 * For a negative-claim item: does a soft negator in the quote (one the item's own text lacks) deny the claim
 * instead of restating it? It does unless its head word (first content word after any modifier like "added") is
 * one of the absent things and is not followed by the claim's own "free"/"less" marker: "no sugar free version",
 * "no longer sugar free", "no way it's sugar free" and, for a mixed item, "no electrolytes" all deny ("sugar free but no electrolytes" for "sugar free with electrolytes").
 */
function softNegatorDenies(quoteWords: string[], phrases: string[]): boolean {
  const own = new Set(phrases.join(" ").split(/\s+/).map(negKey));
  const absent = absentWords(phrases);
  const isAbsent = (w: string) => contentTokens(bareWord(w)).some((x) => [...absent].some((y) => y === x || sameStem(x, y)));
  return quoteWords.some((qw, k) => {
    const b = negKey(qw);
    if (!NEGATORS.has(b) || CLAIM_NEGATORS.has(b) || own.has(b)) return false;
    // Allow-list: the negator's head must be an absent thing ("zero sugar", "no added sugar" → sugar). Anything
    // else denies: "no longer sugar free", "no way it's sugar free", "never claimed", "no sugar free version".
    const after = quoteWords.slice(k + 1, k + 5);
    const h = negHead(after);
    if (h < 0) return false;
    if (isFreeMarker(after[h]) || (h + 1 < after.length && !endsClause(after[h]) && isFreeMarker(after[h + 1]))) return true;
    return !isAbsent(after[h]);
  });
}

/** Modifiers between a negator and its noun: "no ADDED sugar", "zero ARTIFICIAL colours". */
const NEG_MODIFIERS = new Set(["added", "artificial", "extra", "refined", "any", "real", "harmful", "hidden", "synthetic", "harsh"]);
/** Index in `after` of a negator's head: the first content word (or free/less marker), skipping modifiers, same clause. */
function negHead(after: string[]): number {
  for (let i = 0; i < after.length; i++) {
    const w = after[i];
    if (isFreeMarker(w)) return i;
    const ct = contentTokens(bareWord(w));
    if (ct.length && !NEG_MODIFIERS.has(bareWord(w))) return i;
    if (endsClause(w)) return -1;
  }
  return -1;
}

/** Fillers between an absent thing and a Tamil/Hindi negator after it: "sakkarai konjam kooda illa", "cheeni bilkul bhi nahi". */
const POST_FILLERS = new Set(["konjam", "kooda", "kuda", "koda", "bilkul", "bhi", "kuch", "at", "all", "ellam", "onnum", "ethuvum", "hi", "toh"]);

/**
 * For a negative-claim item: is quote word `k` a Tamil/Hindi negator AFTER one of the absent things, so it states
 * the claim ("sugar illa", "sakkarai konjam kooda illa", "cheeni nahi" = there's no sugar)? Not when the claim's
 * own "free"/"less" marker comes first: "sugar free illa" = not sugar free. Romanised Tamil sugar ("sakkarai")
 * meets "sugar" by consonant skeleton, here only.
 */
function postStatesAbsence(qw: string[], k: number, phrases: string[]): boolean {
  if (!POST_NEGATORS.has(negKey(qw[k]))) return false;
  const absent = [...absentWords(phrases)];
  for (let j = k - 1, n = 0; j >= 0 && n < 4; j--, n++) {
    const w = qw[j];
    if (endsClause(w)) return false;
    if (isFreeMarker(w)) return false;
    if (POST_FILLERS.has(bareWord(w))) continue;
    return contentTokens(bareWord(w)).some((x) =>
      absent.some((y) => y === x || sameStem(x, y) || (skeleton(x).length >= 3 && skeleton(x) === skeleton(y))),
    );
  }
  return false;
}

/**
 * Does the quote itself say the item's thing is absent? A negator whose head (first content word after any modifier
 * like "added", same clause) is an absent thing ("zero sugar", "no added sugar", "not sticky"), a compound on one
 * ("sugar-free", "sugarless"), or a lone "free"/"less" right after one ("sugar free"; not "gluten, free from ...",
 * not "sugar but free delivery").
 */
function statesAbsence(qw: string[], phrases: string[], reach = 0): boolean {
  const absent = absentWords(phrases);
  const isAbsent = (w: string) => contentTokens(bareWord(w)).some((x) => [...absent].some((y) => y === x || sameStem(x, y)));
  return qw.some((w, k) => {
    const b = bareWord(w);
    if (NEGATORS.has(negKey(w))) {
      const after = qw.slice(k + 1, k + 5);
      const h = negHead(after);
      if (h >= 0 && !isFreeMarker(after[h]) && isAbsent(after[h])) return true;
      // `reach` (the creator's own talking points only): the absent thing may come a few words on, in the same
      // clause: "not AN ENTIRE script", "not GOING TO GIVE YOU an entire script" for "points, not a script".
      // Brand lines keep reach 0: "no added sugar" must be restated right there.
      for (const x of qw.slice(k + 1, k + 1 + reach)) {
        if (isAbsent(x)) return true;
        if (endsClause(x)) break;
      }
      return false;
    }
    const parts = w.toLowerCase().split("-").map(bareWord).filter(Boolean);
    if (parts.length >= 2 && /^(free|less)$/.test(parts[parts.length - 1])) return parts.slice(0, -1).some(isAbsent);
    if (SOLID_NEG_COMPOUNDS.has(b)) return isAbsent(b.replace(/(free|less)$/, ""));
    if (/^(free|less)$/.test(b)) return k > 0 && !endsClause(qw[k - 1]) && isAbsent(qw[k - 1]);
    return false;
  });
}

/** The words of `prev` (words before a span) back to the start of its clause, at most `max`. */
export function clauseBefore(prev: string[], max = 6): string[] {
  const out: string[] = [];
  for (let k = prev.length - 1; k >= 0 && out.length < max; k--) {
    if (endsClause(prev[k])) break;
    out.unshift(prev[k]);
  }
  return out;
}

/** A Tamil/Hindi negator in the same clause within `max` words after a span ("sugar free nahi hai"). */
export function postNegated(after: string[], max = 5): boolean {
  for (let k = 0; k < Math.min(max, after.length); k++) {
    if (POST_NEGATORS.has(negKey(after[k]))) return true;
    if (endsClause(after[k])) break;
  }
  return false;
}

/**
 * Should a local (no-LLM) script tick be held back? `near`: the matched words plus a few before them; `after`:
 * the words that follow. Held when a new negator flips the line ("NimbuFresh is NOT sugar free"), a Hindi/Tamil
 * negator follows it ("sugar free nahi hai"), or the line's own negator was dropped ("No added sugar" said as
 * "has added sugar": content words alone match).
 */
export function localTickBlocked(near: string[], after: string[], itemText: string): boolean {
  if (hasNewNegator(near, itemText) || postNegated(after)) return true;
  const ownNeg = itemText.split(/\s+/).some((w) => NEGATORS.has(negKey(w)));
  return ownNeg && !near.some((w) => NEGATORS.has(negKey(w)));
}

/** Is any word of `words` a negator that the item's own text doesn't have? (for local script ticks) */
export function hasNewNegator(words: string[], itemText: string, negators: Set<string> = NEGATORS): boolean {
  const own = new Set(itemText.split(/\s+/).map((w) => negFamily(negKey(w))));
  return words.some((w) => {
    const b = negKey(w);
    return negators.has(b) && !own.has(negFamily(b));
  });
}

/** English "not" in all its forms, so "water is not enough" restates a line's own "water alone isn't enough". */
const NOT_FAMILY = new Set(["not", "isnt", "arent", "wasnt", "werent", "dont", "doesnt", "didnt", "wont", "cant", "cannot", "couldnt", "shouldnt"]);
const negFamily = (b: string) => (NOT_FAMILY.has(b) ? "not" : b);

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

/** Content words a loose (own-point, in-context) quote needs: enough to carry an idea, not a stray phrase. */
export const LOOSE_MIN_WORDS = 3;
/** Own talking points: how many words after a "not" the negated thing may come ("not going to give you an entire script"). */
export const LOOSE_NEG_REACH = 8;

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
export function isEvidence(quote: string | undefined | null, text: string, item: EvidenceItem, minWords = 2, loose = false): boolean {
  return evidenceCheck(quote, text, item, minWords, loose) === "ok";
}

/**
 * The quote is verbatim, long enough and about the item, and failed only a negation rule. That can be a
 * real denial ("is not sugar free") or an idiom ("don't forget to check the link", "no joke", "bhoolna nahi"),
 * so the caller shows ? with what was heard instead of ✗: unsure, never ✓.
 */
export function negatedEvidence(quote: string | undefined | null, text: string, item: EvidenceItem, minWords = 2, loose = false): boolean {
  return evidenceCheck(quote, text, item, minWords, loose) === "negated";
}

/**
 * `loose`: the creator's OWN talking point, judged "high" by the AI. A point made in context ("that's why I
 * stopped", "this one feature") shares no word with the point's text, so the word-overlap rule is waived; the
 * quote must still be verbatim, at least LOOSE_MIN_WORDS content words, and not negated. Never for brand lines.
 */
function evidenceCheck(quote: string | undefined | null, text: string, item: EvidenceItem, minWords: number, loose = false): "ok" | "negated" | "no" {
  if (!quote) return "no";
  const q = wsNorm(quote);
  const t = wsNorm(text);
  const hits = boundedHits(q, t);
  if (!hits.length) return "no";
  const qt = contentTokens(q);
  const it = new Set([item.textRequired, ...(item.spokenForms ?? []), item.short ?? ""].flatMap((s) => contentTokens(s)));
  const need = Math.min(minWords, Math.max(1, it.size));
  if (qt.length < need) {
    // For an "X-free" claim the negator is part of the evidence: "no gluten" (for "gluten-free") is two words,
    // though only "gluten" is a content word. Counts one extra word, and only when the quote states the absence.
    const ph = [item.textRequired, ...(item.spokenForms ?? []), item.short ?? ""];
    const lw = q.split(" ").map((w) => toLatin(w));
    const absence = isNegativeClaim(ph) && (statesAbsence(lw, ph) || lw.some((_, k) => postStatesAbsence(lw, k, ph)));
    if (!(absence && qt.length + 1 >= need)) return "no";
  }
  const overlaps = qt.some((w) => it.has(w) || [...it].some((x) => (x.length >= 5 && w.length >= 4 && ratio(w, x) >= 0.84) || sameStem(w, x) || sameStem(skeleton(w), skeleton(x), 3)));
  if (!overlaps && !(loose && qt.length >= LOOSE_MIN_WORDS)) return "no";
  const phrases = [item.textRequired, ...(item.spokenForms ?? []), item.short ?? ""];
  const itemText = phrases.join(" ");
  const negativeClaim = isNegativeClaim(phrases);
  // Negators are read in Latin script: "சக்கரை கொஞ்சம் கூட இல்ல" → "sakkarai konjam kooda illa".
  const qw = q.split(" ").map((w) => toLatin(w));
  // "sugar illa" (there's no sugar) states a sugar-free claim; that negator isn't a denial.
  const postAbsent = negativeClaim ? new Set(qw.flatMap((_, k) => (postStatesAbsence(qw, k, phrases) ? [k] : []))) : new Set<number>();
  const denying = qw.filter((_, k) => !postAbsent.has(k));
  if (hasNewNegator(denying, itemText, negativeClaim ? CLAIM_NEGATORS : NEGATORS)) return "negated";
  if (negativeClaim && softNegatorDenies(qw, phrases)) return "negated";
  // A negative claim ("no added sugar", "not sticky", "gluten-free") needs its absence in the quote: "added sugar"
  // alone states the opposite. A "free" after a clause break ("gluten, free from preservatives") doesn't count.
  const ownNeg = itemText.split(/\s+/).some((w) => NEGATORS.has(negKey(w)));
  if ((negativeClaim || ownNeg) && !postAbsent.size && !statesAbsence(qw, phrases, loose ? LOOSE_NEG_REACH : 0)) return "negated";
  return hits.some((at) => !negatedAround(t, at, at + q.length)) ? "ok" : "negated";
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
