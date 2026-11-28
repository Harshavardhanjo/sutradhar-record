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
