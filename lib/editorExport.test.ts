// Golden-string tests for the per-part editor export and kept-take choice (N4). No network, no DOM.
// Run: npx tsx lib/editorExport.test.ts (also run by `npm run selftest`).
import assert from "node:assert/strict";
import type { MustSayItem, Project, Take } from "./types";
import { framesToTc, msToFrames, partEditorFiles, partMarkers, premiereXml, resolveEdl, tcToFrames } from "./editorExport";
import { keepTake, keptTake, partTakes } from "./takes";

const item = (o: Partial<MustSayItem> & Pick<MustSayItem, "id" | "textRequired" | "matchMode">): MustSayItem => ({
  kind: "talking_point",
  spokenForms: [],
  aliases: [],
  required: true,
  sourceQuote: o.textRequired,
  ...o,
});
const take = (o: Partial<Take> & Pick<Take, "id" | "idx">): Take => ({ projectId: "p1", startedAt: "2026-11-29T10:00:00.000Z", segments: [], coverage: {}, ...o });

// Meera's GlowLab shoot: part 2 is the brand part. Take 1 missed the code; take 2 said it, with a pickup for the price.
const P: Project = {
  id: "p1",
  title: "GlowLab review",
  createdAt: "2026-11-29T09:00:00.000Z",
  items: [
    item({ id: "hook", textRequired: "My skin was a mess last winter", matchMode: "semantic", segmentId: "b1", short: "Winter skin" }),
    item({ id: "code", kind: "promo_code", textRequired: "Use code GLOW15", matchMode: "exact", segmentId: "b2", short: "Code" }),
    item({ id: "price", kind: "price_offer", textRequired: "₹499", matchMode: "exact", segmentId: "b2" }),
    item({ id: "spf", textRequired: "Has SPF 30", matchMode: "semantic", segmentId: "b2", short: "SPF | 30" }),
    item({ id: "label", kind: "disclosure", textRequired: "Paid partnership label", matchMode: "semantic", segmentId: "b2", nonSpoken: true }),
    item({ id: "no-cure", kind: "forbidden_claim", textRequired: "cures acne", matchMode: "forbidden" }),
  ],
  beats: [
    { id: "b1", title: "Hook", cue: "winter skin" },
    { id: "b2", title: "GlowLab & me", cue: "the serum", isIntegration: true },
  ],
  takes: [
    take({ id: "t1", idx: 1, partId: "b2", durationMs: 30_000, keep: true, coverage: { code: { itemId: "code", status: "maybe", heard: "glow fifty", startMs: 4_000, endMs: 5_000 } } }),
    take({
      id: "t2",
      idx: 2,
      partId: "b2",
      durationMs: 42_500,
      brandSpan: { startMs: 2_000, endMs: 30_000 },
      coverage: {
        code: { itemId: "code", status: "said", evidenceQuote: "use code glow fifteen", startMs: 6_500, endMs: 8_000 },
        spf: { itemId: "spf", status: "maybe", heard: "s p f thirty", reason: "Judge unsure", startMs: 20_033, endMs: 21_000 },
        "no-cure": { itemId: "no-cure", status: "forbidden", evidenceQuote: "it cures acne", startMs: 25_000, endMs: 26_000 },
      },
    }),
    take({ id: "t2p1", idx: 1, parentTakeId: "t2", coverage: { price: { itemId: "price", status: "said", evidenceQuote: "just 499 rupees", startMs: 1_000, endMs: 2_000 } } }),
    take({ id: "t3", idx: 1, partId: "b1", durationMs: 10_000, keep: true }),
  ],
  confusions: [],
} as unknown as Project;

// ---- timecode ----
assert.equal(msToFrames(1000), 30);
assert.equal(msToFrames(20_033), 601, "rounds to the nearest frame");
assert.equal(framesToTc(0), "00:00:00:00");
assert.equal(framesToTc(108_000 + 601), "01:00:20:01");
assert.equal(framesToTc(25 * 61, 25), "00:01:01:00", "25 fps");
assert.equal(tcToFrames("01:00:00:00"), 108_000);
assert.equal(tcToFrames(framesToTc(123_456)), 123_456, "round trip");
assert.throws(() => tcToFrames("1:00"));

// ---- keep this take ----
assert.equal(keptTake(P, "b2")?.id, "t1");
const P2 = keepTake(P, "t2");
assert.equal(keptTake(P2, "b2")?.id, "t2", "picked take is kept");
assert.deepEqual(partTakes(P2, "b2").map((t) => [t.id, !!t.keep]), [["t1", false], ["t2", true]], "only one kept take per part");
assert.equal(keptTake(P2, "b1")?.id, "t3", "other parts untouched");
assert.equal(P2.takes.find((t) => t.id === "t2p1")?.keep, undefined, "pickups untouched");
assert.equal(keepTake(P, "t2p1"), P, "a pickup can't be kept");
assert.equal(keepTake(P, "nope"), P, "unknown id: no change");
assert.equal(P.takes.find((t) => t.id === "t1")?.keep, true, "keepTake doesn't mutate");

