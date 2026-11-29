// SPEC §5.3 normalisation. The SAME function is applied to transcripts and to
// spoken forms. Output tokens remember which raw words they came from, so every
// match can be mapped back to a verbatim evidence quote and a timestamp.

import { toLatin } from "./translit";
import { LEGACY_LANG, langWords, type MatchLang } from "./lang";

export type NToken = {
  /** normalised token text */
  t: string;
  /** raw word span [s, e) */
  s: number;
  e: number;
  /** the raw word ended with , . ; : ! ? (a spoken pause) */
  brk?: boolean;
};

/** `taught`: added by the creator with "I said it" on a take (N3); also sent to speech-to-text as a keyterm. */
export type Confusion = { heard: string; canonical: string; taught?: boolean };

/**
 * Default ASR confusion table: empty. Brand-specific rows (e.g. "nimbo" → "nimbu") belong to that brand's
 * project (`project.confusions`, editable per project; SPEC §5.3 step 5), never to every brand.
 */
export const DEFAULT_CONFUSIONS: Confusion[] = [];

/** Fold spelling variation: aa→a, ee→i, oo→u, doubled letters → single. Letters only. */
export function fold(w: string): string {
  return w
    .replace(/aa/g, "a")
    .replace(/ee|ii/g, "i")
    .replace(/oo|uu/g, "u")
    .replace(/([a-z])\1+/g, "$1");
}

// ---------- number words ----------

const EN_SMALL: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9,
  ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19,
  twenty: 20, thirty: 30, forty: 40, fourty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
};
const EN_MULT: Record<string, number> = { hundred: 100, thousand: 1000, lakh: 100000, lac: 100000 };

