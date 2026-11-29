"use client";
// Stop-time processing shared by record + pickup: final pass, brand span, placement.
import type { Beat, Coverage, MustSayItem, TakeTiming } from "./types";
import { addTally, type UsageTally } from "./usage";
import type { CoverageEngine } from "./match/engine";
import { computeBrandSpan } from "./report";
import { locateQuote } from "./match/transcript";

/**
 * The full-take check (Sonnet). The record page starts it the moment STT stops, in parallel with saving the
 * media, and saves the take first (latency #4, L1), so this cap no longer delays anything the creator does:
 * it only bounds how long "Double-checking…" spins. It was 4.5 s, which an unmeasured Sonnet call on a
 * 3-minute take could miss (S2-3). The server gives up at 9.5 s (app/api/final/route.ts), just before this.
 */
/**
 * Clocks for the 'end of words → ✓' delay (N6). `stopAt` is performance.now() at the top of stop(), before
 * the recorders and STT session are awaited; `durationMs` is recStart → stopAt. Coverage `endMs` is already
 * on the recStart clock: the record page shifts each final segment by the STT offset before addFinal.
 */
export type FinalTickClock = { stopAt: number; durationMs: number };

export async function runFinalPass(engine: CoverageEngine, timeoutMs = 10_000, clock?: FinalTickClock) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  const t0 = performance.now();
  try {
    const live: Record<string, string> = {};
    for (const [k, v] of Object.entries(engine.coverage)) live[k] = v.status;
    const res = await fetch("/api/final", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ items: engine.items, live, transcript: engine.text }),
      signal: ctrl.signal,
    });
    if (!res.ok) return { ok: false as const, brandSegment: null };
    const j = await res.json();
    const before = new Set(Object.values(engine.coverage).filter((c) => c.status === "said").map((c) => c.itemId));
    engine.applyFinal(j.results ?? []);
    const answerAt = performance.now();
    const ms = Math.round(answerAt - t0);
    return {
      ok: true as const,
      brandSegment: j.brandSegment as { startQuote: string; endQuote: string } | null,
      timing: { ms, usage: j.usage as Partial<UsageTally> | undefined, ticks: finalTicks(engine.coverage, before, clock, answerAt) },
    };
  } catch {
    return { ok: false as const, brandSegment: null };
  } finally {
    clearTimeout(t);
  }
}

/**
 * Lines the full-take check newly ticked: end of their words → the answer landing, in ms (N6).
 * Two parts, each on one clock: (answerAt − stopAt) covers the stop wait plus the call, and
 * (durationMs − endMs) is how long before Stop the words ended, both on the recStart clock.
 */
export function finalTicks(cov: Coverage, before: Set<string>, clock: FinalTickClock | undefined, answerAt: number) {
  if (!clock) return [];
  const out: TakeTiming["ticks"] = [];
  for (const c of Object.values(cov)) {
    if (c.status !== "said" || c.source !== "final_pass" || before.has(c.itemId) || c.endMs === undefined) continue;
    const d = Math.round(answerAt - clock.stopAt + (clock.durationMs - c.endMs));
    if (d >= 0 && d < 10 * 60_000) out.push({ itemId: c.itemId, ms: d, via: "final_pass" });
  }
  return out;
}

/** The take's timing with the full-take check's ticks, ms and tokens added (N6, /ops). */
export function withFinalTiming(timing: TakeTiming | undefined, fin: Awaited<ReturnType<typeof runFinalPass>>): TakeTiming {
  const base: TakeTiming = timing ?? { ticks: [], judgeMs: [] };
  if (!fin.ok) return base;
  return {
    ...base,
    ticks: [...base.ticks, ...fin.timing.ticks],
    finalMs: fin.timing.ms,
    finalUsage: fin.timing.usage ? addTally(undefined, fin.timing.usage) : undefined,
  };
}

