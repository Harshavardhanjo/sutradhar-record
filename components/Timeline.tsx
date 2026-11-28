"use client";
import type { Beat, Coverage, MustSayItem } from "@/lib/types";
import { fmtMs } from "@/lib/match/transcript";

const DOT: Record<string, string> = { said: "bg-emerald-400", maybe: "bg-amber-300", forbidden: "bg-red-500", missing: "bg-zinc-600" };

export function Timeline({
  durationMs,
  items,
  coverage,
  brandSpan,
  beats,
  beatEvents,
  onSeek,
}: {
  durationMs: number;
  items: MustSayItem[];
  coverage: Coverage;
  brandSpan?: { startMs: number; endMs: number } | null;
  beats: Beat[];
  beatEvents?: { beatId: string; atMs: number }[];
  onSeek?: (ms: number) => void;
}) {
  const d = Math.max(durationMs, 1000);
  const pct = (ms: number) => `${Math.min(100, Math.max(0, (ms / d) * 100))}%`;
  const marks = items
    .map((i) => ({ i, c: coverage[i.id] }))
    .filter(({ c }) => c && c.status !== "missing" && c.startMs !== undefined && !c.reason?.includes("pickup"));
  return (
    <div className="space-y-1">
      <div className="relative h-12 w-full overflow-hidden rounded-lg bg-zinc-800">
        {brandSpan && (
          <div
            className="absolute inset-y-0 bg-amber-400/25 ring-1 ring-amber-400/60"
            style={{ left: pct(brandSpan.startMs), width: `calc(${pct(brandSpan.endMs)} - ${pct(brandSpan.startMs)})` }}
            title="Brand section"
          />
        )}
        {(beatEvents ?? []).map((e, k) => (
          <div key={k} className="absolute top-0 h-3 border-l border-zinc-500" style={{ left: pct(e.atMs) }}>
            <span className="ml-0.5 text-[9px] text-zinc-400">{beats.find((b) => b.id === e.beatId)?.title}</span>
          </div>
        ))}
        {marks.map(({ i, c }) => (
          <button
            key={i.id}
            onClick={() => onSeek?.(c!.startMs!)}
            className={`absolute bottom-2 h-4 w-4 -translate-x-1/2 rounded-full border-2 border-zinc-900 ${DOT[c!.status]}`}
            style={{ left: pct(c!.startMs!) }}
            title={`${i.textRequired} @ ${fmtMs(c!.startMs)}`}
            aria-label={`${i.textRequired} at ${fmtMs(c!.startMs)}`}
          />
        ))}
      </div>
      <div className="flex justify-between text-[10px] text-zinc-500">
        <span>0:00</span>
        {brandSpan && (
          <span className="text-amber-300">
            brand section {fmtMs(brandSpan.startMs)}–{fmtMs(brandSpan.endMs)}
          </span>
        )}
        <span>{fmtMs(durationMs)}</span>
      </div>
    </div>
  );
}