// Hindi 0–99 (+ common variants). Keys are folded at load time.
const HI_LIST: [number, string[]][] = [
  [0, ["shunya", "shoonya", "sunya"]],
  [1, ["ek"]], [2, ["do"]], [3, ["teen", "tin"]], [4, ["chaar", "char", "chār"]],
  [5, ["paanch", "panch", "paach"]], [6, ["chhah", "chhe", "che", "chheh", "chah", "chha"]],
  [7, ["saat", "sat"]], [8, ["aath", "ath", "aat"]], [9, ["nau"]], [10, ["das", "dus"]],
  [11, ["gyarah", "gyaarah", "gyara"]], [12, ["barah", "baarah", "bara"]], [13, ["terah", "tera"]],
  [14, ["chaudah", "chauda", "chodah"]], [15, ["pandrah", "pandra", "pundrah"]], [16, ["solah", "sola"]],
  [17, ["satrah", "satra", "sattrah"]], [18, ["atharah", "athara", "attharah"]], [19, ["unnis", "unis", "unnees"]],
  [20, ["bees", "bis", "bis"]], [21, ["ikkis", "ikkees"]], [22, ["bais", "baees", "baaees"]],
  [23, ["teis", "teyees", "teyis"]], [24, ["chaubis", "chaubees", "chobis"]], [25, ["pachchis", "pachchees", "pachis"]],
  [26, ["chhabbis", "chhabbees", "chabis"]], [27, ["sattais", "sattaees"]], [28, ["atthais", "atthaees", "athais"]],
  [29, ["untis", "untees"]], [30, ["tis", "tees"]], [31, ["ikattis", "iktees", "ikatis"]], [32, ["battis", "battees", "batis"]],
  [33, ["taintis", "taintees", "tetis"]], [34, ["chauntis", "chauntees", "chotis"]], [35, ["paintis", "paintees", "petis"]],
  [36, ["chhattis", "chhattees", "chatis"]], [37, ["saintis", "saintees", "setis"]], [38, ["adtis", "adtees", "artis"]],
  [39, ["untalis", "untaalees"]], [40, ["chalis", "chaalis", "chaalees", "chalees"]], [41, ["iktalis", "iktaalees"]],
  [42, ["bayalis", "bayaalees", "byalis"]], [43, ["taintalis", "taintaalees", "tetalis"]], [44, ["chavalis", "chavaalees", "chawalis"]],
  [45, ["paintalis", "paintaalees", "petalis"]], [46, ["chhiyalis", "chhiyaalees"]], [47, ["saintalis", "saintaalees"]],
  [48, ["adtalis", "adtaalees"]], [49, ["unchas", "unchaas"]], [50, ["pachas", "pachaas"]],
  [51, ["ikyavan", "ikyaavan"]], [52, ["bavan", "baavan"]], [53, ["tirpan", "trepan"]], [54, ["chauvan", "chauvan", "chowan"]],
  [55, ["pachpan"]], [56, ["chhappan", "chappan"]], [57, ["sattavan", "sattaavan"]], [58, ["atthavan", "atthaavan"]],
  [59, ["unsath", "unsaath"]], [60, ["saath"]], [61, ["iksath", "iksaath"]], [62, ["basath", "baasath"]],
  [63, ["tirsath", "tirsaath"]], [64, ["chausath", "chaunsath"]], [65, ["painsath", "painsaath"]], [66, ["chhiyasath", "chhiyaasath"]],
  [67, ["sadsath", "sarsath"]], [68, ["adsath", "arsath"]], [69, ["unhattar"]], [70, ["sattar", "sattar"]],
  [71, ["ikhattar"]], [72, ["bahattar"]], [73, ["tihattar"]], [74, ["chauhattar"]], [75, ["pachhattar", "pachattar"]],
  [76, ["chhihattar"]], [77, ["sathattar", "satattar"]], [78, ["athhattar", "athattar"]], [79, ["unasi", "unaasi"]],
  [80, ["assi", "asi"]], [81, ["ikyasi", "ikyaasi"]], [82, ["bayasi", "bayaasi"]], [83, ["tirasi", "tiraasi"]],
  [84, ["chaurasi", "chauraasi"]], [85, ["pachasi", "pachaasi"]], [86, ["chhiyasi", "chhiyaasi"]], [87, ["satasi", "sataasi"]],
  [88, ["athasi", "athaasi"]], [89, ["navasi", "navaasi", "nawasi"]], [90, ["nabbe", "nabbay", "nabe"]],
  [91, ["ikyanave", "ikyaanave"]], [92, ["banave", "baanave"]], [93, ["tiranave", "tiraanave"]], [94, ["chauranave", "chauraanave"]],
  [95, ["pachanave", "pachaanave"]], [96, ["chhiyanave", "chhiyaanave"]], [97, ["sattanave", "sattaanave"]],
  [98, ["atthanave", "atthaanave"]], [99, ["ninyanve", "ninyaanve", "ninyanave", "ninyaanave", "ninanve"]],
];
// Tamil 0–99 essentials (romanised, common spellings). Tens also have a "-thi" combining form
// (irupathi anju = 25). Hundreds 200–900 are single words.
const TA_LIST: [number, string[]][] = [
  [0, ["poojyam", "suzhiyam", "sunyam"]],
  [1, ["onnu", "ondru", "onru", "oru"]], [2, ["rendu", "irandu", "randu"]], [3, ["moonu", "moondru", "munu", "munru"]],
  [4, ["naalu", "nalu", "naangu", "nangu"]], [5, ["anju", "ainthu", "aindhu", "anji"]], [6, ["aaru"]],
  [7, ["ezhu", "elu", "yezhu"]], [8, ["ettu", "yettu"]], [9, ["ombodhu", "onbathu", "onbadhu", "ompathu", "onpathu"]],
  [10, ["pathu", "paththu", "padhu"]], [11, ["pathinonnu", "padhinonnu", "pathinondru"]], [12, ["pannendu", "panirendu", "pannirandu"]],
  [13, ["pathimoonu", "padhimoonu", "pathimundru"]], [14, ["pathinaalu", "padhinaalu", "pathinangu"]], [15, ["pathinanju", "padhinanju", "pathinainthu"]],
  [16, ["pathinaaru", "padhinaaru"]], [17, ["pathinezhu", "padhinezhu"]], [18, ["pathinettu", "padhinettu"]],
  [19, ["pathombodhu", "patthonpathu", "pathonbathu"]],
  [20, ["irupathu", "irubathu", "irupadhu", "irubadhu", "irupathi", "irubathi"]],
  [30, ["muppathu", "muppadhu", "muppathi"]], [40, ["naarpathu", "naapathu", "narpadhu", "naarpathi"]],
  [50, ["aimbathu", "aimpathu", "ambadhu", "aimbadhu", "aimbathi"]], [60, ["arupathu", "aruvadhu", "arubadhu", "arupathi"]],
  [70, ["ezhupathu", "ezhubadhu", "elupadhu", "ezhupathi"]], [80, ["enbathu", "enpathu", "embadhu", "enbathi"]],
  [90, ["thonnooru", "thonnuru", "thonnuthu", "thonnoothi"]],
];
const TA_HUNDREDS: [number, string[]][] = [
  [100, ["nooru", "nuru", "nootru", "nootri"]], [200, ["irunooru", "irunootru"]], [300, ["munnooru", "munnootru"]],
  [400, ["naanooru", "nanooru"]], [500, ["ainooru", "ainnooru"]], [600, ["arunooru"]], [700, ["ezhunooru"]],
  [800, ["ennooru"]], [900, ["tholaayiram", "tholayiram"]],
];

