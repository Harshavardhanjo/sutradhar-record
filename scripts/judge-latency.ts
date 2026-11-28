// Bench the live judge: thinking on (adaptive, effort low) vs off. Run: npx tsx scripts/judge-latency.ts
import { existsSync } from "node:fs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
import { structured, MODEL_FAST } from "../lib/llm/client";
import { JudgeOut, judgeSystem, judgeUser } from "../lib/llm/prompts";
import { DEMO_ITEMS } from "../lib/demo";
import { fastJudge, fastJudgeProvider } from "../lib/llm/fastJudge";

const items = DEMO_ITEMS.filter((i) => i.matchMode !== "exact" && !i.nonSpoken).map((i) => ({ id: i.id, kind: i.kind, textRequired: i.textRequired, matchMode: i.matchMode }));
const req = {
  items,
  beats: [{ id: "s3", title: "Brand", cue: "sponsor" }],
  context: "Okay one minute, this video is sponsored by NimbuFresh.",
  newText: "Practice mudinjadhum idhu kudikkiren, it's sugar-free and it has electrolytes for summer heat.",
};
async function run(noThinking: boolean, n = 8) {
  const ms: number[] = [];
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const t0 = Date.now();
    const out = await structured({ model: MODEL_FAST, system: judgeSystem, user: judgeUser(req), schema: JudgeOut, maxTokens: 800, effort: "low", noThinking, label: "bench" });
    ms.push(Date.now() - t0);
    if (out.covered.some((c) => c.itemId === "sugarfree" && c.confidence === "high") && out.covered.some((c) => c.itemId === "disclosure")) ok++;
  }
  ms.sort((a, b) => a - b);
  console.log(`${noThinking ? "thinking OFF" : "thinking ON "}: p50 ${ms[Math.floor(n / 2)]} ms, max ${ms[n - 1]} ms, correct ${ok}/${n}`);
}
async function runFast(n = 8) {
  const p = fastJudgeProvider();
  if (!p) return console.log("fast provider: not configured (set JUDGE_PROVIDER + key)");
  const ms: number[] = [];
  let ok = 0;
  for (let i = 0; i < n; i++) {
    const t0 = Date.now();
    const out = await fastJudge(p, judgeSystem, judgeUser(req));
    ms.push(Date.now() - t0);
    if (out.covered.some((c) => c.itemId === "sugarfree" && c.confidence === "high") && out.covered.some((c) => c.itemId === "disclosure")) ok++;
  }
  ms.sort((a, b) => a - b);
  console.log(`${p.id}/${p.model}: p50 ${ms[Math.floor(n / 2)]} ms, max ${ms[n - 1]} ms, correct ${ok}/${n}`);
}
(async () => {
  await run(true);
  await runFast();
})();