// ---- markers ----
const t2 = P2.takes.find((t) => t.id === "t2")!;
assert.deepEqual(partMarkers(P2, t2), [
  { atMs: 0, durMs: 0, name: "PART 2: GlowLab & me", note: "take 2 (kept) · in pickup clip: ₹499 · 1 pickup clip recorded separately", color: "blue" },
  { atMs: 2000, durMs: 28000, name: "BRAND SECTION", note: "Keep the disclosure label on screen for this whole span (videos 2+ min).", color: "purple" },
  { atMs: 6500, durMs: 1500, name: "SAID: Use code GLOW15", note: '"use code glow fifteen"', color: "green" },
  { atMs: 20033, durMs: 967, name: "CHECK: SPF | 30", note: '"s p f thirty" · Judge unsure', color: "yellow" },
  { atMs: 25000, durMs: 1000, name: "CUT: cures acne", note: '"it cures acne" · A ruled-out line was spoken. Cut it.', color: "red" },
]);
// take 1: a ? code never becomes SAID; required lines never heard are listed, not timed
const t1 = P.takes.find((t) => t.id === "t1")!;
assert.deepEqual(
  partMarkers(P, t1).map((m) => `${m.atMs} ${m.name} | ${m.note}`),
  ["0 PART 2: GlowLab & me | take 1 (kept) · missing: ₹499; SPF | 30", '4000 CHECK: Use code GLOW15 | "glow fifty" · Not sure this was said. Listen before you cut.'],
);

// ---- golden files ----
const [edl, prx] = partEditorFiles(P2, t2);
assert.equal(edl.name, "02-glowlab-me-take2-resolve-markers.edl");
assert.equal(prx.name, "02-glowlab-me-take2-premiere-markers.xml");
const EDL_GOLDEN = [
  "TITLE: GlowLab review - part 2 GlowLab & me - take 2",
  "FCM: NON-DROP FRAME",
  "",
  "001  001      V     C        01:00:00:00 01:00:00:01 01:00:00:00 01:00:00:01  ",
  " |C:ResolveColorBlue |M:PART 2: GlowLab & me — take 2 (kept) · in pickup clip: ₹499 · 1 pickup clip recorded separately |D:1",
  "",
  "002  001      V     C        01:00:02:00 01:00:02:01 01:00:02:00 01:00:02:01  ",
  " |C:ResolveColorPurple |M:BRAND SECTION — Keep the disclosure label on screen for this whole span (videos 2+ min). |D:840",
  "",
  "003  001      V     C        01:00:06:15 01:00:06:16 01:00:06:15 01:00:06:16  ",
  ' |C:ResolveColorGreen |M:SAID: Use code GLOW15 — "use code glow fifteen" |D:45',
  "",
  "004  001      V     C        01:00:20:01 01:00:20:02 01:00:20:01 01:00:20:02  ",
  ' |C:ResolveColorYellow |M:CHECK: SPF 30 — "s p f thirty" · Judge unsure |D:29',
  "",
  "005  001      V     C        01:00:25:00 01:00:25:01 01:00:25:00 01:00:25:01  ",
  ' |C:ResolveColorRed |M:CUT: cures acne — "it cures acne" · A ruled-out line was spoken. Cut it. |D:30',
  "",
].join("\r\n");
assert.equal(edl.content, EDL_GOLDEN);

const XML_GOLDEN = [
  `<?xml version="1.0" encoding="UTF-8"?>`,
  `<!DOCTYPE xmeml>`,
  `<xmeml version="4">`,
  `  <sequence id="oncue-markers">`,
  `    <name>GlowLab review - part 2 GlowLab &amp; me - take 2</name>`,
  `    <duration>1275</duration>`,
  `    <rate><timebase>30</timebase><ntsc>FALSE</ntsc></rate>`,
  `    <timecode><rate><timebase>30</timebase><ntsc>FALSE</ntsc></rate><string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>`,
  `    <marker><name>PART 2: GlowLab &amp; me</name><comment>take 2 (kept) · in pickup clip: ₹499 · 1 pickup clip recorded separately</comment><in>0</in><out>-1</out></marker>`,
  `    <marker><name>BRAND SECTION</name><comment>Keep the disclosure label on screen for this whole span (videos 2+ min).</comment><in>60</in><out>900</out></marker>`,
  `    <marker><name>SAID: Use code GLOW15</name><comment>&quot;use code glow fifteen&quot;</comment><in>195</in><out>240</out></marker>`,
  `    <marker><name>CHECK: SPF | 30</name><comment>&quot;s p f thirty&quot; · Judge unsure</comment><in>601</in><out>630</out></marker>`,
  `    <marker><name>CUT: cures acne</name><comment>&quot;it cures acne&quot; · A ruled-out line was spoken. Cut it.</comment><in>750</in><out>780</out></marker>`,
  `    <media><video><track/></video><audio><track/></audio></media>`,
  `  </sequence>`,
  `</xmeml>`,
  ``,
].join("\n");
assert.equal(prx.content, XML_GOLDEN);

// options: 25 fps, timeline starting at 00:00:00:00
assert.equal(
  resolveEdl("x", [{ atMs: 1000, durMs: 0, name: "a\nb", note: "", color: "blue" }], { fps: 25, edlStartTc: "00:00:00:00" }),
  ["TITLE: x", "FCM: NON-DROP FRAME", "", "001  001      V     C        00:00:01:00 00:00:01:01 00:00:01:00 00:00:01:01  ", " |C:ResolveColorBlue |M:a b |D:1", ""].join("\r\n"),
);
assert.match(premiereXml("<t>", [], 0), /<name>&lt;t&gt;<\/name>\n {4}<duration>1<\/duration>/);

console.log("ok   editorExport + takes: golden strings match");