const HI_MULT_LIST: [number, string[]][] = [
  [100, ["sau"]],
  [1000, ["hazar", "hazaar", "hajar", "hajaar"]],
  [100000, ["lakh", "lac", "laakh"]],
];

function hiKey(w: string): string {
  return fold(w);
}
type Lang = "en" | "hi" | "ta" | "any";

/** Number words of one pack (N1). English is always there (checked first, in numberValue). */
type NumTables = { small: Map<string, number>; smallLang: Map<string, Lang>; mult: Map<string, number>; hundred: Map<string, number> };
function buildTables(lang: MatchLang): NumTables {
  const t: NumTables = { small: new Map(), smallLang: new Map(), mult: new Map(), hundred: new Map() };
  if (lang === "hi") {
    for (const [n, ws] of HI_LIST)
      for (const w of ws)
        if (!t.small.has(hiKey(w))) {
          t.small.set(hiKey(w), n);
          t.smallLang.set(hiKey(w), "hi");
        }
    for (const [n, ws] of HI_MULT_LIST) for (const w of ws) t.mult.set(hiKey(w), n);
  }
  if (lang === "ta") {
    for (const [n, ws] of TA_LIST)
      for (const w of ws) {
        t.small.set(hiKey(w), n);
        t.smallLang.set(hiKey(w), "ta");
      }
    for (const [n, ws] of TA_HUNDREDS) for (const w of ws) t.hundred.set(hiKey(w), n);
    t.hundred.set(hiKey("aayiram"), 1000);
    t.hundred.set(hiKey("ayiram"), 1000);
  }
  return t;
}
const TABLES: Record<MatchLang, NumTables> = { en: buildTables("en"), ta: buildTables("ta"), hi: buildTables("hi") };
// Hindi words that are also everyday English words — never read them as numbers. Checked on the raw
// (unfolded) word, so English "sat" is blocked while Hindi "saat" (7) still counts.
// "paathu"/"paarthu" are Tamil "look" (பாத்து); the number 10 is "pathu" (பத்து), short a.
const NEVER_NUMBER = new Set(["do", "sat", "tin", "char", "so", "no", "oru", "paathu", "paarthu", "parthu"]);
/** Hinglish only: the NEVER_NUMBER words that are Hindi digits, read as numbers right before sau/hazaar/lakh. */
const HI_BEFORE_MULT: Record<string, number> = { do: 2, tin: 3, char: 4, sat: 7 };
/**
 * Number words that are also very common ordinary words (Hindi ek "a/once", tera "your", saath "with",
 * bara "big", das, sola; Tamil onnu "something", aaru "who/river"). They count as numbers only next to
 * another number word of the same language ("ek sau", "irupathi onnu"), never on their own and never
 * glued to an English or digit number ("twenty ek baar" is 20, then "ek baar").
 */
