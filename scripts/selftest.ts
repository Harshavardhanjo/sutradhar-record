// Unit checks for normalisation + exact matcher. Run: npm run selftest
import { normalizedString } from "../lib/match/normalize";
import { toLatin, transliterate } from "../lib/match/translit";
import { CoverageEngine } from "../lib/match/engine";
import { DEMO_ITEMS, DEMO_BRIEF, DEMO_SCRIPT } from "../lib/demo";
import { isVerbatim } from "../lib/match/transcript";
import { parseScript } from "../lib/script/parse";
import { SegmentTracker } from "../lib/match/segments";
import * as framing from "../lib/framing";
import { lightingCheck, soundCheck } from "../lib/shootcheck";
import { Replay } from "../lib/replay";
import { BRAND as NIMBU } from "../lib/samples/brand";
import { REAL } from "../lib/samples/real";
import { newChaiProject } from "../lib/store/local";

let fail = 0;
function eq(a: unknown, b: unknown, label: string) {
  const ok = JSON.stringify(a) === JSON.stringify(b);
  if (!ok) fail++;
  console.log(`${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : `\n     got ${JSON.stringify(a)}\n     exp ${JSON.stringify(b)}`}`);
}

eq(transliterate("नींबू"), "nimbu", "translit नींबू (Devanagari kept, free)");
eq(toLatin("நிம்பு இருபது"), "nimbu irubadhu", "Tamil script → Latin");
eq(toLatin("பண்ணுங்க"), "pannunga", "Tamil ங்க → nga");
eq(toLatin("சக்கரை"), "sakkarai", "Tamil gemination stays hard");
eq(transliterate("बीस"), "bis", "translit बीस");
eq(transliterate("फ्रेश"), "fresh", "translit फ्रेश");
eq(normalizedString("NIMBU20"), "nimbu 20", "code split");
eq(normalizedString("nimbu twenty"), "nimbu 20", "english twenty");
eq(normalizedString("nimbu irupathu"), "nimbu 20", "tamil irupathu");
eq(normalizedString("irupathi anju"), "25", "tamil 25");
eq(normalizedString("nooru"), "100", "tamil nooru");
eq(normalizedString("irunooru aimbathu"), "250", "tamil 250");
eq(normalizedString("rendu aayiram"), "2000", "tamil 2000");
eq(normalizedString("do you use code"), "you use code".replace("you", "do you"), "english do is not a number");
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
eq(normalizedString("நிம்பு இருபது"), "nimbu 20", "tamil-script code");
eq(normalizedString("saath"), "60", "saath=60 (not 7)");
eq(normalizedString("Chai42"), "chai 42", "chai is the drink, not Hindi 6 (was 642)");
eq(normalizedString("chai forty two"), "chai 42", "chai forty two");
{
  const items = newChaiProject().items.filter((i) => i.id === "promo");
  const said = (text: string) => {
    const e = new CoverageEngine({ items });
    e.addFinal({ id: "s", text, startMs: 0, endMs: text.split(" ").length * 400, isFinal: true });
    return e.coverage["promo"]?.status ?? "missing";
  };
  eq(said("this new product called Chai42."), "said", "CHAI42 said as one word (friend's real take)");
  eq(said("use code CHAI 24 for forty two percent off"), "maybe", "CHAI 24 still → ?");
}

