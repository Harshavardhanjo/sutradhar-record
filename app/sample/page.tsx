"use client";
// The guided samples: one click, no mic, no camera, no login. Both show a shoot part by part, the way OnCue
// is used: pick a part, get cued through it, a verdict after each take.
//   1. A real creator: a real, unedited CC BY YouTube video, three part takes.
//   2. A brand deal: an animated NimbuFresh take (made-up brand), with a wrong promo code and a retake.
// See lib/replay.ts for what is real and what is recorded.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { CALLOUTS, SampleFrame, usePlayer } from "@/components/SampleFrame";
import { cueOf } from "@/components/hud";
import { Logo } from "@/components/Logo";
import type { SampleDef } from "@/lib/replay";
import { REAL } from "@/lib/samples/real";
import { NIMBU } from "@/lib/samples/nimbu";
import { fmtMs } from "@/lib/match/transcript";
import { newDemoScriptProject, newProject, saveProject } from "@/lib/store/local";

const SAMPLES = [REAL, NIMBU];

export default function SamplePage() {
  const router = useRouter();
  const [which, setWhich] = useState(0);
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
  return (
    <main className="mx-auto min-h-dvh max-w-[1440px] px-4 pb-10 pt-4 safe-top lg:px-8">
      <nav className="flex items-center justify-between gap-3 py-2">
        <Link href="/" aria-label="OnCue home">
          <Logo />
        </Link>
        <div className="flex items-center gap-1 rounded-xl border border-zinc-800 p-1 text-sm" role="tablist" aria-label="Samples">
          {SAMPLES.map((s, i) => (
            <button
              key={s.key}
              role="tab"
              aria-selected={which === i}
              onClick={() => setWhich(i)}
              className={`rounded-lg px-3 py-1.5 ${which === i ? "bg-zinc-100 font-semibold text-zinc-950" : "text-zinc-400 hover:text-zinc-100"}`}
            >
              <span className="font-mono text-xs opacity-60">{i + 1}</span> {s.label}
            </button>
          ))}
        </div>
        <button onClick={ownScript} className="hidden rounded-xl bg-zinc-100 px-3 py-2 text-sm font-semibold text-zinc-950 hover:bg-white md:block">
          Start with my script
        </button>
      </nav>
      <SamplePlayer key={SAMPLES[which].key} def={SAMPLES[which]} next={which < SAMPLES.length - 1 ? () => setWhich(which + 1) : undefined} tryVoice={tryVoice} ownScript={ownScript} />
    </main>
  );
}