const AMBIGUOUS = new Set(["ek", "tera", "bara", "sola", "saath", "sath", "das", "onnu", "onu", "aaru", "aru", "che", "bees", "tees"].map(hiKey));

type NumVal = { v: number; kind: "unit" | "teen" | "tens" | "compound" | "mult" | "hundreds"; lang: Lang; ambiguous?: boolean };

function numberValue(orig: string, lang: MatchLang): NumVal | null {
  if (orig in EN_SMALL) {
    const v = EN_SMALL[orig];
    return { v, kind: v < 10 ? "unit" : v < 20 ? "teen" : "tens", lang: "en" };
  }
  if (orig === "lakh" || orig === "lac") return { v: 100000, kind: "mult", lang: "any" };
  if (orig in EN_MULT) return { v: EN_MULT[orig], kind: "mult", lang: "en" };
  if (NEVER_NUMBER.has(orig)) return null;
  const k = hiKey(orig);
  const T = TABLES[lang] ?? TABLES[LEGACY_LANG];
  if (T.hundred.has(k)) {
    const v = T.hundred.get(k)!;
    return v === 1000 ? { v, kind: "mult", lang: "ta" } : { v, kind: "hundreds", lang: "ta" };
  }
  if (T.mult.has(k)) return { v: T.mult.get(k)!, kind: "mult", lang: "hi" };
  if (T.small.has(k)) {
    const v = T.small.get(k)!;
    const wl = T.smallLang.get(k) ?? "hi";
    return { v, kind: v < 10 ? "unit" : v < 20 ? "teen" : v % 10 === 0 ? "tens" : "compound", lang: wl, ambiguous: AMBIGUOUS.has(k) };
  }
  return null;
}

// ---------- tokenisation ----------

type Piece = { t: string; s: number; e: number; brk?: boolean };

const URLISH = /^[a-z0-9-]+(\.[a-z0-9-]+)+(\/[a-z0-9._~\-/]*)?$/;