function run(text: string) {
  const e = new CoverageEngine({ items: DEMO_ITEMS });
  const words = text.split(/\s+/);
  e.addFinal({ id: "s", text, startMs: 0, endMs: words.length * 400, isFinal: true });
  return e.coverage;
}
eq(run("code nimbu irupathu use pannunga")["promo"].status, "said", "promo via irupathu");
eq(run("code hai nimbu thirty use karo")["promo"].status, "maybe", "nimbu thirty → ?");
eq(run("code hai nimbu 2 0 use karo")["promo"].status, "said", "nimbu 2 0");
eq(run("code hai nimbu 200 use karo")["promo"].status, "maybe", "nimbu 200 → ?");
eq(run("code nimbu irupathu, irupathu percent off")["promo"].status, "said", "comma breaks number run");
eq(run("code nimbu twenty five use karo")["promo"].status, "maybe", "nimbu 25 → ? never ✓");
eq(run("code nimbu double zero")["promo"].status, "maybe", "nimbu 00 → ?");
eq(run("nimbu pani peete hain, bahut fresh lagta hai")["promo"].status, "missing", "no code → ✗");
eq(run("nimbu pani peete hain")["brand"].status, "missing", "nimbu pani ≠ brand");
eq(run("aaj ka sponsor hai Nimbu Fresh doston")["brand"].status, "said", "Nimbu Fresh brand");
eq(run("நிம்பு ஃப்ரெஷ் ரொம்ப நல்லா இருக்கு")["brand"].status, "said", "tamil-script brand");
eq(run("jao nimbufresh dot example slash creator pe")["url"].status, "said", "url said");
eq(run("result guaranteed hai bhai")["no-guarantee"].status, "forbidden", "forbidden guaranteed");
const c = run("code hai nimbu thirty use karo")["promo"];
eq(isVerbatim(c.evidenceQuote, "code hai nimbu thirty use karo"), true, "evidence verbatim");
eq(c.reason, 'Heard "nimbu thirty", expected NIMBU20', "heard message");

for (const it of DEMO_ITEMS) eq(isVerbatim(it.sourceQuote, DEMO_BRIEF), true, `sourceQuote verbatim: ${it.id}`);

// ---- script mode ----
const ps = parseScript(DEMO_SCRIPT);
eq(ps.segments.map((s) => s.title), ["Hook", "Story", "Brand (NimbuFresh)", "CTA", "Outro"], "script headings → segments");
eq(ps.segments.find((s) => s.isIntegration)?.title, "Brand (NimbuFresh)", "brand segment detected");
eq(ps.pointers.filter((p) => p.segmentId === "s2").length, 3, "story bullets → 3 pointers");
eq(parseScript(["Para one about garmi.", "", "Para two about cricket.", "", "Para three sponsor."].join(String.fromCharCode(10))).segments.length, 3, "paragraphs → segments");
eq(
  parseScript(["HOOK:", "- use code FRESH10 at fresh.example/x"].join(String.fromCharCode(10))).pointers.map((p) => p.kind).sort(),
  ["promo_code", "talking_point", "url"].sort(),
  "codes/urls inside pointers",
);
const tr = new SegmentTracker(ps.segments, ps.pointers);
let said = "";
const step = (t: string) => {
  // the app calls update() on every partial; simulate a few partials per phrase
  const words = t.split(" ");
  let id: string | null = null;
  for (let k = 1; k <= 3; k++) {
    const part = words.slice(0, Math.ceil((words.length * k) / 3)).join(" ");
    const txt = `${said} ${part}`;
    id = tr.update(txt, txt.split(/\s+/).length).currentId;
  }
  said += " " + t;
  return id;
};
eq(step("It's 40 degrees outside and I'm heading to cricket practice"), "s1", "tracker: hook");
step("every morning at 6 I do two hours of batting in the nets");
eq(step("last week I felt dizzy because I was dehydrated, my coach said you need salts too"), "s2", "tracker: story");
step("tell me your summer routine in the comments");
eq(step("subscribe because my match day vlog is coming next week"), "s4", "tracker: cta");

// ---- off-script detection ----
{
  const t2 = new SegmentTracker(ps.segments, ps.pointers);
  const on = t2.update("it's 40 degrees outside and I'm heading to cricket practice", 10);
  eq(on.onScript, true, "on script while reading the hook");
  const off = t2.update("yesterday my neighbour bought a new scooter and we went to the beach for ice cream with my cousins", 30);
  eq(off.onScript, false, "off script while improvising about something else");
}

// ---- own-script pointers tick locally (no LLM) ----
{
  const sp = parseScript(DEMO_SCRIPT);
  const e = new CoverageEngine({ items: sp.pointers });
  let t = 0;
  const say = (text: string) => {
    const words = text.split(/\s+/);
    e.addFinal({ id: `x${t}`, text, startMs: t, endMs: t + words.length * 350, isFinal: true });
    t += words.length * 350 + 500;
  };
  say("So every morning at 6 I do two hours of batting in the nets.");
  eq(e.coverage["s2-p1"].status, "said", "script pointer ticks locally");
  eq(e.coverage["s2-p1"].source, "script_match", "…via script_match");
  say("Coach is really strict about batting practice.");
  eq(e.coverage["s2-p3"].status, "missing", "unrelated speech does not tick a pointer");
  say("And last week I actually felt dizzy at practice because I was dehydrated.");
  eq(e.coverage["s2-p2"].status, "said", "pointer said with extra words");
  eq(isVerbatim(e.coverage["s2-p2"].evidenceQuote, e.text), true, "script_match evidence verbatim");
  eq(e.peekPartial("tell me your summer routine").has("s4-p1"), true, "hearing state from interim");
}

