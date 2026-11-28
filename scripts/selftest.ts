// Unit checks for normalisation + exact matcher. Run: npm run selftest
import { normalizedString } from "../lib/match/normalize";
import { transliterate } from "../lib/match/translit";
import { CoverageEngine } from "../lib/match/engine";
import { DEMO_ITEMS, DEMO_BRIEF } from "../lib/demo";
import { isVerbatim } from "../lib/match/transcript";

let fail = 0;
function eq(a: unknown, b: unknown, label: string) {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got ${JSON.stringify(a)}\n     exp ${JSON.stringify(b)}`}`);
}

eq(transliterate("नींबू"), "nimbu", "translit नींबू");
eq(transliterate("बीस"), "bis", "translit बीस");
eq(transliterate("फ्रेश"), "fresh", "translit फ्रेश");
eq(normalizedString("NIMBU20"), "nimbu 20", "code split");
eq(normalizedString("nimbu twenty"), "nimbu 20", "english twenty");
eq(normalizedString("nimbu bees"), "nimbu 20", "hindi bees");
eq(normalizedString("Nimboo two zero"), "nimbu 20", "two zero + fold");
eq(normalizedString("N I M B U 20"), "nimbu 20", "spelled letters");
eq(normalizedString("double zero seven"), "007", "double zero");
eq(normalizedString("one ninety nine"), "199", "one ninety nine");
eq(normalizedString("ek sau ninyanve rupaye"), "199 rupis", "ek sau ninyanve");
eq(normalizedString("₹199"), "199 rupis", "rupee sign");
eq(normalizedString("20% off"), "20 percent of", "percent");
eq(normalizedString("nineteen ninety nine"), "1999", "1999");
eq(normalizedString("two thousand twenty five"), "2025", "2025");
eq(normalizedString("nimbufresh.example/creator"), "nimbufresh . example / creator", "url");
eq(normalizedString("nimbufresh dot example slash creator"), "nimbufresh . example / creator", "spoken url");
eq(normalizedString("निम्बू बीस"), "nimbu 20", "devanagari code");
eq(normalizedString("saath"), "60", "saath=60 (not 7)");
eq(normalizedString("saat"), "7", "saat=7");

function run(text: string) {
  const e = new CoverageEngine({ items: DEMO_ITEMS });
  const words = text.split(/\s+/);
  e.addFinal({ id: "s", text, startMs: 0, endMs: words.length * 400, isFinal: true });
  return e.coverage;
}
eq(run("code hai nimbu bees, use karo")["promo"].status, "said", "promo via bees");
eq(run("code hai nimbu thirty use karo")["promo"].status, "maybe", "nimbu thirty → ?");
eq(run("code hai nimbu 2 0 use karo")["promo"].status, "said", "nimbu 2 0");
eq(run("code hai nimbu 200 use karo")["promo"].status, "maybe", "nimbu 200 → ?");
eq(run("code hai nimbu bees, bees percent off")["promo"].status, "said", "comma breaks number run");
eq(run("code nimbu twenty five use karo")["promo"].status, "maybe", "nimbu 25 → ? never ✓");
eq(run("code nimbu double zero")["promo"].status, "maybe", "nimbu 00 → ?");
eq(run("nimbu pani peete hain, bahut fresh lagta hai")["promo"].status, "missing", "no code → ✗");
eq(run("nimbu pani peete hain")["brand"].status, "missing", "nimbu pani ≠ brand");
eq(run("aaj ka sponsor hai Nimbu Fresh doston")["brand"].status, "said", "Nimbu Fresh brand");
eq(run("नींबू फ्रेश बहुत अच्छा है")["brand"].status, "said", "devanagari brand");
eq(run("jao nimbufresh dot example slash creator pe")["url"].status, "said", "url said");
eq(run("result guaranteed hai bhai")["no-guarantee"].status, "forbidden", "forbidden guaranteed");
const c = run("code hai nimbu thirty use karo")["promo"];
eq(isVerbatim(c.evidenceQuote, "code hai nimbu thirty use karo"), true, "evidence verbatim");
eq(c.reason, 'Heard "nimbu thirty", expected NIMBU20', "heard message");

for (const it of DEMO_ITEMS) eq(isVerbatim(it.sourceQuote, DEMO_BRIEF), true, `sourceQuote verbatim: ${it.id}`);

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
