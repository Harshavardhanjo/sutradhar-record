"use client";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Card, ErrorBox, Spinner } from "@/components/ui";
import { VoiceInput } from "@/components/VoiceInput";
import { useProject } from "@/lib/store/local";
import type { Beat } from "@/lib/types";

const DEFAULT_BEATS: Beat[] = [
  { id: "b1", title: "Hook", cue: "First 10 seconds — why watch" },
  { id: "b2", title: "Story", cue: "Main story / first point" },
  { id: "b3", title: "Integration", cue: "Sponsor line, key claims, code, link", isIntegration: true },
  { id: "b4", title: "CTA", cue: "Like, subscribe, link in description" },
  { id: "b5", title: "Outro", cue: "Sign off" },
];

export default function PlanPage() {
  const { project: id } = useParams<{ project: string }>();
  const router = useRouter();
  const { project, update } = useProject(id);
  const [idea, setIdea] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!project) return <Spinner />;

  const run = async (instruction?: string) => {
    const theIdea = idea || project.idea || "";
    if (!theIdea.trim()) {
      setError("Tell us your video idea first — type or speak it.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const placement = project.brief?.rawText.match(/placement[^\n]*/i)?.[0];
      const res = await fetch("/api/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          idea: theIdea,
          items: project.items,
          placement,
          previous: instruction ? { beats: project.beats, integrationDraft: project.integrationDraft } : undefined,
          instruction,
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      update((p) => ({ ...p, idea: theIdea, beats: j.beats, integrationDraft: j.integrationDraft }));
    } catch (e) {
      setError((e as Error).message || "Couldn't plan right now.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-xl font-bold">Plan (optional)</h1>
        <p className="text-sm text-zinc-400">Speak your video idea. We&apos;ll suggest beats and draft the integration in your style. Beats show as a small cue while you record.</p>
      </div>

      <Card className="space-y-3">
        <textarea
          value={idea || project.idea || ""}
          onChange={(e) => setIdea(e.target.value)}
          placeholder="e.g. Chennai heat la cricket practice vlog, 8 minutes…"
          className="min-h-24 w-full rounded-xl border border-zinc-800 bg-zinc-950 p-3 text-[15px] outline-none focus:border-amber-400"
        />
        <VoiceInput compact label="Speak your idea" onText={(t) => setIdea((x) => (x ? `${x} ${t}` : t))} />
        <Button onClick={() => run()} disabled={busy} className="w-full">
          {busy ? "Planning…" : project.beats.length ? "Re-plan from idea" : "Suggest beats"}
        </Button>
      </Card>

      {error && <ErrorBox>{error}</ErrorBox>}
      {busy && <Spinner label="Thinking about your beats…" />}

      {project.beats.length > 0 && (
        <Card className="space-y-3">
          <p className="text-sm font-semibold">Beats</p>
          <ol className="space-y-2">
            {project.beats.map((b, i) => (
              <li key={b.id} className={`rounded-xl px-3 py-2 ${b.isIntegration ? "border border-amber-500/50 bg-amber-500/10" : "bg-zinc-800/60"}`}>
                <p className="text-sm font-semibold">
                  {i + 1}. {b.title} {b.isIntegration && <span className="text-xs text-amber-300">· brand integration</span>}
                </p>
                <p className="text-sm text-zinc-300">{b.cue}</p>
              </li>
            ))}
          </ol>
          {project.integrationDraft && (
            <div className="rounded-xl bg-zinc-950 p-3">
              <p className="mb-1 text-xs font-semibold uppercase text-zinc-500">Integration draft</p>
              <p className="whitespace-pre-wrap text-sm text-zinc-200">{project.integrationDraft}</p>
            </div>
          )}
          <VoiceInput compact label="Edit by voice (e.g. “make the integration shorter”)" onText={(t) => run(t)} />
        </Card>
      )}

      <div className="sticky bottom-0 -mx-4 mt-2 flex gap-2 border-t border-zinc-800 bg-zinc-950/95 px-4 pt-3 safe-bottom">
        <Button
          className="min-h-12 flex-1"
          onClick={() => {
            if (!project.beats.length) update((p) => ({ ...p, beats: DEFAULT_BEATS }));
            router.push(`/p/${id}/record`);
          }}
        >
          {project.beats.length ? "Go to recording" : "Skip and record"}
        </Button>
      </div>
    </div>
  );
}
