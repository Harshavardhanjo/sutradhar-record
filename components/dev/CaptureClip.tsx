"use client";
// N7: dev-only panel shown after a take when the record page is opened with ?capture=1 in `next dev`.
// Saves the take's 16 kHz audio plus a human-labelled expected result to fixtures/audio/ (gitignored).
// Renders nothing in a production build.
import { useState } from "react";
import { CLIP_LABELS, type ClipFile } from "@/lib/dev/clip";
import { CAPTURE_BUILD, MAX_CLIP_MS, captureOverLimit, capturedMs, capturedWav, captureRequested } from "@/lib/dev/capture";
import type { MustSayItem, Project, Take } from "@/lib/types";

type Label = (typeof CLIP_LABELS)[number] | "";

const clipId = () => {
  const d = new Date().toISOString().replace(/[-:T]/g, "").slice(0, 14);
  return `rc-${d}-${Math.random().toString(36).slice(2, 6)}`;
};

export function CaptureClip(props: { project: Project; take: Take; items: MustSayItem[]; language: string }) {
  if (!CAPTURE_BUILD || !captureRequested()) return null;
  return <Panel {...props} />;
}

function Panel({ project, take, items, language }: { project: Project; take: Take; items: MustSayItem[]; language: string }) {
  const spoken = items.filter((i) => !i.nonSpoken);
  const [labels, setLabels] = useState<Record<string, Label>>({});
  const [agreed, setAgreed] = useState(false);
  const [speaker, setSpeaker] = useState("");
  const [commitOk, setCommitOk] = useState(false);
  const [note, setNote] = useState("");
  const [state, setState] = useState<{ busy?: boolean; msg?: string; err?: string }>({});
  const ms = capturedMs();
  const tooLong = captureOverLimit() || ms > MAX_CLIP_MS;
  const labelled = spoken.filter((i) => labels[i.id]).length;
  // every spoken line labelled: the eval can't check a ✓ on a line with no label (review of #8)
  const ready = agreed && speaker.trim().length > 0 && labelled === spoken.length && spoken.length > 0 && ms > 0 && !tooLong && !state.busy;

  const save = async () => {
    const wav = capturedWav();
    if (!wav) return setState({ err: "No audio was captured for this take." });
    const expected: ClipFile["expected"] = {};
    for (const [k, v] of Object.entries(labels)) if (v) expected[k] = v;
    const appResult: ClipFile["appResult"] = {};
    for (const i of spoken) appResult[i.id] = take.coverage[i.id]?.status ?? "missing";
    const meta: ClipFile = {
      version: 1,
      id: clipId(),
      capturedAt: new Date().toISOString(),
      durationMs: ms,
      sampleRate: 16_000,
      language,
      consent: { speakerAgreed: true, speaker: speaker.trim().slice(0, 40), commitOk },
      items: spoken.map((i) => ({ ...i })),
      confusions: project.confusions ?? [],
      expected,
      appResult,
      ...(note.trim() ? { note: note.trim().slice(0, 500) } : {}),
    };
    const fd = new FormData();
    fd.append("wav", wav, `${meta.id}.wav`);
    fd.append("meta", JSON.stringify(meta));
    setState({ busy: true });
    try {
      const res = await fetch("/api/dev/capture", { method: "POST", body: fd });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(j.error ?? `save failed (${res.status})`);
      setState({ msg: `Saved ${j.saved.join(" and ")}. Run npm run eval to replay it.` });
    } catch (e) {
      setState({ err: (e as Error).message });
    }
  };

  return (
    <div className="fixed inset-x-2 bottom-2 z-50 max-h-[70dvh] overflow-y-auto rounded-xl border-2 border-black bg-white p-3 text-sm text-black shadow-[4px_4px_0_#000] md:inset-x-auto md:right-4 md:w-[420px]">
      <p className="font-bold">Dev: save this take as a real-audio test clip</p>
      <p className="text-xs opacity-70">
        {(ms / 1000).toFixed(1)} s of 16 kHz audio. Saved to fixtures/audio/ (gitignored). Label what was really said, not what the app showed.
      </p>
      {tooLong && (
        <p className="mt-1 font-bold text-red-700">
          This take ran past {MAX_CLIP_MS / 60_000} minutes, the clip limit, so only its start was kept and it can&apos;t be saved. Record a shorter take.
        </p>
      )}
      <label className="mt-2 flex items-start gap-2">
        <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
        <span>The speaker agreed to this recording being kept for testing.</span>
      </label>
      <input
        className="mt-1 w-full rounded border border-black px-2 py-1"
        placeholder="Speaker initials or alias (not a full name)"
        maxLength={40}
        value={speaker}
        onChange={(e) => setSpeaker(e.target.value)}
      />
      <label className="mt-1 flex items-start gap-2">
        <input type="checkbox" checked={commitOk} onChange={(e) => setCommitOk(e.target.checked)} />
        <span>They also agreed to it being committed to git (you still move it to fixtures/audio/consented/ by hand).</span>
      </label>
      <div className="mt-2 space-y-1">
        {spoken.map((i) => (
          <div key={i.id} className="flex items-center justify-between gap-2">
            <span className="truncate" title={i.textRequired}>
              {i.textRequired}
            </span>
            <select
              className="rounded border border-black px-1 py-0.5"
              value={labels[i.id] ?? ""}
              onChange={(e) => setLabels((l) => ({ ...l, [i.id]: e.target.value as Label }))}
            >
              <option value="">not scored</option>
              {CLIP_LABELS.map((l) => (
                <option key={l} value={l}>
                  {l}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
      <input className="mt-2 w-full rounded border border-black px-2 py-1" placeholder="Note (room, noise, phone)" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="mt-2 w-full rounded border-2 border-black bg-yellow-300 px-3 py-1 font-bold disabled:opacity-40" disabled={!ready} onClick={save}>
        {state.busy ? "Saving…" : `Save clip (${labelled} of ${spoken.length} labelled)`}
      </button>
      {state.msg && <p className="mt-1 text-emerald-700">{state.msg}</p>}
      {state.err && <p className="mt-1 text-red-700">{state.err}</p>}
    </div>
  );
}