function SamplePlayer({ def, next, tryVoice, ownScript }: { def: SampleDef; next?: () => void; tryVoice: () => void; ownScript: () => void }) {
  const router = useRouter();
  const { replay, snap, playing, play, pause, seek, yt } = usePlayer(def);
  const [started, setStarted] = useState(false);
  const steps = def.steps;
  const stepIdx = steps.reduce((acc, s, i) => (snap.t >= s.at && (started || i === 0) ? i : acc), 0);
  const step = steps[stepIdx];
  const ended = snap.phase === "proof";

  const start = () => {
    setStarted(true);
    play();
  };
  const go = (i: number) => {
    const k = Math.max(0, Math.min(steps.length - 1, i));
    setStarted(true);
    if (k === 0) {
      seek(def.takes[0].start);
      play();
      return;
    }
    seek(steps[k].at);
    if (k < steps.length - 1) play();
    else pause();
  };
  const openLog = () => {
    const { project, takeId } = replay.toProject();
    saveProject(project, { sync: false });
    router.push(`/p/${project.id}/takes/${takeId}`);
  };
  const feed = [...snap.feed].reverse().slice(0, 7);
  // feed times are shown within their take, like the take timer
  const takeStartFor = (t: number) => [...def.takes].reverse().find((k) => t >= k.start)?.start ?? 0;

  return (
    <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-6">
      <section aria-label="Sample shoot">
        <p className="mb-2 flex flex-wrap items-baseline gap-x-2 px-1">
          <span className="text-sm font-semibold text-zinc-100">{def.who.name === "The creator" ? "The creator's" : `${def.who.name}'s`} screen while {def.who.they} records</span>
          <span className="text-xs text-zinc-500">what OnCue shows {def.who.they === "she" ? "her" : def.who.they === "he" ? "him" : "them"} under the camera lens</span>
        </p>
        <SampleFrame snap={snap} replay={replay} ytRef={yt} showPlay={!started} onPlay={start} />
        <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 px-1 text-xs text-zinc-500">
          {CALLOUTS.map((c, i) => (
            <span key={c}>
              <span className="mr-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-sky-400 text-[10px] font-bold text-zinc-950">{i + 1}</span>
              {c}
            </span>
          ))}
        </p>
        {/* what the creator is saying, for people watching the sample (never on the creator's own screen) */}
        <div className="mt-3 rounded-2xl border border-zinc-800 bg-zinc-900/70 px-4 py-3">
          <p className="flex items-baseline justify-between gap-3">
            <span className="text-sm font-semibold text-zinc-100">What {def.who.name === "The creator" ? "she" : def.who.name} is saying</span>
            <span className="text-xs text-zinc-500">live, as OnCue hears it · <span className="rounded bg-emerald-400/20 px-1 text-emerald-300">green</span> = words that ticked a point</span>
          </p>
          <p className="mt-1.5 min-h-[3.4rem] text-base leading-relaxed text-zinc-200 lg:text-lg">
            {snap.spoken.length === 0 ? (
              <span className="text-zinc-600">{snap.checking ? "Not recording yet: the before-you-start check is on screen." : snap.phase === "verdict" ? "Stopped. The verdict is on screen." : "Press play: her words appear here as she talks."}</span>
            ) : (
              snap.spoken.map((w, i) => (
                <span key={i}>
                  <span className={w.hit ? "rounded bg-emerald-400/20 text-emerald-200" : i < snap.spoken.length - 24 ? "text-zinc-500" : ""}>{w.w}</span>
                  {w.last && w.hit && (
                    <span className="pop mx-1 inline-block rounded-full bg-emerald-400 px-2 align-middle text-xs font-semibold text-zinc-950">
                      ✓ {(() => {
                        const it = replay.project.items.find((x) => x.id === w.hit);
                        return it ? cueOf(it) : "";
                      })()}
                    </span>
                  )}{" "}
                </span>
              ))
            )}
          </p>
        </div>
        {/* chapter bar */}
        <div className="mt-2 flex gap-1" role="tablist" aria-label="Chapters">
          {steps.map((s, i) => {
            const end = steps[i + 1]?.at ?? def.total + 1;
            const span = Math.max(1, end - s.at);
            const fill = i === steps.length - 1 ? (ended ? 1 : 0) : Math.max(0, Math.min(1, (snap.t - s.at) / span));
            return (
              <button key={s.title} role="tab" aria-selected={i === stepIdx} onClick={() => go(i)} className="group min-w-0 flex-1 text-left" title={s.title}>
                <span className="block h-1.5 overflow-hidden rounded-full bg-white/10 group-hover:bg-white/20">
                  <span className={`block h-full rounded-full ${i === stepIdx ? "bg-white" : "bg-white/60"}`} style={{ width: `${(started ? fill : 0) * 100}%` }} />
                </span>
                <span className={`mt-1.5 hidden truncate text-xs xl:block ${i === stepIdx ? "text-zinc-100" : "text-zinc-500"}`}>{s.title}</span>
              </button>
            );
          })}
        </div>
        {def.video && (
          <p className="mt-3 text-xs text-zinc-500">
            Video:{" "}
            <a href={def.video.credit.url} target="_blank" rel="noreferrer" className="text-zinc-300 underline underline-offset-2 hover:text-white">
              &ldquo;{def.video.credit.title}&rdquo;
            </a>{" "}
            by {def.video.credit.channel}, {def.video.credit.licence}, played from YouTube and unchanged; three uncut stretches are treated as three part takes.
            OnCue&apos;s overlay is added on top, and the plan is ours, written as the creator&apos;s notes. Not affiliated with or endorsed by the creator.
          </p>
        )}
      </section>

      <aside className="flex flex-col gap-4">
        <div className="rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
          {!started ? (
            <>
              <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">{def.intro.kicker}</p>
              <h1 className="mt-2 text-2xl font-semibold tracking-tight">{def.intro.title}</h1>
              <p className="mt-2 leading-relaxed text-zinc-300">{def.intro.body}</p>
              <button onClick={start} className="mt-4 w-full rounded-xl bg-red-500 py-3 font-semibold text-white hover:bg-red-600">
                ▶ Play the sample
              </button>
            </>
          ) : (
            <>
              <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">
                {stepIdx + 1} of {steps.length}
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
                <button onClick={() => (playing ? pause() : ended ? go(0) : play())} className="flex-1 rounded-xl bg-zinc-100 py-2.5 text-sm font-semibold text-zinc-950 hover:bg-white">
                  {playing ? "❚❚ Pause" : ended ? "↺ Watch again" : "▶ Play"}
                </button>
                <button onClick={() => go(stepIdx + 1)} disabled={stepIdx === steps.length - 1} className="rounded-xl border border-zinc-700 px-3 py-2.5 text-sm hover:border-zinc-500 disabled:opacity-40" aria-label="Next chapter">
                  Next ›
                </button>
              </div>
            </>
          )}
        </div>

        {ended ? (
          <div className="rise space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
            {next ? (
              <>
                <p className="font-semibold">Next: a brand deal</p>
                <p className="text-sm text-zinc-400">The same flow on a sponsored part: brand lines in amber, a wrong promo code caught, and a retake.</p>
                <button onClick={next} className="w-full rounded-xl bg-zinc-100 py-3 font-semibold text-zinc-950 hover:bg-white">
                  Watch sample 2 ›
                </button>
              </>
            ) : (
              <p className="font-semibold">Now try it yourself</p>
            )}
            <button onClick={tryVoice} className="w-full rounded-xl bg-red-500 py-3 font-semibold text-white hover:bg-red-600">
              ● Try it with your voice
            </button>
            <button onClick={ownScript} className="w-full rounded-xl border border-zinc-700 py-3 font-semibold hover:border-zinc-500">
              Start with my own script
            </button>
            <button onClick={openLog} className="w-full py-2 text-sm text-zinc-300 underline-offset-4 hover:underline">
              Open these takes&apos; logs
            </button>
          </div>
        ) : (
          <div className="rounded-2xl border border-zinc-800 bg-zinc-900/60 p-5">
            <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">What OnCue did</p>
            {feed.length === 0 ? (
              <p className="mt-3 text-sm text-zinc-500">Every take, tick and verdict shows up here as it happens.</p>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {feed.map((f) => (
                  <li key={`${f.t}-${f.text}`} className="rise grid grid-cols-[3.2rem_1.2rem_1fr] items-baseline gap-1 text-sm">
                    <span className="font-mono text-xs tabular text-zinc-500">{fmtMs(Math.max(0, f.t - takeStartFor(f.t)))}</span>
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
        <p className="px-1 text-xs leading-relaxed text-zinc-500">{def.note}</p>
      </aside>
    </div>
  );
}