// ---- framing coach ----
{
  const { assess, FramingCoach } = framing;
  const ok = { x: 0.38, y: 0.18, w: 0.24, h: 0.32 };
  eq(assess(ok, "handheld"), null, "framing: well framed → no cue");
  eq(assess(null, "handheld")?.issue, "no_face", "framing: no face");
  eq(assess({ x: 0.2, y: 0.05, w: 0.6, h: 0.7 }, "handheld")?.text, "Hold the phone a bit further away", "framing: too close (phone)");
  eq(assess({ x: 0.45, y: 0.3, w: 0.08, h: 0.1 }, "fixed")?.text, "Come a little closer", "framing: too far (laptop)");
  eq(assess({ x: 0.38, y: 0.0, w: 0.24, h: 0.32 }, "handheld")?.issue, "head_cut", "framing: head cut off");
  eq(assess({ x: 0.7, y: 0.2, w: 0.24, h: 0.32 }, "handheld")?.text, "Move the phone to your left", "framing: off to one side (phone)");
  eq(assess({ x: 0.7, y: 0.2, w: 0.24, h: 0.32 }, "fixed")?.text, "Move a little to your right", "framing: off to one side (laptop)");
  const coach = new FramingCoach("handheld");
  const far = { x: 0.45, y: 0.3, w: 0.08, h: 0.1 };
  eq(coach.update(far, 0), null, "framing: no cue before it persists");
  eq(coach.update(far, 900)?.issue, "too_far", "framing: cue after ~0.8 s");
  eq(coach.update(ok, 1000)?.issue, "too_far", "framing: cue holds briefly after fixing");
  eq(coach.update(ok, 1600), null, "framing: cue clears once fixed");
}

// ---- provisional ticks from in-progress speech ----
{
  const e = new CoverageEngine({ items: DEMO_ITEMS });
  e.updatePartial("use code NIMBU20 for twenty percent");
  eq(e.provisional.has("promo"), true, "provisional: code ticks from interim text");
  eq(e.coverage["promo"].status, "missing", "provisional: not saved until the finished text");
  e.addFinal({ id: "f1", text: "use code NIMBU20 for twenty percent off", startMs: 0, endMs: 3000, isFinal: true });
  eq(e.coverage["promo"].status, "said", "provisional: confirmed by the finished text");
  eq(e.provisional.has("promo"), false, "provisional: cleared once confirmed");
  const e2 = new CoverageEngine({ items: DEMO_ITEMS });
  e2.updatePartial("use code nimbu thirty");
  eq(e2.provisional.has("promo"), false, "provisional: wrong digits never tick, even provisionally");
  // AI tick on in-progress words: shown now, confirmed when the quote reaches the finished text
  const e3 = new CoverageEngine({ items: DEMO_ITEMS });
  e3.addFinal({ id: "a", text: "quick break", startMs: 0, endMs: 800, isFinal: true });
  e3.applyJudge(
    { covered: [{ itemId: "sugarfree", evidenceQuote: "it's sugar-free and it has electrolytes for summer heat", confidence: "high" }], forbiddenHits: [], currentBeatId: null },
    e3.text,
    `${e3.text} it's sugar-free and it has electrolytes for summer heat`,
  );
  eq(e3.provisional.has("sugarfree"), true, "provisional: AI tick from interim words shows right away");
  eq(e3.coverage["sugarfree"].status, "missing", "provisional: AI tick not saved yet");
  e3.addFinal({ id: "b", text: "it's sugar-free and it has electrolytes for summer heat", startMs: 900, endMs: 4000, isFinal: true });
  eq(e3.coverage["sugarfree"].status, "said", "provisional: AI tick confirmed by finished text");
  const e4 = new CoverageEngine({ items: DEMO_ITEMS });
  e4.applyJudge({ covered: [{ itemId: "cta", evidenceQuote: "link in the description", confidence: "high" }], forbiddenHits: [], currentBeatId: null }, "", "link in the description");
  e4.addFinal({ id: "c", text: "something else entirely", startMs: 0, endMs: 1000, isFinal: true });
  e4.addFinal({ id: "d", text: "and more words", startMs: 1000, endMs: 2000, isFinal: true });
  eq(e4.provisional.has("cta") || e4.coverage["cta"].status === "said", false, "provisional: dropped if the words never reach the finished text");
}

