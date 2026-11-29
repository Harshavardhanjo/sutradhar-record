// N2 "What OnCue is listening for" and N3 "I said it": how a creator sees and teaches the way OnCue hears
// them. Pure functions, shared by the checklist page, the take page and `npm run selftest`.
//
// Guards (non-negotiable: never a false "done"):
// - N2: an added spoken form must say the item's digits, digit for digit, in the project's language pack.
//   A code's form must also keep the code's letters ("free fifteen" can't be added for GLOW15).
// - N3: teaching a mishearing changes only LATER takes (the project's confusion table); the take already
//   shot keeps its coverage. Never for codes, prices or links, and never when a number is involved.

import type { ItemCoverage, MustSayItem, Project } from "../types";
import { prepareExactItem, ratio } from "./exact";
import { normalizeText, spokenDigits, type Confusion } from "./normalize";
import { LANG_SHORT, type MatchLang } from "./lang";

const compactOf = (text: string, lang: MatchLang, confusions: Confusion[] = []) =>
  normalizeText(text, confusions, lang)
    .map((t) => t.t)
    .join("")
    .replace(/[^a-z0-9]/g, "");
const lettersOf = (s: string) => s.replace(/[^a-z]/g, "");

// ---------- N2 ----------

export type Listening = {
  /** forms the matcher uses in this language, in the order the creator sees them */
  active: string[];
  /** the item's spoken forms this pack can't use (another language's numbers, wrong digits, too short) */
  unused: string[];
};

/** What OnCue listens for on one line, in the project's language pack. */
export function listeningFor(item: MustSayItem, lang: MatchLang, confusions: Confusion[] = []): Listening {
  if (item.matchMode !== "exact") return { active: item.spokenForms.filter((f) => f.trim()), unused: [] };
  // A form is listened for when it normalises to one the matcher kept ("glow fifteen" and "GLOW15" are both glow15).
  const kept = new Set(prepareExactItem(item, confusions, lang).forms.map((f) => f.compact));
  const used = (f: string) => kept.has(compactOf(f, lang, confusions));
  const all = [...new Set([item.textRequired, ...item.spokenForms, ...item.aliases].filter((f) => f.trim()))];
  return { active: all.filter(used), unused: all.filter((f) => !used(f)) };
}

/** KINDS where every character counts: a form must keep the item's letters, not only its digits. */
const LETTER_STRICT = new Set(["promo_code", "url"]);

/**
 * Can `form` be added as a way to say `item`? Returns null when it can, else the reason (shown to the creator).
 * Exact items: the form must say the same digits (in this language pack), and codes/links must keep their letters.
 */
export function checkSpokenForm(item: MustSayItem, form: string, lang: MatchLang, confusions: Confusion[] = []): string | null {
  const f = form.trim().replace(/\s+/g, " ");
  if (!f) return "Type how you say it.";
  if (f.length > 80) return "Keep it under 80 characters.";
  const known = [item.textRequired, ...item.spokenForms, ...item.aliases].map((x) => x.trim().toLowerCase());
  if (known.includes(f.toLowerCase())) return "OnCue already listens for this.";
  if (item.matchMode !== "exact") return null;
  const p = prepareExactItem(item, confusions, lang);
  const got = spokenDigits(f, lang);
  if (p.requiredDigits && got !== p.requiredDigits) {
    return got
      ? `"${f}" says ${got}, but ${item.textRequired} needs ${p.requiredDigits}. Numbers must match digit for digit.`
      : `"${f}" has no number OnCue can read in ${LANG_SHORT[lang]}. ${item.textRequired} needs ${p.requiredDigits}.`;
  }
  if (!p.requiredDigits && got) return `${item.textRequired} has no number, so a way to say it can't add one.`;
  const c = compactOf(f, lang, confusions);
  if (c.length < 4) return "Too short to match safely.";
  if (p.forms.some((x) => x.compact === c)) return "OnCue already listens for this.";
  if (LETTER_STRICT.has(item.kind)) {
    const want = lettersOf(compactOf(item.textRequired, lang, confusions));
    if (want && ratio(lettersOf(c), want) < 0.75) return `Codes and links must keep their letters: this doesn't sound like ${item.textRequired}.`;
  }
  // A name form must still sound like the name: "glo lab" for GlowLab, not another brand ("glossier").
  if (item.kind === "brand_name" || item.kind === "product_name") {
    const want = compactOf(item.textRequired, lang, confusions);
    if (want && ratio(c, want) < 0.6) return `This doesn't sound like ${item.textRequired}, so it could tick when someone says another name.`;
  }
  return null;
}

// ---------- N3 ----------

export type Teach = { heard: string; canonical: string };

/** Kinds "I said it" never applies to: their digits or every character count. */
const NEVER_TEACH = new Set(["promo_code", "price_offer", "url"]);
const MAX_HEARD_WORDS = 4;

/**
 * On a ? line after a take: the mishearing to teach ("glow lap" → GlowLab), or null when "I said it" doesn't
 * apply (not ?, not a name, a code/price/link, a number involved, nothing to fix, or already taught).
 */
export function teachSuggestion(
  item: MustSayItem,
  cov: ItemCoverage | undefined,
  lang: MatchLang,
  confusions: Confusion[] = [],
  /** the project's other lines: a heard phrase that is (part of) one of their forms is never taught */
  others: MustSayItem[] = [],
): Teach | null {
  if (!cov || cov.status !== "maybe" || cov.source !== "exact") return null;
  if (item.matchMode !== "exact" || NEVER_TEACH.has(item.kind)) return null;
  const heard = (cov.heard ?? cov.evidenceQuote ?? "")
    .split(/\s+/)
    .map((w) => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, ""))
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  if (!heard || heard.split(" ").length > MAX_HEARD_WORDS) return null;
  if (/\d/.test(heard) || spokenDigits(heard, lang) || /\d/.test(item.textRequired) || spokenDigits(item.textRequired, lang)) return null;
  const h = compactOf(heard, lang);
  if (h.length < 4) return null;
  const forms = prepareExactItem(item, [], lang).forms;
  if (forms.some((f) => f.compact === h)) return null; // heard right; the ? has another reason
  // only a near-miss of the name itself, never an unrelated phrase
  if (!forms.some((f) => ratio(h, f.compact) >= 0.6)) return null;
  if (confusions.some((c) => compactOf(c.heard, lang) === h)) return null;
  // the words already say another line: teaching them would rewrite that line's form
  const otherForms = others
    .filter((o) => o.id !== item.id)
    .flatMap((o) => [o.textRequired, ...o.spokenForms, ...o.aliases].filter((f) => f.trim()));
  if (otherForms.some((f) => compactOf(f, lang).includes(h))) return null;
  return { heard, canonical: item.textRequired };
}

/**
 * Confirming "I said it": the project with the mishearing added to its confusion table (and so to the
 * speech-to-text keyterms). Takes are returned untouched: the take already shot never changes.
 */
export function applyTeach(project: Project, t: Teach): Project {
  if (project.confusions.some((c) => c.heard.toLowerCase() === t.heard.toLowerCase())) return project;
  return { ...project, confusions: [...project.confusions, { heard: t.heard, canonical: t.canonical, taught: true }] };
}
