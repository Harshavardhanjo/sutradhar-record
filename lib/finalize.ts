"use client";
// Stop-time processing shared by record + pickup: final pass, brand span, placement.
import type { Coverage, MustSayItem } from "./types";
import type { CoverageEngine } from "./match/engine";
import { computeBrandSpan } from "./report";
import { locateQuote } from "./match/transcript";

export async function runFinalPass(engine: CoverageEngine, timeoutMs = 4500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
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
    engine.applyFinal(j.results ?? []);
    return { ok: true as const, brandSegment: j.brandSegment as { startQuote: string; endQuote: string } | null };
  } catch {
    return { ok: false as const, brandSegment: null };
  } finally {
    clearTimeout(t);
  }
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