// --- before-you-start checks (on-device rules) ---
eq(lightingCheck({ face: 140, bg: 120, left: 138, right: 142 }).status, "ok", "light: even light passes");
eq(lightingCheck({ face: 40, bg: 50, left: 40, right: 40 }).text.startsWith("Too dark"), true, "light: too dark");
eq(lightingCheck({ face: 90, bg: 170, left: 90, right: 90 }).text.includes("behind you"), true, "light: backlit");
eq(lightingCheck({ face: 120, bg: 110, left: 70, right: 160 }).text.includes("shadow"), true, "light: one side in shadow");
eq(lightingCheck({ face: 245, bg: 200, left: 245, right: 245 }).text.includes("washing out"), true, "light: blown out");
eq(soundCheck(Array(30).fill(-60)).status, "ok", "sound: quiet room passes");
eq(soundCheck(Array(30).fill(-35)).text.includes("noisy"), true, "sound: noisy room");
eq(soundCheck(Array(30).fill(-90)).text.includes("Can't hear"), true, "sound: dead mic");
eq(soundCheck([-60, -61]).status, "wait", "sound: waits for enough samples");

// --- the brand-deal sample: Story ✓ → Brand take 1 (NIMBU 25) → Brand retake ✓, through the real engine ---
{
  const r = new Replay(NIMBU);
  const [t0, t1, t2] = NIMBU.takes;
  eq(r.at(t0.stop).results[0].missing.length, 0, "sample: story take covers every point");
  const v1 = r.at(t1.stop);
  const promo = v1.results[1].coverage["promo"];
  eq(promo?.status, "maybe", "sample: CHAI 24 is held at ? (digits must match)");
  eq(promo?.heard, "code CHAI 24", "sample: shows what it heard");
  eq(v1.results[1].missing.map((i) => i.id).join(","), "promo", "sample: brand take 1 misses only the code");
  eq(r.at(t2.start + 1).coverage["promo"]?.status ?? "missing", "missing", "sample: the retake starts fresh");
  const end = r.at(NIMBU.total);
  eq(end.phase, "proof", "sample: ends on the shot list");
  eq(end.results[2].missing.length, 0, "sample: the retake lands every brand line");
  eq(r.at(1000).feed.length < end.feed.length, true, "sample: seeking back rebuilds state");
  const { project } = r.toProject();
  eq(project.takes.map((t) => `${t.partId}:${t.keep ? "kept" : "-"}`).join(" "), "s2:kept s3:- s3:kept", "sample: part takes, the right ones kept");
  const brandTake = project.takes[2];
  eq(!!brandTake.brandSpan, true, "sample: the brand take has a brand span");
}

// --- the real-creator sample: three part takes of real, unedited footage + recorded judge answers ---
{
  const r = new Replay(REAL);
  const end = r.at(REAL.total);
  eq(end.results.length, 3, "real sample: three part takes");
  eq(end.results.map((x) => x.missing.map((i) => i.id).join("+") || "ok").join(" "), "ok s2-p4 ok", "real sample: only the London point is missing");
  const judged = REAL.events.filter((e) => e.kind === "judge");
  eq(judged.length > 0, true, "real sample: has recorded judge answers");
  const text = REAL.lines.map((l) => l.text).join(" ");
  eq(judged.every((e) => e.kind === "judge" && e.res.covered.every((c) => isVerbatim(c.evidenceQuote, text))), true, "real sample: every recorded quote is verbatim in her words");
  eq(REAL.takes.every((t, i) => i === 0 || t.start > REAL.takes[i - 1].stop), true, "real sample: takes are in order on the clock");
  eq(r.project.items.filter((i) => i.matchMode === "semantic").every((i) => !!i.short), true, "real sample: every point has a prompter cue");
}

console.log(fail ? `\n${fail} FAILED` : "\nall passed");
process.exit(fail ? 1 : 0);