/** Split one raw word (already lowercased + transliterated) into pieces. */
function splitWord(word: string, idx: number): Piece[] {
  const out: Piece[] = [];
  const push = (t: string) => t && out.push({ t, s: idx, e: idx + 1 });
  let w = word.replace(/[‘’'`]/g, "");
  // currency and percent
  w = w.replace(/₹\s*([0-9][0-9,]*)/g, "$1 rupees").replace(/₹/g, " rupees ");
  w = w.replace(/%/g, " percent ");
  w = w.replace(/(\d),(\d)/g, "$1$2");
  for (const part0 of w.split(/\s+/)) {
    const part = part0.replace(/^[^a-z0-9]+|[^a-z0-9/]+$/g, "");
    if (!part) continue;
    const before = out.length;
    // trailing , . ; : ! ? ends a number run ("bees, bees" is not 2020)
    const brk = /[,.;:!?]$/.test(part0);
    const mark = () => {
      if (brk && out.length > before) out[out.length - 1].brk = true;
    };
    if (URLISH.test(part) && /[a-z]/.test(part)) {
      // keep URL structure as separate "." and "/" tokens
      for (const seg of part.split(/([./])/)) if (seg) push(seg);
      mark();
      continue;
    }
    // Spelled with dots: n.i.m.b.u → nimbu
    const cleaned = part.replace(/[^a-z0-9]+/g, " ").trim();
    for (const p of cleaned.split(/\s+/)) {
      // letter/digit boundaries: nimbu20 → nimbu 20
      for (const q of p.split(/(?<=[a-z])(?=[0-9])|(?<=[0-9])(?=[a-z])/)) push(q);
    }
    mark();
  }
  return out;
}

/**
 * Normalise a list of raw words into tokens with raw spans.
 * Steps: lowercase → transliterate → strip punctuation (keep URL . and /) →
 * number words → digits → collapse spelled letters → fold spelling → confusions.
 */
export function normalizeWords(rawWords: string[], confusions: Confusion[] = DEFAULT_CONFUSIONS, lang: MatchLang = LEGACY_LANG): NToken[] {
  // 1–2: lowercase + transliterate, split into pieces
  let pieces: Piece[] = [];
  rawWords.forEach((rw, i) => {
    const w = toLatin(rw).toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "");
    pieces.push(...splitWord(w, i));
  });
  const symbols = langWords(lang).symbols;
  pieces = pieces.map((p) => ({ ...p, t: symbols[p.t] ?? p.t }));

  // 3: numbers (this project's language pack only)
  pieces = mergeNumbers(pieces, lang);

  // 4: collapse runs of ≥3 single letters (n i m b u → nimbu)
  pieces = collapseLetters(pieces);

  // fold spelling variation on letter tokens
  pieces = pieces.map((p) => (/^[a-z]+$/.test(p.t) ? { ...p, t: fold(p.t) } : p));

  // 5: confusion table (phrases, longest first)
  return applyConfusions(pieces, confusions, lang);
}

function mergeNumbers(pieces: Piece[], lang: MatchLang): Piece[] {
  const out: Piece[] = [];
  const nums = resolveNumbers(pieces, lang);
  const tokenNum = (k: number) => nums[k];
  let i = 0;
  while (i < pieces.length) {
    const startVal = tokenNum(i);
    const isMod = pieces[i].t === "double" || pieces[i].t === "triple";
    if (startVal === null && !(isMod && i + 1 < pieces.length && tokenNum(i + 1) !== null)) {
      out.push(pieces[i]);
      i++;
      continue;
    }
    // consume a run
    let str = "";
    let total = 0;
    let part = 0;
    let open = false;
    let last: string | null = null;
    /** language of the number words in this run: "twenty" + "anju" are two numbers, not 25 */
    let runLang: Lang | null = null;
    const s = pieces[i].s;
    let e = pieces[i].e;
    const flush = () => {
      if (open) str += String(total + part);
      total = 0;
      part = 0;
      open = false;
      last = null;
    };
    let stop = false;
    while (i < pieces.length && !stop) {
      const p = pieces[i];
      if ((p.t === "double" || p.t === "triple") && i + 1 < pieces.length) {
        const nv = tokenNum(i + 1);
        if (nv && nv.kind !== "mult" && nv.kind !== "lit" && nv.v < 10) {
          flush();
          str += String(nv.v).repeat(p.t === "double" ? 2 : 3);
          e = pieces[i + 1].e;
          stop = !!pieces[i + 1].brk;
          i += 2;
          continue;
        }
        if (nv && nv.kind === "lit" && nv.lit.length === 1) {
          flush();
          str += nv.lit.repeat(p.t === "double" ? 2 : 3);
          e = pieces[i + 1].e;
          stop = !!pieces[i + 1].brk;
          i += 2;
          continue;
        }
        break;
      }
      // "and"/"aur" inside a number: "one hundred and five"
      if ((p.t === "and" || p.t === "aur") && (last === "hundred" || last === "thousand") && i + 1 < pieces.length && tokenNum(i + 1)) {
        e = p.e;
        i++;
        continue;
      }
      const nv = tokenNum(i);
      if (!nv) break;
      if (nv.kind !== "lit" && nv.lang !== "any") {
        if (runLang && runLang !== nv.lang) break;
        runLang = nv.lang;
      }
      e = p.e;
      i++;
      if (p.brk) stop = true;
      if (nv.kind === "lit") {
        flush();
        str += nv.lit;
        continue;
      }
      if (nv.kind === "mult") {
        if (!open) {
          open = true;
          part = 1;
        }
        if (nv.v === 100) {
          part = (part || 1) * 100;
          last = "hundred";
        } else {
          total += (part || 1) * nv.v;
          part = 0;
          last = "thousand";
        }
        continue;
      }
      if (nv.kind === "hundreds") {
        // Tamil "irunooru" (200) etc.: behaves like "<n> hundred"
        if (open && last === "thousand") {
          part = nv.v;
        } else {
          flush();
          open = true;
          part = nv.v;
        }
        last = "hundred";
        continue;
      }
      const v = nv.v;
      const canAdd =
        open &&
        ((last === "tens" && v >= 1 && v <= 9) ||
          (last === "hundred" && v > 0 && v < 100) ||
          (last === "thousand" && v > 0 && v < 1000));
      if (canAdd) {
        part += v;
        last = nv.kind === "tens" ? "tens" : "done";
        continue;
      }
      flush();
      open = true;
      part = v;
      last = nv.kind === "tens" ? "tens" : "done";
    }
    flush();
    out.push({ t: str, s, e, brk: pieces[i - 1]?.brk });
  }
  return out;
}

type TokNum = NumVal | { lit: string; kind: "lit"; v: number };
function rawNum(p: Piece, lang: MatchLang): TokNum | null {
  if (/^[0-9]+$/.test(p.t)) return { lit: p.t, kind: "lit", v: Number(p.t) };
  return numberValue(p.t, lang);
}

/** Number value of every piece, with ambiguous words (ek, tera, onnu…) kept as words unless a
 *  same-language number word sits right next to them (no break in between). */
function resolveNumbers(pieces: Piece[], lang: MatchLang): (TokNum | null)[] {
  const raw = pieces.map((p) => rawNum(p, lang));
  // Hinglish "do sau" (200), "char hazaar" (4000): a NEVER_NUMBER Hindi number word right before a Hindi
  // multiplier is a number. Otherwise "do sau ninyanve" (299) would read as "do 199".
  if (lang === "hi")
    raw.forEach((n, k) => {
      const v = HI_BEFORE_MULT[pieces[k].t];
      const m = raw[k + 1];
      // English multipliers too ("do hundred ninety nine" = 299): the digit takes the multiplier's language
      // so the run doesn't break between them.
      if (!n && v !== undefined && !pieces[k].brk && m && m.kind === "mult") raw[k] = { v, kind: "unit", lang: m.lang === "en" ? "en" : "hi" };
    });
  // A bare multiplier right after a word that can't be a number ("so sau ninyanve") is not the start of a
  // number: that word may be a misheard digit. Keep the multiplier AND the number words after it as plain
  // words, so neither the multiplier nor the leftover ("ninyanve" = 99) makes up a price on its own.
  // Hinglish only: those misheard digits are Hindi ones. In Tanglish "oru aayiram" (one thousand) is a
  // normal way to say ₹1000, and "oru" is in NEVER_NUMBER only so it never reads as 1 on its own.
  for (let k = 1; lang === "hi" && k < raw.length; k++) {
    const n = raw[k];
    if (!(n && n.kind === "mult" && !pieces[k - 1].brk && !raw[k - 1] && NEVER_NUMBER.has(pieces[k - 1].t))) continue;
    const isWord = (j: number) => !!raw[j] && raw[j]!.kind !== "lit";
    const isAnd = (j: number) => (pieces[j].t === "and" || pieces[j].t === "aur") && j + 1 < raw.length && isWord(j + 1);
    let j = k;
    while (j < raw.length && (isWord(j) || isAnd(j))) {
      raw[j] = null;
      if (pieces[j].brk) break;
      j++;
    }
    k = j;
  }
  return raw.map((n, k) => {
    if (!n || n.kind === "lit" || !n.ambiguous) return n;
    const sameLang = (j: number) => {
      const m = raw[j];
      return !!m && m.kind !== "lit" && (m.lang === n.lang || m.lang === "any");
    };
    const prevOk = k > 0 && !pieces[k - 1].brk && sameLang(k - 1);
    const nextOk = k + 1 < pieces.length && !pieces[k].brk && sameLang(k + 1);
    return prevOk || nextOk ? n : null;
  });
}

function collapseLetters(pieces: Piece[]): Piece[] {
  const out: Piece[] = [];
  let i = 0;
  while (i < pieces.length) {
    let j = i;
    while (j < pieces.length && /^[a-z]$/.test(pieces[j].t)) j++;
    if (j - i >= 3) {
      out.push({ t: pieces.slice(i, j).map((p) => p.t).join(""), s: pieces[i].s, e: pieces[j - 1].e });
      i = j;
    } else {
      out.push(pieces[i]);
      i++;
    }
  }
  return out;
}

type PreparedConfusion = { heard: string[]; canonical: string[] };
/** Per confusion table, per language (a row's words normalise differently in each pack). */
const confusionCache = new WeakMap<Confusion[], Partial<Record<MatchLang, PreparedConfusion[]>>>();

function prepareConfusions(confusions: Confusion[], lang: MatchLang): PreparedConfusion[] {
  const byLang = confusionCache.get(confusions) ?? {};
  const cached = byLang[lang];
  if (cached) return cached;
  const prepared = confusions
    .map((c) => ({
      heard: normalizeWords(c.heard.split(/\s+/), [], lang).map((t) => t.t),
      canonical: normalizeWords(c.canonical.split(/\s+/), [], lang).map((t) => t.t),
    }))
    .filter((c) => c.heard.length > 0)
    .sort((a, b) => b.heard.length - a.heard.length);
  byLang[lang] = prepared;
  confusionCache.set(confusions, byLang);
  return prepared;
}

function applyConfusions(pieces: Piece[], confusions: Confusion[], lang: MatchLang): NToken[] {
  if (!confusions.length) return pieces;
  const table = prepareConfusions(confusions, lang);
  const out: NToken[] = [];
  let i = 0;
  outer: while (i < pieces.length) {
    for (const c of table) {
      const n = c.heard.length;
      if (i + n > pieces.length) continue;
      let ok = true;
      for (let k = 0; k < n; k++) if (pieces[i + k].t !== c.heard[k]) { ok = false; break; }
      if (ok) {
        const s = pieces[i].s;
        const e = pieces[i + n - 1].e;
        for (const t of c.canonical) out.push({ t, s, e });
        i += n;
        continue outer;
      }
    }
    out.push(pieces[i]);
    i++;
  }
  return out;
}

/** Convenience: normalise free text (spoken forms, brief text). */
export function normalizeText(text: string, confusions: Confusion[] = DEFAULT_CONFUSIONS, lang: MatchLang = LEGACY_LANG): NToken[] {
  return normalizeWords(text.split(/\s+/).filter(Boolean), confusions, lang);
}

export function normalizedString(text: string, confusions: Confusion[] = DEFAULT_CONFUSIONS, lang: MatchLang = LEGACY_LANG): string {
  return normalizeText(text, confusions, lang).map((t) => t.t).join(" ");
}

/** Digits a text says, in one language pack ("glow pandrah" → "15" in Hinglish, "" in Tanglish). */
export function spokenDigits(text: string, lang: MatchLang = LEGACY_LANG): string {
  return normalizeText(text, [], lang).map((t) => t.t).filter((t) => /^[0-9]+$/.test(t)).join("");
}

/** Whitespace-only normalisation used for verbatim checks (FOUNDATION §8). */
export function wsNorm(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}
