// /ops numbers (N6): tick speed and cost per take, from take.timing. Pure, so selftest can check it.
//
// Input rows hold only `started_at` and the `timing` JSON (selected as coverage->timing, so no
// transcript or evidence quote is ever read). Output is numbers only, takes numbered 1..N oldest first.
import { addTally, type UsageTally } from "./usage";

/** How a line ticked. `via` is an ItemCoverage source (or "provisional" for in-progress words). */
export type TickPath = "local" | "ai" | "final";
const PATH: Record<string, TickPath> = {
  exact: "local",
  script_match: "local",
  pickup: "local",
  provisional: "local", // ticked from in-progress words by the local matcher, before the final transcript
  live_judge: "ai",
  final_pass: "final",
};
export const pathOf = (via: string): TickPath | null => PATH[via] ?? null; // "user" (tapped) is not a tick speed

export type OpsRow = { started_at: string | null; timing: unknown };

export type Spread = { n: number; p50: number | null; p90: number | null };

export type OpsTake = {
  n: number;
  day: string | null;
  ticks: number;
  tickP50: number | null;
  judgeCalls: number;
  judgeP50: number | null;
  finalMs: number | null;
  /** null = this take was saved before tokens were recorded */
  usage: UsageTally | null;
};

export type OpsSummary = {
  takes: OpsTake[];
  ticks: Record<TickPath, Spread>;
  judgeMs: Spread;
  finalMs: Spread;
  withUsage: number;
  usage: UsageTally;
  usdPerTake: Spread;
};

/** Nearest-rank percentile; null for no data. */
export function pct(xs: number[], p: number): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}
const spread = (xs: number[]): Spread => ({ n: xs.length, p50: pct(xs, 50), p90: pct(xs, 90) });

// take.timing is written by the client, so anything can arrive: a value outside these bounds is dropped, and
// arrays are read only up to a cap, so one forged take can't swamp the percentiles (review of #8).
const MAX_TICK_MS = 10 * 60_000;
const MAX_CALL_MS = 60_000;
const MAX_ROWS = 500;
const MAX_TAKE_USD = 5;
const MAX_TAKE_CALLS = 1_000;
const num = (v: unknown, max = Infinity) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? v : null);
const nums = (v: unknown, max = Infinity) =>
  Array.isArray(v) ? v.slice(0, MAX_ROWS).map((x) => num(x, max)).filter((x): x is number => x !== null) : [];
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/** Takes in any order; numbered 1..N by start time. Rows with no timing are skipped. */
export function summarize(rows: OpsRow[]): OpsSummary {
  const sorted = [...rows].sort((a, b) => String(a.started_at ?? "").localeCompare(String(b.started_at ?? "")));
  const byPath: Record<TickPath, number[]> = { local: [], ai: [], final: [] };
  const judgeAll: number[] = [];
  const finalAll: number[] = [];
  const usdAll: number[] = [];
  let usage: UsageTally = addTally(undefined, undefined);
  const takes: OpsTake[] = [];
  for (const r of sorted) {
    const t = r.timing;
    if (!isObj(t)) continue;
    const tickMs: number[] = [];
    for (const x of Array.isArray(t.ticks) ? t.ticks.slice(0, MAX_ROWS) : []) {
      if (!isObj(x)) continue;
      const ms = num(x.ms, MAX_TICK_MS);
      const p = typeof x.via === "string" ? pathOf(x.via) : null;
      if (ms === null || !p) continue;
      byPath[p].push(ms);
      tickMs.push(ms);
    }
    const judge = nums(t.judgeMs, MAX_CALL_MS);
    judgeAll.push(...judge);
    const finalMs = num(t.finalMs, MAX_CALL_MS);
    if (finalMs !== null) finalAll.push(finalMs);
    const hasUsage = isObj(t.judgeUsage) || isObj(t.finalUsage);
    const u0 = hasUsage ? addTally(isObj(t.judgeUsage) ? t.judgeUsage : null, isObj(t.finalUsage) ? t.finalUsage : null) : null;
    const u = u0 && u0.usd <= MAX_TAKE_USD && u0.calls <= MAX_TAKE_CALLS ? u0 : null;
    if (u) {
      usage = addTally(usage, u);
      usdAll.push(u.usd);
    }
    takes.push({
      n: takes.length + 1,
      day: r.started_at ? String(r.started_at).slice(0, 10) : null,
      ticks: tickMs.length,
      tickP50: pct(tickMs, 50),
      judgeCalls: judge.length,
      judgeP50: pct(judge, 50),
      finalMs,
      usage: u,
    });
  }
  return {
    takes,
    ticks: { local: spread(byPath.local), ai: spread(byPath.ai), final: spread(byPath.final) },
    judgeMs: spread(judgeAll),
    finalMs: spread(finalAll),
    withUsage: usdAll.length,
    usage,
    usdPerTake: spread(usdAll),
  };
}
