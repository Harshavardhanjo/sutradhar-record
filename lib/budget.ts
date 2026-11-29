// Global daily spend guard + one JSON log line per paid call (cost review F3, F6).
//
// Two layers:
//   1. Per-instance counter (always on). Cheap, no I/O, resets at UTC midnight.
//   2. Global counter in Supabase (`oncue_spend_add` RPC, supabase/migrations/0002_daily_spend.sql).
//      Flushed in the background every few seconds. FAILS OPEN: if the function is missing
//      (migration not applied) or Supabase is down, we keep going on the per-instance counter.
// Once the day's estimated spend or call count is over the cap, paid routes return the existing
// "Demo is busy" 503 instead of calling a provider. Provider-side spend caps stay the real backstop.
import { createHash } from "node:crypto";
import { addTally, type UsageTally } from "./usage";

export { emptyTally, type UsageTally } from "./usage";

// $ per million tokens. Source: Anthropic pricing page / claude-api skill, read 29 Nov 2026.
// Haiku 5.5: prompts ≤ 100k tokens (the route caps keep every judge call far below that).
const PRICES: Record<string, { in: number; out: number; cacheRead: number; cacheWrite: number }> = {
  "claude-haiku-5-5": { in: 0.1, out: 0.5, cacheRead: 0.01, cacheWrite: 0.125 },
  "claude-sonnet-5-5": { in: 2, out: 10, cacheRead: 0.1, cacheWrite: 2.5 },
};
const FALLBACK_PRICE = PRICES["claude-sonnet-5-5"]; // unknown model (e.g. the optional Cerebras/Groq judge): price high, not low
/** One STT session, estimated as a full 5-min Deepgram Nova-3 multilingual + keyterms take ($0.0071/min). */
export const STT_SESSION_USD = 0.036;

export type Usage = {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
};

export function estimateUsd(model: string, u: Usage): number {
  const p = PRICES[model] ?? FALLBACK_PRICE;
  const usd =
    ((u.input_tokens ?? 0) * p.in +
      (u.output_tokens ?? 0) * p.out +
      (u.cache_read_input_tokens ?? 0) * p.cacheRead +
      (u.cache_creation_input_tokens ?? 0) * p.cacheWrite) /
    1e6;
  return Math.round(usd * 1e6) / 1e6;
}

function numEnv(name: string, dflt: number) {
  const v = Number(process.env[name]);
  return Number.isFinite(v) && v > 0 ? v : dflt;
}
/** Daily caps. Defaults: $25/day ≈ 260 typical takes (cost review: ≈ $0.095 a take, estimated). */
export const budgetLimits = () => ({ usd: numEnv("DAILY_BUDGET_USD", 25), calls: numEnv("DAILY_CALL_CAP", 20_000) });

const today = () => new Date().toISOString().slice(0, 10);

type Day = { day: string; localUsd: number; localCalls: number; pendingUsd: number; pendingCalls: number; globalUsd: number; globalCalls: number };
let state: Day = { day: today(), localUsd: 0, localCalls: 0, pendingUsd: 0, pendingCalls: 0, globalUsd: 0, globalCalls: 0 };
let dbOffUntil = 0;
let flushing: Promise<void> | null = null;
let lastFlush = 0;
const FLUSH_EVERY_MS = 5_000;

function roll() {
  const d = today();
  if (state.day !== d) state = { day: d, localUsd: 0, localCalls: 0, pendingUsd: 0, pendingCalls: 0, globalUsd: 0, globalCalls: 0 };
}

/** Over today's budget? Uses the larger of this instance's count and the last known global count. */
export function overBudget(): boolean {
  roll();
  const lim = budgetLimits();
  const usd = Math.max(state.localUsd, state.globalUsd + state.pendingUsd);
  const calls = Math.max(state.localCalls, state.globalCalls + state.pendingCalls);
  return usd >= lim.usd || calls >= lim.calls;
}

