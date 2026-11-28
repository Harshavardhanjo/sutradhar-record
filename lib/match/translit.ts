// Small Devanagari → Latin transliterator (SPEC §5.3 step 2).
// Deliberately simple and lossy: vowel length is dropped (ā→a, ī→i, ū→u),
// word-final inherent "a" is deleted, anusvara becomes n/m. Good enough for
// matching brand names, codes and number words against Latin text. See DECISIONS.md.

const CONS: Record<string, string> = {
  "क": "k", "ख": "kh", "ग": "g", "घ": "gh", "ङ": "n",
  "च": "ch", "छ": "chh", "ज": "j", "झ": "jh", "ञ": "n",
  "ट": "t", "ठ": "th", "ड": "d", "ढ": "dh", "ण": "n",
  "त": "t", "थ": "th", "द": "d", "ध": "dh", "न": "n",
  "प": "p", "फ": "f", "ब": "b", "भ": "bh", "म": "m",
  "य": "y", "र": "r", "ल": "l", "व": "v", "श": "sh", "ष": "sh", "स": "s", "ह": "h",
  "ळ": "l",
};
const NUKTA_CONS: Record<string, string> = {
  "क": "q", "ख": "kh", "ग": "g", "ज": "z", "ड": "r", "ढ": "rh", "फ": "f", "य": "y",
};
const PRECOMPOSED: Record<string, string> = {
  "क़": "q", "ख़": "kh", "ग़": "g", "ज़": "z", "ड़": "r", "ढ़": "rh", "फ़": "f", "य़": "y",
};
const VOWELS: Record<string, string> = {
  "अ": "a", "आ": "a", "इ": "i", "ई": "i", "उ": "u", "ऊ": "u", "ऋ": "ri",
  "ए": "e", "ऐ": "ai", "ओ": "o", "औ": "au", "ऑ": "o", "ऍ": "e",
};
const MATRAS: Record<string, string> = {
  "ा": "a", "ि": "i", "ी": "i", "ु": "u", "ू": "u", "ृ": "ri",
  "े": "e", "ै": "ai", "ो": "o", "ौ": "au", "ॉ": "o", "ॅ": "e",
};
const VIRAMA = "्";
const NUKTA = "़";
const ANUSVARA = "ं";
const CHANDRABINDU = "ँ";
const VISARGA = "ः";
const DIGITS: Record<string, string> = {
  "०": "0", "१": "1", "२": "2", "३": "3", "४": "4", "५": "5", "६": "6", "७": "7", "८": "8", "९": "9",
};

const DEVANAGARI = /[ऀ-ॿ]/;

export function hasDevanagari(s: string): boolean {
  return DEVANAGARI.test(s);
}

/** Transliterate one string; non-Devanagari characters pass through untouched. */
export function transliterate(input: string): string {
  if (!hasDevanagari(input)) return input;
  const chars = Array.from(input.normalize("NFC"));
  let out = "";
  // pendingA: we just emitted a consonant whose inherent "a" is not yet decided.
  let pendingA = false;
  const flushA = (nextIsWordChar: boolean) => {
    if (pendingA && nextIsWordChar) out += "a";
    pendingA = false;
  };
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    const next = chars[i + 1];
    if (PRECOMPOSED[c] || CONS[c]) {
      flushA(true);
      let base = PRECOMPOSED[c] ?? CONS[c];
      if (next === NUKTA) {
        base = NUKTA_CONS[c] ?? base;
        i++;
      }
      out += base;
      pendingA = true;
      continue;
    }
    if (MATRAS[c] !== undefined) {
      pendingA = false;
      out += MATRAS[c];
      continue;
    }
    if (c === VIRAMA) {
      pendingA = false;
      continue;
    }
    if (c === NUKTA) continue;
    if (c === ANUSVARA || c === CHANDRABINDU) {
      flushA(true);
      // m before labials (b, p, m, bh, f), else n
      const nx = next ? (CONS[next] ?? "") : "";
      out += /^(b|p|m|f)/.test(nx) ? "m" : "n";
      continue;
    }
    if (c === VISARGA) {
      flushA(true);
      out += "h";
      continue;
    }
    if (VOWELS[c] !== undefined) {
      flushA(true);
      out += VOWELS[c];
      continue;
    }
    if (DIGITS[c] !== undefined) {
      flushA(false);
      out += DIGITS[c];
      continue;
    }
    if (c === "।" || c === "॥") {
      flushA(false);
      out += ".";
      continue;
    }
    // Any other char (space, Latin, punctuation) ends the word: drop final schwa.
    flushA(false);
    out += c;
  }
  flushA(false);
  return out;
}

// ---------------- Tamil → Latin ("Tanglish" spelling) ----------------
// Readable romanisation for display and matching: inherent "a" unless pulli (்),
// long vowels doubled (ஆ aa, ஈ ee, ஊ oo), ழ → zh. Matching then folds spelling anyway.

