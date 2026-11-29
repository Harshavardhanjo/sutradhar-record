"use client";
// N4: in the take log, keep this take for its part, and download the part's editor markers (Resolve EDL and
// Premiere XML), timed on the part's kept take.
import { useState } from "react";
import { Button } from "@/components/ui";
import { download } from "@/lib/exports";
import { DEFAULT_FPS, FPS_OPTIONS, partEditorFiles } from "@/lib/editorExport";
import { keptTake } from "@/lib/takes";
import type { Project, Take } from "@/lib/types";

export function KeepTakeControl({ project, take, onKeep }: { project: Project; take: Take; onKeep: () => void }) {
  if (!take.partId || take.parentTakeId) return null;
  const kept = keptTake(project, take.partId);
  if (take.keep)
    return (
      <p className="text-sm font-semibold text-emerald-400" role="status">
        ✓ Kept for this part
      </p>
    );
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button variant="secondary" className="min-h-9 px-3" onClick={onKeep}>
        Keep this take
      </Button>
      <span className="text-xs text-zinc-400">{kept ? `Take ${kept.idx} is kept for this part now.` : "No take is kept for this part yet."}</span>
    </div>
  );
}

/** Download buttons for one part's marker files. Uses the part's kept take, or `fallback` when none is kept. */
/** Frame-rate picker for the marker files: markers must be timed at the footage's own frame rate. */
function FpsSelect({ fps, onChange, className }: { fps: number; onChange: (fps: number) => void; className?: string }) {
  return (
    <select
      value={fps}
      onChange={(e) => onChange(Number(e.target.value))}
      aria-label="Frame rate of the footage"
      className={`min-h-9 cursor-pointer rounded-lg border border-zinc-700 bg-zinc-900 px-2 text-sm text-zinc-100 ${className ?? ""}`}
    >
      {FPS_OPTIONS.map((r) => (
        <option key={r} value={r}>
          {r === 29.97 ? "29.97 fps (drop-frame)" : `${r} fps`}
        </option>
      ))}
    </select>
  );
}

export function EditorMarkerButtons({ project, fallback, compact }: { project: Project; fallback: Take; compact?: boolean }) {
  const [fps, setFps] = useState<number>(DEFAULT_FPS);
  if (!fallback.partId) return null;
  const t = keptTake(project, fallback.partId) ?? fallback;
  const save = (k: 0 | 1) => {
    const f = partEditorFiles(project, t, { fps })[k];
    download(f.name, f.content, f.type);
  };
  if (compact)
    return (
      <span className="inline-flex flex-wrap items-center gap-3 text-sm">
        <span className="text-zinc-400">Markers, take {t.idx}:</span>
        <FpsSelect fps={fps} onChange={setFps} />
        <button className="font-bold underline underline-offset-4" onClick={() => save(0)}>
          Resolve (EDL)
        </button>
        <button className="font-bold underline underline-offset-4" onClick={() => save(1)}>
          Premiere (XML)
        </button>
      </span>
    );
  return (
    <div className="space-y-2">
      <p className="text-sm font-semibold">Editor markers for this part · take {t.idx}{t.keep ? " (kept)" : ""}</p>
      <label className="flex flex-wrap items-center gap-2 text-sm text-zinc-400">
        Footage frame rate
        <FpsSelect fps={fps} onChange={setFps} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="secondary" onClick={() => save(0)}>
          Resolve markers (EDL)
        </Button>
        <Button variant="secondary" onClick={() => save(1)}>
          Premiere markers (XML)
        </Button>
      </div>
      <p className="text-xs text-zinc-500">
        Resolve: in the Media Pool, right-click the timeline → Timelines → Import → Timeline Markers from EDL. Premiere: File → Import the XML; it opens as a
        sequence with the markers. Timed at {fps} fps from the start of the take; pick your footage&apos;s frame rate (phones often record 29.97).
      </p>
    </div>
  );
}
