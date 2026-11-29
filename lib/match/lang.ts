// N1: one language pack per project. A pack decides which number words, negators and cue words the
// matcher knows, and which language hints speech-to-text gets. Packs never mix: in a Tanglish project a
// Hindi word ("tera" = 13 in Hindi) is just a word, and in a Hinglish project a Tamil word is just a word.
// English is in every pack (all three are spoken with English mixed in).

/** "en" English · "ta" Tanglish (Tamil + English) · "hi" Hinglish (Hindi + English). */
export const MATCH_LANGS = ["en", "ta", "hi"] as const;
export type MatchLang = (typeof MATCH_LANGS)[number];

/** Projects saved before N1 have no language: they were all matched as Tanglish, so they stay Tanglish. */
export const LEGACY_LANG: MatchLang = "ta";

export const LANG_LABEL: Record<MatchLang, string> = {
  en: "English",
  ta: "Tanglish (Tamil + English)",
  hi: "Hinglish (Hindi + English)",
};
export const LANG_SHORT: Record<MatchLang, string> = { en: "English", ta: "Tanglish", hi: "Hinglish" };

export function isMatchLang(x: unknown): x is MatchLang {
  return typeof x === "string" && (MATCH_LANGS as readonly string[]).includes(x);
}

/** The project's pack. A project with no language (saved before N1) stays Tanglish, as it was matched. */
export function projectLang(p: { language?: string } | null | undefined): MatchLang {
  return isMatchLang(p?.language) ? p.language : LEGACY_LANG;
}

/**
 * Default pack from the browser languages (navigator.languages, most preferred first).
 * Tamil → Tanglish, Hindi → Hinglish. Anything else (en-IN, en-US…) → Tanglish, the pre-N1 default, so no
 * existing creator's behaviour changes. A browser set to Tamil AND Hindi gets whichever comes first.
 */
export function defaultLang(browserLangs: readonly string[] | undefined | null): MatchLang {
  for (const l of browserLangs ?? []) {
    const base = l.toLowerCase().split(/[-_]/)[0];
    if (base === "ta") return "ta";
    if (base === "hi") return "hi";
  }
  return LEGACY_LANG;
}

/** Speech-to-text language hint for /api/stt-token (lib/stt/server.ts maps it to Deepgram parameters). */
export function sttHint(lang: MatchLang): "en" | "ta-en" | "hi-en" {
  return lang === "en" ? "en" : lang === "hi" ? "hi-en" : "ta-en";
}

// ---------- word lists per pack ----------

/** Words that flip a claim ("NOT sugar free"). */
const NEG_EN = [
  "not", "no", "never", "nothing", "none", "without", "zero", "isnt", "arent", "wasnt", "werent", "dont", "doesnt", "didnt",
  "wont", "cant", "cannot", "couldnt", "shouldnt", "neither", "nor",
];
const NEG_TA = ["illa", "illai", "ille", "illaye", "kidayathu", "kidaiyathu", "kidayadhu", "kidaiyadhu", "alla", "venam", "vendam"];
const NEG_HI = ["nahi", "nahin", "nai", "mat", "bina"];
/** Negators that come AFTER the words they negate ("sugar free illa", "free nahi hai"). */
const POST_NEG_TA = ["illa", "illai", "ille", "illaye", "kidayathu", "kidaiyathu", "kidayadhu", "kidaiyadhu", "alla"];
const POST_NEG_HI = ["nahi", "nahin", "nai"];

/** Words that say "this is a code". Tamil-script speech after transliteration: கோடு kodu, கூப்பன் kooppan, யூஸ் yoos, அப்ளை ablai. */
const CODE_EN = ["code", "kod", "kode", "coupon", "cupon", "kupon", "promo", "promocode", "couponcode", "use", "apply", "voucher"];
const CODE_TA = ["kodu", "kooppan", "yoos", "ablai"];
const CODE_HI: string[] = [];
/** Words that say "this number is a price". */
const PRICE_EN = ["price", "prices", "only", "rupees", "rupis", "at", "mrp", "just", "offer", "cost", "costs"];
const PRICE_TA = ["vilai"];
const PRICE_HI = ["keemat", "kimat", "daam", "dam"];

/** Spoken symbols and currency words → the token the matcher uses. */
const SYM_EN: Record<string, string> = { dot: ".", daat: ".", slash: "/", forwardslash: "/", rs: "rupees", rupee: "rupees", percentage: "percent", parsent: "percent" };
const SYM_TA: Record<string, string> = { rooba: "rupees", ruba: "rupees", rubai: "rupees", roobai: "rupees" };
const SYM_HI: Record<string, string> = { rupaye: "rupees", rupay: "rupees", rupiya: "rupees", rupaiya: "rupees", rupaiye: "rupees", pratishat: "percent" };

export type LangWords = {
  negators: Set<string>;
  postNegators: Set<string>;
  codeCues: string[];
  priceCues: string[];
  symbols: Record<string, string>;
};

const PACKS: Record<MatchLang, LangWords> = {
  en: { negators: new Set(NEG_EN), postNegators: new Set(), codeCues: CODE_EN, priceCues: PRICE_EN, symbols: SYM_EN },
  ta: {
    negators: new Set([...NEG_EN, ...NEG_TA]),
    postNegators: new Set(POST_NEG_TA),
    codeCues: [...CODE_EN, ...CODE_TA],
    priceCues: [...PRICE_EN, ...PRICE_TA],
    symbols: { ...SYM_EN, ...SYM_TA },
  },
  hi: {
    negators: new Set([...NEG_EN, ...NEG_HI]),
    postNegators: new Set(POST_NEG_HI),
    codeCues: [...CODE_EN, ...CODE_HI],
    priceCues: [...PRICE_EN, ...PRICE_HI],
    symbols: { ...SYM_EN, ...SYM_HI },
  },
};

export function langWords(lang: MatchLang = LEGACY_LANG): LangWords {
  return PACKS[lang] ?? PACKS[LEGACY_LANG];
}

/** defaultLang for this browser; Tanglish on the server or when the browser says nothing. */
export function browserDefaultLang(): MatchLang {
  return typeof navigator === "undefined" ? LEGACY_LANG : defaultLang(navigator.languages?.length ? navigator.languages : [navigator.language]);
}
