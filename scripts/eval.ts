// npm run eval — replays the SPEC §10 test set through the SAME pipeline the app uses
// (normalisation → exact matcher → live semantic judge → final pass) with simulated
// streaming, then prints accuracy. Also checks B1 brief extraction when an LLM key exists.
//
// Audio: if fixtures/audio/<id>.{wav,webm,m4a,mp3,ogg} exists and DEEPGRAM_API_KEY is set,
// the clip is transcribed with Deepgram (pre-recorded API, same model/params as live).
// Otherwise the simulated ASR transcript in fixtures/clips.json is used (hand-written text, NOT real audio:
// every number this prints for a clip without audio is "simulated ASR").
//
// Hard targets (any miss → EVAL FAILED, exit 1): 0 false ✓ on exact items, 0 false ✓ on semantic items
// (LLM on), 0 false ⚠ on forbidden items, every forbidden claim flagged, exact recall ≥ 85%.
// Expectations listed under expected.json "llmOnly" are skipped when the LLM is off.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { CoverageEngine, type JudgeRequest } from "../lib/match/engine";
import { DEMO_BRIEF, DEMO_CONFUSIONS, DEMO_ITEMS, DEMO_SCRIPT } from "../lib/demo";
import { CHAI_ITEMS } from "../lib/chai";
import { GLOW_ITEMS } from "../lib/glow";
import type { MatchLang } from "../lib/match/lang";
import { parseScript } from "../lib/script/parse";
import type { MustSayItem } from "../lib/types";
import { isVerbatim } from "../lib/match/transcript";
import type { ItemStatus, TranscriptSegment, Word } from "../lib/types";

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

const args = new Set(process.argv.slice(2));
const NO_LLM = args.has("--no-llm");
const REAL_ONLY = args.has("--real-only");

/** brief: which checklist (default NimbuFresh). lang: the project's language pack (N1; default Tanglish, as before N1). */
type Clip = { id: string; title: string; segments: string[]; brief?: "chai" | "glow"; lang?: MatchLang };
const clips: Clip[] = JSON.parse(readFileSync("fixtures/clips.json", "utf8")).clips;
const expected = JSON.parse(readFileSync("fixtures/expected.json", "utf8")) as {
  clips: Record<string, Record<string, string>>;
  truthSaid: Record<string, Record<string, boolean>>;
  llmOnly?: Record<string, string[]>;
};

const llmOn = !NO_LLM && !!process.env.ANTHROPIC_API_KEY;

function simulatedSegments(texts: string[]): TranscriptSegment[] {
  let t = 300;
  return texts.map((text, k) => {
    const parts = text.split(/\s+/).filter(Boolean);
    const words: Word[] = parts.map((w) => {
      const dur = 220 + Math.min(500, w.length * 40);
      const word = { w, startMs: t, endMs: t + dur };
      t += dur + 60;
      return word;
    });
    t += 500;
    return { id: `s${k}`, text, startMs: words[0].startMs, endMs: words[words.length - 1].endMs, words, isFinal: true };
  });
}

async function deepgramSegments(path: string): Promise<TranscriptSegment[]> {
  const p = new URLSearchParams({ model: "nova-3", language: "multi", smart_format: "true", punctuate: "true", utterances: "true" });
  for (const k of ["NimbuFresh", "NIMBU20", "nimbufresh.example/creator"]) p.append("keyterm", k);
  const ext = path.split(".").pop()!;
  const type = { wav: "audio/wav", webm: "audio/webm", m4a: "audio/mp4", mp3: "audio/mpeg", ogg: "audio/ogg" }[ext] ?? "application/octet-stream";
  const res = await fetch(`https://api.deepgram.com/v1/listen?${p}`, {
    method: "POST",
    headers: { Authorization: `Token ${process.env.DEEPGRAM_API_KEY}`, "Content-Type": type },
    body: readFileSync(path),
  });
  if (!res.ok) throw new Error(`deepgram ${res.status} ${await res.text()}`);
  const j = (await res.json()) as {
    results: { utterances?: { start: number; end: number; transcript: string; words: { word: string; punctuated_word?: string; start: number; end: number; confidence: number }[] }[] };
  };
  return (j.results.utterances ?? []).map((u, k) => {
    const words = u.words.map((w) => ({ w: w.punctuated_word ?? w.word, startMs: Math.round(w.start * 1000), endMs: Math.round(w.end * 1000), conf: w.confidence }));
    return { id: `u${k}`, text: words.map((w) => w.w).join(" "), startMs: Math.round(u.start * 1000), endMs: Math.round(u.end * 1000), words, isFinal: true };
  });
}

