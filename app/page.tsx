"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { SampleFrame, usePlayer } from "@/components/SampleFrame";
import { listProjects, newDemoScriptProject, newProject, saveProject } from "@/lib/store/local";
import { NIMBU } from "@/lib/samples/nimbu";
import type { Project } from "@/lib/types";

const FEATURES = [
  {
    k: "01",
    title: "Knows where you are",
    body: "Your script becomes parts (hook, story, the sponsor bit, call to action). OnCue follows you from part to part as you talk, and nudges you back when you drift.",
  },
  {
    k: "02",
    title: "Ticks as you talk",
    body: "Each point ticks off the moment you make it, in your own words, in English or Tanglish. Clear matches land instantly on the device; the AI judges the rest in about a second.",
  },
  {
    k: "03",
    title: "Strict on brand lines",
    body: "Codes, prices and links must match exactly. Miss one and it stays on screen. Before you pack up you see what's left, record a ten-second pickup, and send the brand proof.",
  },
];

export default function Home() {
  const router = useRouter();
  const [recent, setRecent] = useState<Project[]>([]);
  useEffect(() => setRecent(listProjects()), []);
  // the hero plays the sample's first half on a loop, muted, with no narration
  const { replay, snap } = usePlayer(NIMBU, { autoplay: true, loopAt: NIMBU.stopAt - 400 });

  const startNew = () => {
    const p = newProject({ mode: "script", title: "My video" });
    saveProject(p, { sync: false });
    router.push(`/p/${p.id}/script`);
  };
  const tryVoice = () => {
    const p = newDemoScriptProject();
    saveProject(p);
    router.push(`/p/${p.id}/script`);
  };

  return (
    <main className="min-h-dvh">
      <div className="mx-auto max-w-[1280px] px-5 pt-4 safe-top lg:px-10">
        <nav className="flex items-center justify-between py-2">
          <Logo />
          <div className="flex items-center gap-1 text-sm">
            <Link href="/test" className="rounded-xl px-3 py-2 text-zinc-400 hover:bg-white/5 hover:text-zinc-200">
              Mic check
            </Link>
            <Link href="/sample" className="rounded-xl px-3 py-2 text-zinc-200 hover:bg-white/5">
              Watch the sample
            </Link>
          </div>
        </nav>

        <section className="grid items-center gap-10 py-10 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.25fr)] lg:gap-14 lg:py-16">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.2em] text-red-400">A live teleprompter that listens</p>
            <h1 className="mt-4 text-[2.7rem] font-semibold leading-[1.02] tracking-[-0.035em] lg:text-[4.2rem]">
              Shoot your script.
              <br />
              <span className="text-zinc-500">Never miss a brand line.</span>
            </h1>
            <p className="mt-5 max-w-[34rem] text-lg leading-relaxed text-zinc-300">
              OnCue listens while you record. It knows which part of your script you&apos;re in, ticks off each point as you say it, and won&apos;t let
              you wrap until every line the brand paid for has landed.
            </p>
            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Link href="/sample" className="inline-flex min-h-12 items-center gap-2 rounded-xl bg-zinc-100 px-6 font-semibold text-zinc-950 hover:bg-white">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="currentColor" aria-hidden>
                  <path d="M7 4.5v15l13-7.5z" />
                </svg>
                Watch the 90-second sample
              </Link>
              <button onClick={tryVoice} className="inline-flex min-h-12 items-center gap-2 rounded-xl border border-zinc-700 px-6 font-semibold hover:border-zinc-500">
                <span className="h-2.5 w-2.5 rounded-full bg-red-500" aria-hidden />
                Try it with your voice
              </button>
            </div>
            <p className="mt-4 text-sm text-zinc-500">
              No sign-up.{" "}
              <button onClick={startNew} className="text-zinc-300 underline underline-offset-4 hover:text-white">
                Start with your own script
              </button>
            </p>
          </div>

          <Link href="/sample" aria-label="Watch the sample" className="block transition-transform hover:scale-[1.01]">
            <div className="rounded-[20px] bg-gradient-to-b from-white/10 to-white/0 p-px shadow-[0_30px_80px_-20px_rgba(0,0,0,.8)]">
              <SampleFrame snap={snap} replay={replay} />
            </div>
          </Link>
        </section>

        <section className="grid gap-px overflow-hidden rounded-2xl border border-zinc-800 bg-zinc-800 md:grid-cols-3">
          {FEATURES.map((f) => (
            <div key={f.k} className="bg-zinc-950 p-6 lg:p-8">
              <p className="font-mono text-xs text-zinc-500">{f.k}</p>
              <h2 className="mt-3 text-xl font-semibold tracking-tight">{f.title}</h2>
              <p className="mt-2 leading-relaxed text-zinc-400">{f.body}</p>
            </div>
          ))}
        </section>

        <section className="grid gap-6 py-14 md:grid-cols-[1fr_1.2fr] md:items-center">
          <h2 className="text-3xl font-semibold tracking-tight">Built for the way creators actually shoot.</h2>
          <ul className="space-y-3 text-zinc-300">
            <li className="flex gap-3">
              <span className="text-emerald-400">✓</span> Camera on top of the laptop: the cue sits right under the lens, so reading it looks like eye contact.
            </li>
            <li className="flex gap-3">
              <span className="text-emerald-400">✓</span> Your video never leaves your device. Only audio is sent for transcription.
            </li>
            <li className="flex gap-3">
              <span className="text-emerald-400">✓</span> Framing tips while you shoot: too close, too far, head cut off.
            </li>
          </ul>
        </section>

        {recent.length > 0 && (
          <section className="border-t border-zinc-800 py-8">
            <h2 className="pb-3 text-sm font-semibold text-zinc-400">On this device</h2>
            <ul className="divide-y divide-zinc-800 rounded-2xl border border-zinc-800">
              {recent.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link
                    href={p.mode === "script" ? `/p/${p.id}/script` : p.items.length ? `/p/${p.id}/checklist` : `/p/${p.id}/brief`}
                    className="flex items-center justify-between px-4 py-3 hover:bg-white/[.03]"
                  >
                    <span className="truncate">{p.title}</span>
                    <span className="shrink-0 pl-4 font-mono text-xs text-zinc-500">
                      {p.takes.filter((t) => !t.parentTakeId).length} {p.takes.filter((t) => !t.parentTakeId).length === 1 ? "take" : "takes"}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}

        <footer className="border-t border-zinc-800 py-6 text-sm text-zinc-500">OnCue · works best on a laptop with your camera plugged in; phones work too.</footer>
      </div>
    </main>
  );
}
