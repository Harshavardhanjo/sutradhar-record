"use client";
// The guided sample: one click, no mic, no camera, no login. A 90-second take replayed through the real
// OnCue engine, with one short caption per idea. See lib/replay.ts for what is real and what is scripted.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { SampleFrame, usePlayer } from "@/components/SampleFrame";
import { Logo } from "@/components/Logo";
import { STEPS, STOP_AT, TOTAL_MS, LINES, lineStart } from "@/lib/replay";
import { fmtMs } from "@/lib/match/transcript";
import { newDemoScriptProject, newProject, saveProject } from "@/lib/store/local";

const PICKUP_AT = lineStart(LINES.length - 1) - 900;

export default function SamplePage() {
  const router = useRouter();
  const { replay, snap, playing, setPlaying, seek } = usePlayer();
  const [started, setStarted] = useState(false);
  const stepIdx = STEPS.reduce((acc, s, i) => (snap.t >= s.at && (started || i === 0) ? i : acc), 0);
  const step = STEPS[stepIdx];
  const ended = snap.phase === "proof";

  const play = () => {
    if (ended) seek(0);
    setStarted(true);
    setPlaying(true);
  };
  const go = (i: number) => {
    const k = Math.max(0, Math.min(STEPS.length - 1, i));
    seek(k === STEPS.length - 1 ? TOTAL_MS : STEPS[k].at + (k === 0 ? 0 : 1));
    setStarted(true);
    if (k < STEPS.length - 1) setPlaying(true);
  };

  const tryVoice = () => {
    const p = newDemoScriptProject();
    saveProject(p);
    router.push(`/p/${p.id}/script`);
  };
  const ownScript = () => {
    const p = newProject({ mode: "script", title: "My video" });
    saveProject(p, { sync: false });
    router.push(`/p/${p.id}/script`);
  };
  const openLog = () => {
    const { project, takeId } = replay.toProject();
    saveProject(project, { sync: false });
    router.push(`/p/${project.id}/takes/${takeId}`);
  };

  const feed = [...snap.feed].reverse().slice(0, 7);

  return (
    <main className="mx-auto min-h-dvh max-w-[1440px] px-4 pb-10 pt-4 safe-top lg:px-8">
      <nav className="flex items-center justify-between py-2">
        <Link href="/" aria-label="OnCue home">
          <Logo />
        </Link>
        <div className="flex items-center gap-2 text-sm">
          <button onClick={tryVoice} className="hidden rounded-xl px-3 py-2 text-zinc-300 hover:bg-white/5 sm:block">
            Try it with your voice
          </button>
          <button onClick={ownScript} className="rounded-xl bg-zinc-100 px-3 py-2 font-semibold text-zinc-950 hover:bg-white">
            Start with my script
          </button>
        </div>
      </nav>

      <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
        <section aria-label="Sample take">
          <SampleFrame snap={snap} replay={replay} showPlay={!started} onPlay={play} onPickup={() => seek(PICKUP_AT)} />
          {/* chapter bar */}
          <div className="mt-3 flex gap-1" role="tablist" aria-label="Chapters">
            {STEPS.map((s, i) => {
              const end = STEPS[i + 1]?.at ?? TOTAL_MS + 1;
              const span = Math.max(1, end - s.at);
              const fill = i === STEPS.length - 1 ? (ended ? 1 : 0) : Math.max(0, Math.min(1, (snap.t - s.at) / span));
              return (
                <button
                  key={s.title}
                  role="tab"
                  aria-selected={i === stepIdx}
                  onClick={() => go(i)}
                  className="group flex-1 text-left"
                  style={{ flexGrow: i === STEPS.length - 1 ? 0.6 : span / 1000 }}
                  title={s.title}
                >
                  <span className="block h-1.5 overflow-hidden rounded-full bg-white/10 group-hover:bg-white/20">
                    <span className={`block h-full rounded-full ${i === stepIdx ? "bg-white" : "bg-white/60"}`} style={{ width: `${(started ? fill : 0) * 100}%` }} />
                  </span>
                  <span className={`mt-1.5 hidden truncate text-xs xl:block ${i === stepIdx ? "text-zinc-100" : "text-zinc-500"}`}>{s.title}</span>
                </button>
              );
            })}
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
            {!started ? (
              <>
                <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">Sample · 90 seconds · no mic needed</p>
                <h1 className="mt-2 text-2xl font-semibold tracking-tight">A creator films a sponsored vlog</h1>
                <p className="mt-2 leading-relaxed text-zinc-300">
                  Her script has five parts. NimbuFresh paid for a spot in part 3, with six lines she must say. OnCue listens while she shoots and
                  coaches her live, right under the lens.
                </p>
                <button onClick={play} className="mt-4 w-full rounded-xl bg-red-500 py-3 font-semibold text-white hover:bg-red-600">
                  ▶ Play the sample
                </button>
              </>
            ) : (
              <>
                <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">
                  {stepIdx + 1} of {STEPS.length}
                </p>
                <h2 key={step.title} className="rise mt-2 text-2xl font-semibold tracking-tight">
                  {step.title}
                </h2>
                <p key={step.body} className="rise mt-2 min-h-[6.5rem] leading-relaxed text-zinc-300">
                  {step.body}
                </p>
                <div className="mt-4 flex items-center gap-2">
                  <button onClick={() => go(stepIdx - 1)} disabled={stepIdx === 0} className="rounded-xl border border-zinc-700 px-3 py-2.5 text-sm hover:border-zinc-500 disabled:opacity-40" aria-label="Previous chapter">
                    ‹ Back
                  </button>
                  <button
                    onClick={() => (playing ? setPlaying(false) : play())}
                    className="flex-1 rounded-xl bg-zinc-100 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-white"
                  >
                    {playing ? "❚❚ Pause" : ended ? "↺ Watch again" : "▶ Play"}
                  </button>
                  <button onClick={() => go(stepIdx + 1)} disabled={stepIdx === STEPS.length - 1} className="rounded-xl border border-zinc-700 px-3 py-2.5 text-sm hover:border-zinc-500 disabled:opacity-40" aria-label="Next chapter">
                    Next ›
                  </button>
                </div>
              </>
            )}
          </div>

          {ended ? (
            <div className="rise space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
              <p className="font-semibold">Now try it yourself</p>
              <button onClick={tryVoice} className="w-full rounded-xl bg-red-500 py-3 font-semibold text-white hover:bg-red-600">
                ● Try it with your voice
              </button>
              <button onClick={ownScript} className="w-full rounded-xl border border-zinc-700 py-3 font-semibold hover:border-zinc-500">
                Start with my own script
              </button>
              <button onClick={openLog} className="w-full py-2 text-sm text-zinc-300 underline-offset-4 hover:underline">
                Open this take&apos;s full log
              </button>
            </div>
          ) : (
            <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
              <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">What OnCue did</p>
              {feed.length === 0 ? (
                <p className="mt-3 text-sm text-zinc-500">Every tick, nudge and warning shows up here as it happens.</p>
              ) : (
                <ul className="mt-3 space-y-2.5">
                  {feed.map((f) => (
                    <li key={`${f.t}-${f.text}`} className="rise grid grid-cols-[3.2rem_1.2rem_1fr] items-baseline gap-1 text-sm">
                      <span className="font-mono text-xs tabular text-zinc-500">{fmtMs(Math.max(0, f.t > STOP_AT + 5200 ? f.t - STOP_AT - 5200 : f.t))}</span>
                      <span
                        className={
                          f.tone === "said" ? "text-emerald-400" : f.tone === "maybe" ? "text-amber-400" : f.tone === "back" ? "text-sky-400" : f.tone === "stop" ? "text-red-400" : "text-zinc-400"
                        }
                      >
                        {f.icon}
                      </span>
                      <span className="min-w-0">
                        <span className="text-zinc-100">{f.text}</span>
                        {f.how && <span className="block text-xs text-zinc-500">{f.how}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          <p className="px-1 text-xs leading-relaxed text-zinc-500">
            A replay through the real matcher. Lines judged on meaning use recorded AI answers, so it plays the same every time and needs no
            network. The creator is an illustration.
          </p>
        </aside>
      </div>
    </main>
  );
}