export function brandSpanFor(
  engine: CoverageEngine,
  durationMs: number,
  brandSegment: { startQuote: string; endQuote: string } | null,
) {
  const heuristic = computeBrandSpan(engine.items, engine.coverage, durationMs);
  if (brandSegment) {
    const a = locateQuote(brandSegment.startQuote, engine.wordList);
    const b = locateQuote(brandSegment.endQuote, engine.wordList);
    if (a && b && b.endMs >= a.startMs) {
      const start = Math.max(0, Math.min(a.startMs, heuristic?.startMs ?? Infinity) - 2000);
      const end = Math.min(durationMs || Infinity, Math.max(b.endMs, heuristic?.endMs ?? 0) + 2000);
      return { startMs: start, endMs: end };
    }
  }
  return heuristic;
}

export const UNCONFIRMED_REASON = "Heard live, but the full-take check didn't finish. Play it back to confirm.";

/**
 * S2-3: when the full-take check fails or times out, a brand line ticked only by the live judge or by a
 * script match is not confirmed, so it becomes ? with a reason instead of staying ✓. Exact matches (codes,
 * links, names; digits checked) and the creator's own story points keep their ✓.
 */
export function markUnconfirmed(items: MustSayItem[], beats: Beat[], cov: Coverage) {
  const integration = new Set(beats.filter((b) => b.isIntegration).map((b) => b.id));
  for (const i of items) {
    const c = cov[i.id];
    if (!c || c.status !== "said" || i.matchMode === "forbidden" || i.nonSpoken) continue;
    if (c.source !== "live_judge" && c.source !== "script_match") continue;
    // `??`, not `||`: a BRAND bullet parsed from the script has fromScript: false and must stay strict here
    // too, the same rule as lib/llm/services.ts (a script-id fallback would keep its live-only ✓).
    const ownPoint = i.fromScript ?? /^s\d+-/.test(i.id);
    if (ownPoint && !(i.segmentId && integration.has(i.segmentId))) continue;
    cov[i.id] = { ...c, status: "maybe", reason: UNCONFIRMED_REASON };
  }
  return cov;
}

/** SPEC §5.8: placement violations become ? with a reason. */
export function applyPlacement(items: MustSayItem[], cov: Coverage) {
  for (const i of items) {
    const c = cov[i.id];
    if (!c || c.status !== "said" || !i.placement || c.startMs === undefined) continue;
    if (i.placement.rule === "first_n_seconds") {
      const n = Number(i.placement.value);
      if (n && c.startMs > n * 1000) cov[i.id] = { ...c, status: "maybe", reason: `Said at ${Math.round(c.startMs / 1000)}s — brief wants it in the first ${n}s` };
    } else if (i.placement.rule === "before_item" && typeof i.placement.value === "string") {
      const other = items.find((x) => x.id === i.placement!.value || x.textRequired === i.placement!.value);
      const oc = other ? cov[other.id] : undefined;
      if (oc?.startMs !== undefined && oc.status !== "missing" && c.startMs > oc.startMs)
        cov[i.id] = { ...c, status: "maybe", reason: `Said after "${other!.textRequired}" — brief wants it before` };
    }
  }
  return cov;
}

/** Integration placement: item said outside the integration beat window → ? */
export function applyIntegrationPlacement(
  items: MustSayItem[],
  cov: Coverage,
  beatEvents: { beatId: string; atMs: number }[] | undefined,
  integrationBeatId: string | undefined,
) {
  if (!beatEvents?.length || !integrationBeatId) return cov;
  const idx = beatEvents.findIndex((e) => e.beatId === integrationBeatId);
  if (idx < 0) return cov;
  const start = beatEvents[idx].atMs - 5000;
  const nextOther = beatEvents.slice(idx + 1).find((e) => e.beatId !== integrationBeatId);
  const end = nextOther ? nextOther.atMs + 5000 : Infinity;
  for (const i of items) {
    const c = cov[i.id];
    if (!c || c.status !== "said" || i.placement?.rule !== "in_integration_beat" || c.startMs === undefined) continue;
    if (c.startMs < start || c.startMs > end) cov[i.id] = { ...c, status: "maybe", reason: "Said outside the integration beat" };
  }
  return cov;
}
