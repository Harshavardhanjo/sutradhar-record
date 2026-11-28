// Inspect recently synced takes (debugging real sessions). Run: npx tsx scripts/recent-takes.ts [hours]
import { existsSync, writeFileSync } from "node:fs";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
import { createClient } from "@supabase/supabase-js";

async function main() {
  const hours = Number(process.argv[2] ?? 3);
  const out = process.argv[3];
  const c = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!, { auth: { persistSession: false } });
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const { data: takes, error } = await c
    .from("takes")
    .select("id, project_id, idx, parent_take_id, started_at, ended_at, transcript, coverage")
    .gte("started_at", since)
    .order("started_at", { ascending: true });
  if (error) throw error;
  const projIds = [...new Set((takes ?? []).map((t) => t.project_id))];
  const { data: projects } = await c.from("projects").select("id, title, is_demo, updated_at").in("id", projIds.length ? projIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data: items } = await c.from("must_say_items").select("project_id, json").in("project_id", projIds.length ? projIds : ["00000000-0000-0000-0000-000000000000"]);
  const { data: beats } = await c.from("beats").select("project_id, idx, json").in("project_id", projIds.length ? projIds : ["00000000-0000-0000-0000-000000000000"]);
  console.log(`${takes?.length ?? 0} takes in the last ${hours} h across ${projIds.length} projects`);
  if (out) writeFileSync(out, JSON.stringify({ takes, projects, items, beats }, null, 1));
  const med = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] : NaN);
  for (const t of takes ?? []) {
    const p = projects?.find((x) => x.id === t.project_id);
    const segs = (t.transcript?.segments ?? []) as { text: string; rawText?: string; startMs: number }[];
    const cov = (t.coverage?.coverage ?? {}) as Record<string, { status: string; source?: string; evidenceQuote?: string; startMs?: number }>;
    const counts: Record<string, number> = {};
    for (const v of Object.values(cov)) counts[v.status] = (counts[v.status] ?? 0) + 1;
    console.log(
      `\n— ${t.started_at} | ${p?.title ?? t.project_id} | take ${t.idx}${t.parent_take_id ? " (pickup)" : ""} | ${Math.round((t.transcript?.durationMs ?? 0) / 1000)} s | stt=${t.transcript?.sttProvider} | ${segs.length} final segments | ${JSON.stringify(counts)}`,
    );
    const be = t.coverage?.beatEvents as { beatId: string; atMs: number; via?: string }[] | undefined;
    if (be?.length) console.log(`   segments: ${be.map((e) => `${e.beatId}@${(e.atMs / 1000).toFixed(1)}s${e.via ? `(${e.via})` : ""}`).join(" → ")}`);
    const tm = t.coverage?.timing as { ticks: { ms: number; via: string }[]; judgeMs: number[] } | undefined;
    if (tm) console.log(`   ticks: median +${(med(tm.ticks.map((x) => x.ms)) / 1000).toFixed(1)}s over ${tm.ticks.length} · judge calls: ${tm.judgeMs.length}, median ${med(tm.judgeMs)} ms`);
  }
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