/** The same 503 the routes already send when a provider is overloaded. */
export function busyResponse() {
  return Response.json({ error: "Demo is busy — try again in a minute.", busy: true }, { status: 503 });
}

/** Count one paid call. Schedules a background flush of the global counter. */
export function recordSpend(usd: number, calls = 1) {
  roll();
  state.localUsd += usd;
  state.localCalls += calls;
  state.pendingUsd += usd;
  state.pendingCalls += calls;
  if (Date.now() - lastFlush >= FLUSH_EVERY_MS) runInBackground(flush());
}

async function flush(): Promise<void> {
  if (flushing) return flushing;
  if (Date.now() < dbOffUntil || !process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return;
  lastFlush = Date.now();
  const day = state.day;
  const usd = state.pendingUsd;
  const calls = state.pendingCalls;
  state.pendingUsd = 0;
  state.pendingCalls = 0;
  flushing = (async () => {
    try {
      const { db } = await import("./store/server");
      const { data, error } = await db().rpc("oncue_spend_add", { p_day: day, p_calls: calls, p_usd: usd });
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as { calls?: number; usd?: number } | null;
      if (state.day === day && row) {
        state.globalCalls = Number(row.calls ?? 0);
        state.globalUsd = Number(row.usd ?? 0);
      }
    } catch (e) {
      // Fail open: table/function missing or Supabase down. Put the counts back, stop trying for 10 min.
      if (state.day === day) {
        state.pendingUsd += usd;
        state.pendingCalls += calls;
      }
      dbOffUntil = Date.now() + 10 * 60_000;
      console.warn(`[budget] global counter unavailable, using per-instance only: ${(e as { message?: string })?.message ?? e}`);
    } finally {
      flushing = null;
    }
  })();
  return flushing;
}

/** Run after the response when inside a Next request (so Vercel keeps the function alive), else just fire it. */
function runInBackground(p: Promise<void>) {
  void import("next/server")
    .then(({ after }) => after(() => p))
    .catch(() => undefined);
  p.catch(() => undefined);
}

export function hashIp(ip: string | undefined): string | undefined {
  if (!ip) return undefined;
  return createHash("sha256").update(`${process.env.LOG_IP_SALT ?? "oncue"}:${ip}`).digest("hex").slice(0, 12);
}

export type CallCtx = {
  route?: string;
  /** Filled by logCall with each call's tokens and $ (N6), so a route can return them. */
  tally?: UsageTally;
  ip?: string;
  /** The route's req.signal: a client abort cancels the provider call. */
  signal?: AbortSignal;
  /** Live routes pass their server timeout / retries so they match the browser's own abort. */
  timeoutMs?: number;
  maxRetries?: number;
};

/** One JSON line per paid call (always, production included), and count it toward the daily budget. */
export function logCall(e: { route: string; model: string; usage: Usage; ms: number; ip?: string; stop?: string | null; ok?: boolean; tally?: UsageTally }) {
  const usd = estimateUsd(e.model, e.usage);
  recordSpend(usd);
  if (e.tally) {
    const t = addTally(e.tally, {
      calls: 1,
      in: e.usage.input_tokens ?? 0,
      out: e.usage.output_tokens ?? 0,
      cacheRead: e.usage.cache_read_input_tokens ?? 0,
      cacheWrite: e.usage.cache_creation_input_tokens ?? 0,
      usd,
    });
    Object.assign(e.tally, t);
  }
  console.log(
    JSON.stringify({
      evt: "llm",
      route: e.route,
      model: e.model,
      in: e.usage.input_tokens ?? 0,
      out: e.usage.output_tokens ?? 0,
      cacheRead: e.usage.cache_read_input_tokens ?? 0,
      cacheWrite: e.usage.cache_creation_input_tokens ?? 0,
      ipHash: hashIp(e.ip),
      ms: e.ms,
      usd,
      stop: e.stop ?? undefined,
      ok: e.ok ?? true,
    }),
  );
}
