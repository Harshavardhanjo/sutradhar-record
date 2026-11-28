"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui";
import { listProjects, newDemoScriptProject, newProject, saveProject } from "@/lib/store/local";
import { newSampleProject } from "@/lib/sample";
import type { Project } from "@/lib/types";

// The hero is the product itself: a cue card being ticked off as the creator talks.
const HERO_LINES = [
  { text: "It's 40 degrees and I'm heading to practice", state: "said" },
  { text: "How I stay fit in this heat", state: "said" },
  { text: "This video is sponsored by NimbuFresh", state: "said" },
  { text: "Use code NIMBU20 for 20% off", state: "heard" },
  { text: "Link in the description", state: "todo" },
] as const;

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
    <main className="mx-auto min-h-dvh max-w-5xl px-5 pb-10 pt-6 safe-top lg:px-10">
      <nav className="flex items-center justify-between py-2">
        <span className="flex items-center gap-2 text-[15px] font-semibold">
          <span className="inline-block h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden />
          OnCue
        </span>
        <Link href="/test" className="text-sm text-zinc-400 underline-offset-4 hover:underline">
          Mic check
        </Link>
      </nav>

      <section className="grid items-center gap-10 py-10 lg:grid-cols-[1.1fr_1fr] lg:py-16">
        <div className="space-y-6">
          <h1 className="text-[2.6rem] font-bold leading-[1.02] tracking-tight lg:text-[3.6rem]" style={{ fontStretch: "82%" }}>
            Shoot from your script. OnCue keeps your place.
          </h1>
          <p className="max-w-[34rem] text-lg leading-relaxed text-zinc-300">
            While you record, it follows which part of your script you&apos;re in, ticks off each point as you say it in your own words, and tells you
            what you missed before you wrap, including the lines a brand paid for.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={startDemo} variant="record" className="min-h-12 px-6 text-base">
              Try the demo
            </Button>
            <Button onClick={startNew} variant="secondary" className="min-h-12 px-6 text-base">
              Start with my script
            </Button>
          </div>
          <p className="text-sm text-zinc-500">
            No sign-up. The demo is a summer vlog with a sponsored segment.{" "}
            <button onClick={openSample} className="text-zinc-300 underline underline-offset-4">
              No mic? Open a finished take
            </button>
          </p>
        </div>

        {/* cue card */}
        <figure className="index-card ruled relative mx-auto w-full max-w-md rounded-sm px-6 pb-6 pt-4 lg:rotate-[0.6deg]">
          <figcaption className="flex items-baseline justify-between pb-3">
            <span className="text-xl font-bold" style={{ fontStretch: "82%" }}>
              <span className="mr-2 text-zinc-500">3</span>Brand
            </span>
            <span className="flex items-center gap-1.5 text-xs font-medium text-red-500">
              <span className="h-2 w-2 animate-pulse rounded-full bg-red-500" /> Recording 02:14
            </span>
          </figcaption>
          <ul className="font-script text-[15px] leading-8">
            {HERO_LINES.map((l, i) => (
              <li key={l.text} className="flex items-start gap-3">
                <span
                  className={`mt-1.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2 text-[12px] font-bold ${
                    l.state === "said" ? "pop border-emerald-400 text-emerald-400" : "border-zinc-600 text-transparent"
                  }`}
                  style={{ animationDelay: `${0.4 + i * 0.5}s`, animationFillMode: "backwards" }}
                >
                  ✓
                </span>
                <span className={l.state === "said" ? "text-zinc-500" : l.state === "heard" ? "highlight text-zinc-100" : "text-zinc-100"}>{l.text}</span>
              </li>
            ))}
          </ul>
          <p className="mt-4 border-t border-zinc-800 pt-3 text-sm text-zinc-400">Up next: call to action</p>
        </figure>
      </section>

      <section className="grid gap-8 border-t border-zinc-800 py-10 md:grid-cols-3">
        <div className="space-y-2">
          <h2 className="font-semibold">Your script, your segments</h2>
          <p className="text-zinc-400">Paste or speak it. Each part (hook, story, the sponsor bit, call to action) becomes a card with the points you want to hit.</p>
        </div>
        <div className="space-y-2">
          <h2 className="font-semibold">It listens while you shoot</h2>
          <p className="text-zinc-400">
            Talk naturally, in English or Tanglish. Points tick off as you make them. Drift off script and it quietly shows where to pick up.
          </p>
        </div>
        <div className="space-y-2">
          <h2 className="font-semibold">Nothing missed at the wrap</h2>
          <p className="text-zinc-400">Before you pack up you see what&apos;s left, record a ten-second pickup, and hand your editor a marked-up take log.</p>
        </div>
      </section>

      {recent.length > 0 && (
        <section className="border-t border-zinc-800 py-8">
          <h2 className="pb-3 font-semibold">On this device</h2>
          <ul className="divide-y divide-zinc-800 border-y border-zinc-800">
            {recent.slice(0, 6).map((p) => (
              <li key={p.id}>
                <Link
                  href={p.mode === "script" ? `/p/${p.id}/script` : p.items.length ? `/p/${p.id}/checklist` : `/p/${p.id}/brief`}
                  className="flex items-center justify-between py-3 hover:text-zinc-300"
                >
                  <span className="truncate">{p.title}</span>
                  <span className="shrink-0 pl-4 text-sm text-zinc-500">
                    {p.takes.filter((t) => !t.parentTakeId).length} {p.takes.filter((t) => !t.parentTakeId).length === 1 ? "take" : "takes"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <footer className="border-t border-zinc-800 pt-6 text-sm text-zinc-500">
        Works best on a laptop with your camera plugged in; phones work too. Your video never leaves your device. Only audio is sent for
        transcription.
      </footer>
    </main>
  );
}
