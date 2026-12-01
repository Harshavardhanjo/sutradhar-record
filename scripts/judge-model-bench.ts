// Live-judge model bench on real demo-shoot moments (scripts/fixtures/demo-judge-cases.json: the judge request as it
// looked at a second of a real take, 30 Nov). Each case says which point should come back "high", or must not.
// Run: node --env-file=.env.local node_modules/tsx/dist/cli.mjs scripts/judge-model-bench.ts [reps=3]
import { readFileSync } from "node:fs";
import { structured } from "../lib/llm/client";
import { JudgeOut, judgeSystem, judgeUser } from "../lib/llm/prompts";
import { isVerbatim } from "../lib/match/transcript";

type Case = { note: string; expect: string; want: "high" | "not-high"; req: Parameters<typeof judgeUser>[0] };
const cases: Case[] = JSON.parse(readFileSync("scripts/fixtures/demo-judge-cases.json", "utf8"));
const reps = Number(process.argv[2] ?? 3);
const configs = [
  { name: "haiku-5.5 thinking off", model: "claude-haiku-5-5", noThinking: true },
  { name: "sonnet-5.5 thinking off", model: "claude-sonnet-5-5", noThinking: true },
  { name: "sonnet-5.5 thinking low", model: "claude-sonnet-5-5", noThinking: false },
  // Opus 5.5 can't turn thinking off (400 at every effort); effort low is its fastest setting.
  { name: "opus-5.5 thinking low", model: "claude-opus-5-5", noThinking: false },
];
const only = process.env.BENCH_ONLY;

async function main() {
for (const cfg of configs) {
  if (only && !cfg.name.includes(only)) continue;
  const ms: number[] = [];
  let right = 0;
  const wrong: string[] = [];
  for (const c of cases) {
    for (let r = 0; r < reps; r++) {
      const t0 = Date.now();
      const out = await structured({ model: cfg.model, system: judgeSystem, user: judgeUser(c.req), schema: JudgeOut, maxTokens: 1200, effort: "low", noThinking: cfg.noThinking, label: "bench", cacheSystem: true, maxRetries: 1 });
      ms.push(Date.now() - t0);
      const text = `${c.req.context} ${c.req.newText}`;
      const hit = out.covered.find((x) => x.itemId === c.expect && x.confidence === "high" && isVerbatim(x.evidenceQuote, text));
      const ok = c.want === "high" ? !!hit : !hit;
      if (ok) right++;
      else wrong.push(`${c.note}${hit ? ` ← "${hit.evidenceQuote}"` : ""}`);
    }
  }
  ms.sort((a, b) => a - b);
  console.log(`\n${cfg.name}: ${right}/${cases.length * reps} right · p50 ${ms[Math.floor(ms.length / 2)]} ms · p90 ${ms[Math.floor(ms.length * 0.9)]} ms · max ${ms[ms.length - 1]} ms`);
  for (const w of [...new Set(wrong)]) console.log(`   ✗ ${w} (×${wrong.filter((x) => x === w).length})`);
}
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