const TA_CONS: Record<string, string> = {
  "க": "k", "ங": "ng", "ச": "ch", "ஞ": "nj", "ட": "t", "ண": "n", "த": "th", "ந": "n",
  "ப": "p", "ம": "m", "ய": "y", "ர": "r", "ல": "l", "வ": "v", "ழ": "zh", "ள": "l",
  "ற": "r", "ன": "n", "ஜ": "j", "ஷ": "sh", "ஸ": "s", "ஹ": "h", "ஶ": "sh",
  "": "f", // ஃப (aytham + pa) is how Tamil writes "f" in loanwords: ஃப்ரெஷ் → fresh
};
const TA_VOWELS: Record<string, string> = {
  "அ": "a", "ஆ": "aa", "இ": "i", "ஈ": "ee", "உ": "u", "ஊ": "oo", "எ": "e", "ஏ": "e",
  "ஐ": "ai", "ஒ": "o", "ஓ": "o", "ஔ": "au",
};
const TA_MATRAS: Record<string, string> = {
  "ா": "aa", "ி": "i", "ீ": "ee", "ு": "u", "ூ": "oo", "ெ": "e", "ே": "e", "ை": "ai",
  "ொ": "o", "ோ": "o", "ௌ": "au", "ௗ": "au",
};
const TA_PULLI = "்";
const TA_DIGITS: Record<string, string> = {
  "௦": "0", "௧": "1", "௨": "2", "௩": "3", "௪": "4", "௫": "5", "௬": "6", "௭": "7", "௮": "8", "௯": "9",
};
const TAMIL = /[஀-௿]/;

export function hasTamil(s: string): boolean {
  return TAMIL.test(s);
}

// Tamil voicing, as people actually spell Tanglish: after a nasal (ம்ப → mb, ந்த → nd,
// ங்க → ng, ஞ்ச → nj, ண்ட → nd) and between vowels (வீடியோ → veediyo, சக்கரை → sakkarai).
const VOICED: Record<string, string> = { k: "g", ch: "s", t: "d", th: "dh", p: "b" };
const AFTER_NASAL: Record<string, string> = { k: "g", ch: "j", t: "d", th: "d", p: "b", r: "dr" };

export function transliterateTamil(input: string): string {
  if (!hasTamil(input)) return input;
  const chars = Array.from(input.normalize("NFC").replace(/ஃப/g, ""));
  let out = "";
  let prevPulliCons = ""; // consonant just written with pulli (no vowel)
  for (let i = 0; i < chars.length; i++) {
    const c = chars[i];
    if (TA_CONS[c] !== undefined) {
      let base = TA_CONS[c];
      const prevIsVowel = /[aeiou]$/.test(out) && !prevPulliCons;
      const wordStart = out === "" || /[^a-z]$/i.test(out);
      const geminate = chars[i + 1] === TA_PULLI && chars[i + 2] === c; // க்க, ச்ச, ட்ட… stay hard
      if (c === "ற" && prevPulliCons === "r") base = "tr"; // ற்ற → tr
      else if (prevPulliCons === "ng" && base === "k") base = ""; // ங்க → ng
      else if (prevPulliCons === "nj" && base === "ch") base = ""; // ஞ்ச → nj
      else if (prevPulliCons && /^(m|n|ng|nj)$/.test(prevPulliCons) && AFTER_NASAL[base]) base = AFTER_NASAL[base];
      else if (prevIsVowel && !geminate && VOICED[base]) base = VOICED[base];
      else if (wordStart && c === "ச") base = "s";
      if (c === "ற" && prevPulliCons === "r") out = out.slice(0, -1); // drop the first r of ற்ற
      out += base;
      prevPulliCons = "";
      const next = chars[i + 1];
      if (next === TA_PULLI) {
        i++;
        prevPulliCons = base === "dr" ? "r" : base;
      } else if (next && TA_MATRAS[next] !== undefined) {
        out += TA_MATRAS[next];
        i++;
      } else out += "a";
      continue;
    }
    prevPulliCons = "";
    if (TA_VOWELS[c] !== undefined) {
      out += TA_VOWELS[c];
      continue;
    }
    if (TA_DIGITS[c] !== undefined) {
      out += TA_DIGITS[c];
      continue;
    }
    if (c === "ஃ") {
      out += "h";
      continue;
    }
    if (TA_MATRAS[c] !== undefined || c === TA_PULLI) continue; // stray sign
    out += c;
  }
  return out;
}

/** Any Indic script we know → Latin. Used for display AND matching (Tamil is never shown in Tamil script). */
export function toLatin(s: string): string {
  return transliterate(transliterateTamil(s));
}
