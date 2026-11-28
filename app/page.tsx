"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { listProjects, newDemoProject, newProject, saveProject } from "@/lib/store/local";
import { newSampleProject } from "@/lib/sample";
import type { Project } from "@/lib/types";

export default function Home() {
  const router = useRouter();
  const [recent, setRecent] = useState<Project[]>([]);
  useEffect(() => setRecent(listProjects()), []);

  const startNew = () => {
    const p = newProject();
    saveProject(p, { sync: false });
    router.push(`/p/${p.id}/brief`);
  };
  const startDemo = () => {
    const p = newDemoProject();
    saveProject(p);
    router.push(`/p/${p.id}/checklist`);
  };

  const openSample = () => {
    const { project, takeId } = newSampleProject();
    saveProject(project, { sync: false });
    router.push(`/p/${project.id}/takes/${takeId}`);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 py-8 safe-top">
      <header className="space-y-3 pt-4">
        <div className="flex items-center gap-2 text-sm font-medium tracking-wide text-amber-300">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-xs font-black text-zinc-950">✓</span>
          SUTRADHAR RECORD
        </div>
        <h1 className="text-3xl font-bold leading-tight">Never miss a paid line.</h1>
        <p className="text-zinc-300">
          Paste or speak your brand brief. Record your video normally. Sutradhar listens, ticks off every must-say line in your own words —
          Hinglish chalega — and warns you before you stop: <em className="text-amber-200">&ldquo;promo code abhi tak nahi bola.&rdquo;</em>
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <Button onClick={startDemo} className="min-h-14 text-lg">
          ▶ Try the demo
        </Button>
        <Button onClick={startNew} variant="secondary" className="min-h-14 text-lg">
          + New brand video
        </Button>
        <button onClick={openSample} className="text-sm text-sky-300 underline">
          No mic? See a finished sample take →
        </button>
        <p className="text-center text-xs text-zinc-500">No login. The demo loads a sample brief (NimbuFresh, fictional).</p>
      </div>

      <Card className="space-y-2 text-sm text-zinc-300">
        <p className="font-semibold text-zinc-100">How it works</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Brief → checklist of must-say lines and never-say claims, quoted from the brief.</li>
          <li>Record. A thin HUD ticks lines ✓ as you say them. Silent — no interruptions.</li>
          <li>Stop. Missed something? Record a 10-second pickup.</li>
          <li>Get a take log for your editor and a proof page for the brand.</li>
        </ol>
        <p className="pt-1 text-xs text-zinc-500">
          ✓ said · ? maybe (we show what we heard) · ✗ not said · ⚠ forbidden claim said. We only tick ✓ with strong evidence.
        </p>
      </Card>

      {recent.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-sm font-semibold text-zinc-400">Your projects (on this device)</h2>
          {recent.slice(0, 6).map((p) => (
            <Link
              key={p.id}
              href={p.items.length ? `/p/${p.id}/checklist` : `/p/${p.id}/brief`}
              className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3"
            >
              <span className="truncate">{p.title}</span>
              <span className="text-xs text-zinc-500">{p.takes.filter((t) => !t.parentTakeId).length} takes</span>
            </Link>
          ))}
        </section>
      )}

      <footer className="mt-auto space-y-1 pt-6 text-xs text-zinc-500">
        <p>Video stays on your phone. Audio is sent for transcription only.</p>
        <p>
          <Link href="/test" className="underline">
            Mic test
          </Link>{" "}
          · Built for India Runs on Voice.
        </p>
      </footer>
    </main>
  );
}
