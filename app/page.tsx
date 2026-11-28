"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button, Card } from "@/components/ui";
import { listProjects, newDemoScriptProject, newProject, saveProject } from "@/lib/store/local";
import { newSampleProject } from "@/lib/sample";
import type { Project } from "@/lib/types";

export default function Home() {
  const router = useRouter();
  const [recent, setRecent] = useState<Project[]>([]);
  useEffect(() => setRecent(listProjects()), []);

  const startNew = () => {
    const p = newProject({ mode: "script", title: "My video" });
    saveProject(p, { sync: false });
    router.push(`/p/${p.id}/script`);
  };
  const startDemo = () => {
    const p = newDemoScriptProject();
    saveProject(p);
    router.push(`/p/${p.id}/script`);
  };

  const openSample = () => {
    const { project, takeId } = newSampleProject();
    saveProject(project, { sync: false });
    router.push(`/p/${project.id}/takes/${takeId}`);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-6 px-5 py-8 safe-top lg:max-w-2xl">
      <header className="space-y-3 pt-4">
        <div className="flex items-center gap-2 text-sm font-medium tracking-wide text-amber-300">
          <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-amber-400 text-xs font-black text-zinc-950">✓</span>
          SUTRADHAR RECORD
        </div>
        <h1 className="text-3xl font-bold leading-tight">Your script, live while you shoot.</h1>
        <p className="text-zinc-300">
          Paste or speak your script. While you record, Sutradhar follows which segment you&apos;re in and ticks off each pointer as you say it, in
          your own words — English or Tanglish. Before you stop, it warns you:{" "}
          <em className="text-amber-200">&ldquo;you haven&apos;t said the promo code yet.&rdquo;</em>
        </p>
      </header>

      <div className="flex flex-col gap-3">
        <Button onClick={startDemo} className="min-h-14 text-lg">
          ▶ Try the demo
        </Button>
        <Button onClick={startNew} variant="secondary" className="min-h-14 text-lg">
          + Record with my script
        </Button>
        <button onClick={openSample} className="text-sm text-sky-300 underline">
          No mic? See a finished sample take →
        </button>
        <p className="text-center text-xs text-zinc-500">No login. The demo loads a sample vlog script with a NimbuFresh brand segment (fictional).</p>
      </div>

      <Card className="space-y-2 text-sm text-zinc-300">
        <p className="font-semibold text-zinc-100">How it works</p>
        <ol className="list-decimal space-y-1 pl-5">
          <li>Your script → segments (Hook, Story, Brand…) with the pointers you must hit. You choose where the brand segment goes.</li>
          <li>Add the brand&apos;s brief: its must-says and never-says land in your brand segment.</li>
          <li>Record. The screen shows the segment you&apos;re in and ticks pointers ✓ as you say them. Silent — no interruptions.</li>
          <li>Stop. Missed something? Record a 10-second pickup. Get a take log for your editor and a proof page for the brand.</li>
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
              href={p.mode === "script" ? `/p/${p.id}/script` : p.items.length ? `/p/${p.id}/checklist` : `/p/${p.id}/brief`}
              className="flex items-center justify-between rounded-xl border border-zinc-800 bg-zinc-900/60 px-4 py-3"
            >
              <span className="truncate">{p.title}</span>
              <span className="text-xs text-zinc-500">{p.takes.filter((t) => !t.parentTakeId).length} takes</span>
            </Link>
          ))}
        </section>
      )}

      <footer className="mt-auto space-y-1 pt-6 text-xs text-zinc-500">
        <p>Video stays on your device. Audio is sent for transcription only. Works best on a laptop with your camera plugged in; phones work too.</p>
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