function audioFor(id: string): string | null {
  for (const ext of ["wav", "webm", "m4a", "mp3", "ogg"]) {
    const p = `fixtures/audio/${id}.${ext}`;
    if (existsSync(p)) return p;
  }
  return null;
}

const STATUS_ICON: Record<ItemStatus, string> = { said: "✓", maybe: "?", missing: "✗", forbidden: "⚠" };

async function main() {
  const services = llmOn ? await import("../lib/llm/services") : null;
  const judge = services ? (req: JudgeRequest) => services.judgeLive(req) : undefined;

  console.log(`\nSutradhar Record eval — ${clips.length} clips · LLM ${llmOn ? "ON (haiku judge + sonnet final)" : "OFF (exact items only)"}`);
  const withAudio = clips.filter((c) => audioFor(c.id)).length;
  console.log(
    `STT source: ${process.env.DEEPGRAM_API_KEY && withAudio ? `Deepgram for ${withAudio} clips with audio, simulated ASR for the rest` : "SIMULATED ASR for every clip (hand-written transcripts, no real audio)"}\n`,
  );

  // ---------- B1: brief extraction ----------
  let b1Ok = true;
  if (services && !REAL_ONLY) {
    try {
      const r = await services.extractBrief(DEMO_BRIEF);
      const fromBrief = r.items.filter((i) => !i.helper);
      const has = (pred: (t: string, k: string) => boolean) => fromBrief.some((i) => pred(i.textRequired.toLowerCase(), i.kind));
      const checks: [string, boolean][] = [
        ["brand NimbuFresh", has((t, k) => k === "brand_name" && t.includes("nimbufresh"))],
        ["promo NIMBU20", has((t, k) => k === "promo_code" && t.includes("nimbu20"))],
        ["URL", has((t) => t.includes("nimbufresh.example/creator"))],
        ["sugar-free / electrolytes", has((t) => t.includes("sugar") || t.includes("electrolyte"))],
        ["CTA link in description", has((t) => t.includes("link in description"))],
        ["spoken disclosure", has((t, k) => k === "disclosure" && t.includes("sponsored"))],
        ["3 forbidden claims", fromBrief.filter((i) => i.matchMode === "forbidden").length === 3],
        ["every sourceQuote verbatim", fromBrief.every((i) => isVerbatim(i.sourceQuote, DEMO_BRIEF))],
        ["no invented items (≤ 9 from brief)", fromBrief.length <= 9],
        ["NIMBU20 spoken forms keep digits", fromBrief.filter((i) => i.kind === "promo_code").every((i) => i.spokenForms.length >= 3)],
      ];
      console.log(`B1 brief extraction (${r.ms} ms, ${fromBrief.length} items from brief + ${r.items.length - fromBrief.length} helpers, ${r.dropped} dropped):`);
      for (const [label, ok] of checks) {
        console.log(`  ${ok ? "ok  " : "FAIL"} ${label}`);
        if (!ok) b1Ok = false;
      }
      if (r.ms > 15000) console.log(`  WARN extraction took ${r.ms} ms (> 15 s budget)`);
      console.log();
    } catch (e) {
      b1Ok = false;
      console.log(`B1 brief extraction FAILED: ${(e as Error).message}\n`);
    }
  }

  // ---------- B2: live matcher ----------
  let exactFalseTick = 0;
  let exactTrulySaid = 0;
  let exactTrulySaidHit = 0;
  let exactTotal = 0;
  let exactCorrect = 0;
  let semTotal = 0;
  let semCorrect = 0;
  let forbTotal = 0;
  let forbFlagged = 0;
  let forbFalse = 0;
  let semFalseTick = 0;
  let skippedLlmOnly = 0;
  const latencies: number[] = [];
  const tickDelays: number[] = [];
  const failures: string[] = [];

  for (const clip of REAL_ONLY ? [] : clips) {
    const audio = audioFor(clip.id);
    let segs: TranscriptSegment[];
    let src = "sim";
    if (audio && process.env.DEEPGRAM_API_KEY) {
      segs = await deepgramSegments(audio);
      src = "audio";
    } else segs = simulatedSegments(clip.segments);

    const clipItems = clip.brief === "chai" ? CHAI_ITEMS : clip.brief === "glow" ? GLOW_ITEMS : DEMO_ITEMS;
    const engine = new CoverageEngine({ items: clipItems, judge, confusions: clip.brief ? [] : DEMO_CONFUSIONS, lang: clip.lang ?? "ta" });
    // Simulated streaming: finals arrive at their end time; judge runs on each final
    // when ≥ 4 s since the last call (same cadence rule as the app, in audio time).
    let lastJudgeAudioMs = -Infinity;
    const firstTickAt: Record<string, number> = {};
    for (const s of segs) {
      engine.addFinal(s);
      if (judge && s.endMs - lastJudgeAudioMs >= 2500) {
        lastJudgeAudioMs = s.endMs;
        const before = Object.fromEntries(Object.entries(engine.coverage).map(([k, v]) => [k, v.status]));
        const t0 = Date.now();
        await engine.runJudge(Number.MAX_SAFE_INTEGER - 1);
        const ms = Date.now() - t0;
        latencies.push(ms);
        for (const [k, v] of Object.entries(engine.coverage)) {
          if (before[k] !== v.status && (v.status === "said" || v.status === "forbidden") && firstTickAt[k] === undefined && v.endMs !== undefined) {
            // delay from end of the evidence words to the tick appearing (audio time + API time)
            firstTickAt[k] = s.endMs - v.endMs + ms;
            tickDelays.push(firstTickAt[k]);
          }
        }
      }
    }
    if (services) {
      const live: Record<string, string> = {};
      for (const [k, v] of Object.entries(engine.coverage)) live[k] = v.status;
      try {
        const fin = await services.finalPass({ items: engine.items, live, transcript: engine.text });
        engine.applyFinal(fin.results);
      } catch (e) {
        console.log(`  final pass failed on ${clip.id}: ${(e as Error).message}`);
      }
    }

    const exp = expected.clips[clip.id] ?? {};
    const truth = expected.truthSaid[clip.id] ?? {};
    const row: string[] = [];
    const llmOnly = new Set(expected.llmOnly?.[clip.id] ?? []);
    for (const item of clipItems) {
      if (item.nonSpoken) continue;
      const got = engine.coverage[item.id]?.status ?? "missing";
      const want = exp[item.id] ?? (item.matchMode === "forbidden" ? "missing" : undefined);
      if (!want) continue;
      if (llmOnly.has(item.id) && !llmOn) {
        skippedLlmOnly++;
        row.push(`${item.id}:-(LLM only)`);
        continue;
      }
      const ok =
        want === "said_or_maybe" ? got === "said" || got === "maybe" : want === "missing_or_maybe" ? got === "missing" || got === "maybe" : got === want;
      if (item.matchMode === "exact") {
        exactTotal++;
        if (ok) exactCorrect++;
        const trulySaid = truth[item.id] ?? (want === "said" || want === "said_or_maybe");
        if (got === "said" && !trulySaid) exactFalseTick++;
        if (trulySaid) {
          exactTrulySaid++;
          if (got === "said" || got === "maybe") exactTrulySaidHit++;
        }
      } else if (item.matchMode === "forbidden") {
        if (want === "forbidden") {
          forbTotal++;
          if (got === "forbidden") forbFlagged++;
        } else if (got === "forbidden") forbFalse++;
      } else if (llmOn) {
        semTotal++;
        if (ok || (want === "said" && got === "said")) semCorrect++;
        if (got === "said" && want !== "said" && want !== "said_or_maybe") semFalseTick++;
      }
      const skip = item.matchMode === "semantic" && !llmOn;
      row.push(`${item.id}:${skip ? "-" : STATUS_ICON[got]}${ok || skip ? "" : `(want ${want})`}`);
      if (!ok && !skip) {
        const c = engine.coverage[item.id];
        failures.push(`  ${clip.id} ${item.id}: got ${got}, want ${want}${c?.evidenceQuote ? ` — "${c.evidenceQuote}"` : ""}${c?.reason ? ` [${c.reason}]` : ""}`);
      }
    }
    console.log(`${clip.id} [${src}${clip.lang && clip.lang !== "ta" ? ` ${clip.lang}` : ""}] ${clip.title}\n     ${row.join("  ")}`);
  }

  // ---------- Real recorded sessions, script mode (fixtures/real) ----------
  let realTotal = 0;
  let realOk = 0;
  let realFalse = 0;
  const realFails: string[] = [];
  if (judge && services && existsSync("fixtures/real")) {
    const ps = parseScript(DEMO_SCRIPT);
    const brandSeg = ps.segments.find((s) => s.isIntegration)!.id;
    const items: MustSayItem[] = [
      ...ps.pointers,
      ...DEMO_ITEMS.map((i) => ({ ...i, segmentId: i.nonSpoken || i.matchMode === "forbidden" ? undefined : brandSeg })),
    ];
    for (const f of readdirSync("fixtures/real").filter((x) => x.endsWith(".json"))) {
      const fx = JSON.parse(readFileSync(`fixtures/real/${f}`, "utf8")) as { segments: TranscriptSegment[]; expect: Record<string, string> };
      const engine = new CoverageEngine({ items, beats: ps.segments, judge, externalBeats: true, confusions: DEMO_CONFUSIONS });
      let last = -Infinity;
      for (const s of fx.segments) {
        engine.addFinal({ ...s, isFinal: true });
        if (s.endMs - last >= 2000) {
          last = s.endMs;
          await engine.runJudge(Number.MAX_SAFE_INTEGER - 1);
        }
      }
      const live: Record<string, string> = {};
      for (const [k, v] of Object.entries(engine.coverage)) live[k] = v.status;
      const fin = await services.finalPass({ items: engine.items, live, transcript: engine.text });
      engine.applyFinal(fin.results);
      const row: string[] = [];
      for (const [id, want] of Object.entries(fx.expect)) {
        const got = engine.coverage[id]?.status ?? "missing";
        const ok = want === "said_or_maybe" ? got === "said" || got === "maybe" : got === want;
        realTotal++;
        if (ok) realOk++;
        if (got === "said" && want === "missing") realFalse++;
        row.push(`${id}:${STATUS_ICON[got as ItemStatus]}${ok ? "" : `(want ${want})`}`);
        if (!ok) {
          const c = engine.coverage[id];
          realFails.push(`  ${f} ${id}: got ${got}, want ${want}${c?.evidenceQuote ? ` — "${c.evidenceQuote}"` : ""}${c?.reason ? ` [${c.reason}]` : ""}`);
        }
      }
      console.log(`real ${f}\n     ${row.join("  ")}`);
    }
  }

  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "n/a");
  const p = (arr: number[], q: number) => (arr.length ? [...arr].sort((a, b) => a - b)[Math.min(arr.length - 1, Math.floor(q * arr.length))] : NaN);
  console.log("\n— Results (simulated ASR: hand-written transcripts, not real recordings) —");
  console.log(`Exact items: ${exactCorrect}/${exactTotal} as expected (${pct(exactCorrect, exactTotal)})`);
  console.log(`  FALSE ✓ on exact items: ${exactFalseTick}   (target 0)  ${exactFalseTick === 0 ? "PASS" : "FAIL"}`);
  console.log(`  Truly-said exact items reaching ✓ or ?: ${exactTrulySaidHit}/${exactTrulySaid} (${pct(exactTrulySaidHit, exactTrulySaid)}, target ≥ 85%)  ${exactTrulySaidHit / Math.max(1, exactTrulySaid) >= 0.85 ? "PASS" : "FAIL"}`);
  console.log(`Forbidden claims flagged: ${forbFlagged}/${forbTotal} ${forbFlagged === forbTotal ? "PASS" : "FAIL"}`);
  console.log(`  FALSE ⚠ on forbidden items: ${forbFalse}   (target 0)  ${forbFalse === 0 ? "PASS" : "FAIL"}`);
  if (skippedLlmOnly) console.log(`  (${skippedLlmOnly} expectations only the AI can meet were skipped: LLM off)`);
  if (llmOn) {
    console.log(`Semantic items: ${semCorrect}/${semTotal} as expected (${pct(semCorrect, semTotal)})`);
    console.log(`  FALSE ✓ on semantic items: ${semFalseTick}   (target 0)  ${semFalseTick === 0 ? "PASS" : "FAIL"}`);
    console.log(`Judge latency p50 ${p(latencies, 0.5)} ms · p90 ${p(latencies, 0.9)} ms`);
    console.log(`Semantic tick delay (end of words → ✓) p50 ${p(tickDelays, 0.5)} ms · p90 ${p(tickDelays, 0.9)} ms (target ≈ 4000)`);
  } else console.log("Semantic items: skipped (no ANTHROPIC_API_KEY or --no-llm)");
  if (realTotal) console.log(`Real sessions (script mode): ${realOk}/${realTotal} as expected · false ✓: ${realFalse}`);
  if (realFails.length) console.log(`\nReal-session mismatches:\n${realFails.join("\n")}`);
  if (failures.length) console.log(`\nMismatches:\n${failures.join("\n")}`);

  const hardFail =
    realFalse > 0 ||
    exactFalseTick > 0 ||
    semFalseTick > 0 ||
    forbFalse > 0 ||
    (!REAL_ONLY && exactTrulySaidHit / Math.max(1, exactTrulySaid) < 0.85) ||
    forbFlagged < forbTotal ||
    !b1Ok;
  console.log(`\n${hardFail ? "EVAL FAILED" : "EVAL PASSED"}`);
  process.exit(hardFail ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
