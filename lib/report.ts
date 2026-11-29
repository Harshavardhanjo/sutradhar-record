// Combined coverage across a take and its pickups, brand span, and the share report shape.
import type { Coverage, ItemCoverage, MustSayItem, Project, Take } from "./types";
import { isVerbatim, transcriptText } from "./match/transcript";

const RANK = { missing: 0, maybe: 1, said: 2, forbidden: 3 } as const;

export type CombinedItem = ItemCoverage & { takeId?: string; fromPickup?: boolean };

export function pickupsOf(project: Project, takeId: string): Take[] {
  return project.takes.filter((t) => t.parentTakeId === takeId).sort((a, b) => a.idx - b.idx);
}

/** Best status per item across the main take and its pickups. */
export function combinedCoverage(project: Project, take: Take): Record<string, CombinedItem> {
  const takes = [take, ...pickupsOf(project, take.id)];
  const out: Record<string, CombinedItem> = {};
  for (const item of project.items) {
    let best: CombinedItem = { itemId: item.id, status: "missing" };
    for (const t of takes) {
      const c = t.coverage[item.id];
      if (!c) continue;
      if (RANK[c.status] > RANK[best.status]) best = { ...c, takeId: t.id, fromPickup: t.id !== take.id };
    }
    out[item.id] = best;
  }
  return out;
}

/** SPEC §5.7: first..last brand item in the take, ±2 s padding (LLM may refine). */
export function computeBrandSpan(items: MustSayItem[], cov: Coverage, durationMs?: number): { startMs: number; endMs: number } | null {
  const times: number[] = [];
  for (const i of items) {
    const c = cov[i.id];
    if (!c || c.status === "missing" || i.matchMode === "forbidden" || i.nonSpoken) continue;
    if (i.fromScript ?? /^s\d+-/.test(i.id)) continue; // the creator's own script points are not brand lines (brand bullets have fromScript: false)
    if (c.startMs !== undefined) times.push(c.startMs);
    if (c.endMs !== undefined) times.push(c.endMs);
  }
  if (!times.length) return null;
  const start = Math.max(0, Math.min(...times) - 2000);
  let end = Math.max(...times) + 2000;
  if (durationMs) end = Math.min(end, durationMs);
  return { startMs: start, endMs: end };
}

export type ReportItem = {
  id: string;
  kind: string;
  textRequired: string;
  required: boolean;
  matchMode: string;
  nonSpoken?: boolean;
  status: ItemCoverage["status"];
  startMs?: number;
  endMs?: number;
  evidenceQuote?: string;
  reason?: string;
  fromPickup?: boolean;
  snippetUrl?: string;
};

export type Report = {
  title: string;
  createdAt: string;
  takeIdx: number;
  durationMs?: number;
  brandSpan?: { startMs: number; endMs: number } | null;
  items: ReportItem[];
  markedDoneAnyway?: boolean;
};

export function buildReport(project: Project, take: Take): Report {
  const combined = combinedCoverage(project, take);
  return {
    title: project.title,
    createdAt: new Date().toISOString(),
    takeIdx: take.idx,
    durationMs: take.durationMs,
    brandSpan: take.brandSpan,
    markedDoneAnyway: take.markedDoneAnyway,
    items: project.items.map((i) => {
      const c = combined[i.id];
      return {
        id: i.id,
        kind: i.kind,
        textRequired: i.textRequired,
        required: i.required,
        matchMode: i.matchMode,
        nonSpoken: i.nonSpoken,
        status: c.status,
        startMs: c.fromPickup ? undefined : c.startMs,
        endMs: c.fromPickup ? undefined : c.endMs,
        evidenceQuote: c.evidenceQuote,
        reason: c.reason,
        fromPickup: c.fromPickup,
      };
    }),
  };
}

/** Server-side: drop any evidence quote that isn't verbatim in its take's transcript. */
export function verifyReport(report: Report, project: Project, take: Take): Report {
  const texts = [take, ...pickupsOf(project, take.id)].map((t) => transcriptText(t.segments));
  return {
    ...report,
    items: report.items.map((it) => {
      if (!it.evidenceQuote) return it.status === "said" ? { ...it, status: "maybe", reason: "No verified quote" } : it;
      if (texts.some((t) => isVerbatim(it.evidenceQuote, t))) return it;
      return { ...it, status: it.status === "forbidden" ? "forbidden" : "maybe", evidenceQuote: undefined, reason: "Quote could not be verified" };
    }),
  };
}
