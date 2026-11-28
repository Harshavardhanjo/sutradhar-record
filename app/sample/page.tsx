"use client";
// The guided, hands-on walkthrough for judges. No mic, no camera, no login.
//   0. Read this first: the problem, what OnCue does, how to read the walkthrough.
//   1. A real creator: a real, unedited CC BY YouTube video, three part takes.
//   2. A brand deal: an animated NimbuFresh shoot (made-up brand), with a wrong promo code and a retake.
// The viewer drives it: it stops at every step until they press Continue, they click what the creator would
// click (fix the light, start the take, next part / retake), and they try the checks themselves.
// See lib/replay.ts for what is real and what is recorded.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { CALLOUTS, SampleFrame, usePlayer } from "@/components/SampleFrame";
import { CodeTry, MeaningTry } from "@/components/TryIt";
import { Logo } from "@/components/Logo";
import { IconArrowLeft, IconArrowRight, IconPause, IconPlay, IconRec, IconReplay } from "@/components/Icons";
import { cueOf } from "@/components/hud";
import type { SampleDef } from "@/lib/replay";
import { REAL } from "@/lib/samples/real";
import { NIMBU } from "@/lib/samples/nimbu";
import { fmtMs } from "@/lib/match/transcript";
import { newDemoScriptProject, newProject, saveProject } from "@/lib/store/local";

const SAMPLES = [REAL, NIMBU];
const BRIEFED = "oncue:briefed";

export default function SamplePage() {
  const router = useRouter();
  const [which, setWhich] = useState(0);
  const [briefed, setBriefed] = useState<boolean | null>(null);
  useEffect(() => setBriefed(sessionStorage.getItem(BRIEFED) === "1"), []);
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
        {briefed && (
          <div className="flex items-center gap-1 rounded-xl border border-zinc-800 p-1 text-sm" role="tablist" aria-label="Samples">
            {SAMPLES.map((s, i) => (
              <button
                key={s.key}
                role="tab"
                aria-selected={which === i}
                onClick={() => setWhich(i)}
                className={`min-h-11 rounded-lg px-3 ${which === i ? "bg-zinc-100 font-semibold text-zinc-950" : "text-zinc-400 hover:text-zinc-100"}`}
              >
                <span className="font-mono text-xs opacity-60">{i + 1}</span> {s.label}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 text-sm">
          {briefed && (
            <button onClick={() => setBriefed(false)} className="hidden min-h-11 rounded-xl px-3 text-zinc-400 hover:bg-white/5 hover:text-zinc-100 sm:block">
              Read the brief again
            </button>
          )}
          <button onClick={ownScript} className="hidden min-h-11 rounded-xl bg-zinc-100 px-4 font-semibold text-zinc-950 hover:bg-white md:block">
            Start with my script
          </button>
        </div>
      </nav>
      {briefed === false && (
        <ReadFirst
          onStart={() => {
            sessionStorage.setItem(BRIEFED, "1");
            setBriefed(true);
            window.scrollTo({ top: 0 });
          }}
        />
      )}
      {briefed && <SamplePlayer key={SAMPLES[which].key} def={SAMPLES[which]} next={which < SAMPLES.length - 1 ? () => setWhich(which + 1) : undefined} tryVoice={tryVoice} ownScript={ownScript} />}
    </main>
  );
}

/** Before the walkthrough: the problem and the product, so the walkthrough makes sense. */
function ReadFirst({ onStart }: { onStart: () => void }) {
  return (
    <article className="mx-auto mt-6 max-w-3xl space-y-8 pb-10">
      <header className="space-y-3">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-sky-300">For hackathon judges · please read this first · 2 minutes</p>
        <h1 className="text-4xl font-semibold leading-tight tracking-tight">OnCue: a teleprompter that listens</h1>
        <p className="text-lg leading-relaxed text-zinc-300">
          Please read this page all the way through before you start. The walkthrough after it is hands-on, and it makes much more sense once you
          know the problem it solves.
        </p>
      </header>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">The problem</h2>
        <ul className="space-y-2 leading-relaxed text-zinc-300">
          <li>
            <b className="text-white">Creators don&apos;t shoot a video in one go.</b> They shoot it part by part (the intro, the story, the sponsor bit),
            often several takes each, talking to the camera without a word-for-word script.
          </li>
          <li>
            <b className="text-white">Mid-take, they forget points.</b> They drift, skip the line they planned, or worse, miss a line a brand paid
            for, or say the promo code wrong.
          </li>
          <li>
            <b className="text-white">They only find out in the edit.</b> Then it&apos;s a reshoot: new setup, new light, new outfit. On a brand deal, a
            missed line can mean the brand won&apos;t pay.
          </li>
          <li>
            <b className="text-white">Teleprompters don&apos;t fix this.</b> They make you read every word, which sounds robotic and is the opposite of how
            creators talk.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">What OnCue does</h2>
        <ol className="grid gap-3 sm:grid-cols-2">
          {[
            ["1 · Plan", "The creator writes their parts and points. The AI only helps: a 2–4 word cue for each point and an opening line for each part. The creator decides everything."],
            ["2 · Check", "Before each take, on the device: framing, light on the face, room noise, and a 10-second brief of the part."],
            ["3 · Shoot", "Under the camera lens, the next point as a short cue. It listens and ticks each point the moment it's said, in the creator's own words. Brand codes and links must be said exactly."],
            ["4 · Verdict", "After every take: all points said, or exactly what's missing. Retake just that part, or keep it. At the end, a shot list for the editor."],
          ].map(([t, b]) => (
            <li key={t} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-4">
              <p className="font-semibold text-white">{t}</p>
              <p className="mt-1 text-sm leading-relaxed text-zinc-400">{b}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">How to read the walkthrough</h2>
        <ul className="space-y-2 leading-relaxed text-zinc-300">
          <li>
            <b className="text-white">The big video frame is the creator&apos;s own screen</b>, what OnCue shows them under the camera lens while they record.
            Blue numbered labels point out each part of it.
          </li>
          <li>
            <b className="text-white">Below it is what the creator is saying</b>, as OnCue hears it. The words that tick a point turn{" "}
            <span className="rounded bg-emerald-400/20 px-1 text-emerald-200">green</span>, so you can see speech turn into ticks.
          </li>
          <li>
            <b className="text-white">You drive.</b> It stops at every step so you can read. Press <b className="text-white">Continue</b> when you&apos;re
            ready. When the creator would click something (fix the light, start the take, retake a part), you click it.
          </li>
          <li>
            <b className="text-white">Try it yourself.</b> At two points you can type a line and see OnCue&apos;s real checks answer: the strict code check,
            and the AI that judges meaning.
          </li>
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xl font-semibold">Two samples, about 3 minutes each</h2>
        <ul className="space-y-2 leading-relaxed text-zinc-300">
          <li>
            <b className="text-white">1 · A real creator.</b> A real, unedited YouTube video (Creative Commons): Michelle, a singer from Calcutta,
            introducing her channel. Her plan is three parts; OnCue cues her through each and judges every take.
          </li>
          <li>
            <b className="text-white">2 · A brand deal.</b> An animated creator shoots a sponsored part for a made-up brand, says the promo code wrong,
            and OnCue catches it before she packs up.
          </li>
        </ul>
        <p className="text-sm leading-relaxed text-zinc-500">
          What&apos;s real: every tick comes from OnCue&apos;s real matcher running on the creator&apos;s words; lines judged on meaning replay answers recorded
          from the real AI judge, so the walkthrough plays the same every time and needs no mic. The creator in sample 2 is an illustration.
        </p>
      </section>

      <div className="flex flex-wrap items-center gap-3 border-t border-zinc-800 pt-6">
        <button onClick={onStart} className="rounded-xl bg-red-500 px-6 py-3 text-lg font-semibold text-white hover:bg-red-600">
          I&apos;ve read it · start the walkthrough
        </button>
        <span className="text-sm text-zinc-500">You can come back to this page any time.</span>
      </div>
    </article>
  );
}

function SamplePlayer({ def, next, tryVoice, ownScript }: { def: SampleDef; next?: () => void; tryVoice: () => void; ownScript: () => void }) {
  const router = useRouter();
  const { replay, snap, playing, play, pause, seek, advance, holding, yt } = usePlayer(def, { interactive: true });
  const [started, setStarted] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [fixed, setFixed] = useState<Set<string>>(new Set());
  const steps = def.steps;
  const step = steps[stepIdx];
  const ended = snap.phase === "proof";
  const needsFix = def.precheck.some((r) => r.warn && !fixed.has(r.label));

  // stop at every step so the viewer can read it; they press Continue (or click what the creator would)
  useEffect(() => {
    if (!playing) return;
    const nx = steps[stepIdx + 1];
    if (nx && snap.t >= nx.at) {
      pause();
      setStepIdx(stepIdx + 1);
    }
  }, [snap.t, playing, stepIdx, steps, pause]);

  const begin = () => {
    setStarted(true);
    setStepIdx(0);
    seek(0, false); // the before-you-start check, waiting for the viewer
    pause();
  };
  const startTake = () => {
    if (needsFix) return;
    setStepIdx(1);
    seek(def.takes[0].start, true);
    play();
  };
  /** Leave a verdict (the viewer clicked what the creator would): the next take rolls without another stop. */
  const fromVerdict = () => {
    const nt = def.takes[snap.take + 1]?.start ?? def.total;
    const idx = steps.reduce((acc, st, i) => (st.at <= nt + 2 ? i : acc), stepIdx);
    advance();
    setStepIdx(Math.max(stepIdx, idx));
  };
  const cont = () => {
    if (!started) return begin();
    if (stepIdx === 0 && snap.phase === "intro") return startTake();
    if (holding()) return fromVerdict();
    play();
  };
  const go = (i: number) => {
    const k = Math.max(0, Math.min(steps.length - 1, i));
    setStarted(true);
    setStepIdx(k);
    if (k === 0) {
      seek(0, false);
      pause();
      return;
    }
    seek(steps[k].at, false);
    pause();
  };
  const openLog = () => {
    const { project, takeId } = replay.toProject();
    saveProject(project, { sync: false });
    router.push(`/p/${project.id}/takes/${takeId}`);
  };
  const feed = [...snap.feed].reverse().slice(0, 6);
  const takeStartFor = (t: number) => [...def.takes].reverse().find((k) => t >= k.start)?.start ?? 0;
  const inVerdict = snap.phase === "verdict";
  const contLabel = !started ? (
    <>
      <IconPlay /> Start
    </>
  ) : stepIdx === 0 && snap.phase === "intro" ? (
    needsFix ? (
      "Fix the check in the frame first"
    ) : (
      <>
        <IconRec /> Start the take
      </>
    )
  ) : inVerdict ? (
    <>
      Continue to the next take <IconArrowRight />
    </>
  ) : (
    <>
      Continue <IconArrowRight />
    </>
  );

  return (
    <div className="mt-3 grid gap-5 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-6">
      <section aria-label="Sample shoot">
        <p className="mb-2 flex flex-wrap items-baseline gap-x-2 px-1">
          <span className="text-sm font-semibold text-zinc-100">{def.who.name === "The creator" ? "The creator's" : `${def.who.name}'s`} screen while {def.who.they} records</span>
          <span className="text-xs text-zinc-500">what OnCue shows {def.who.they === "she" ? "her" : def.who.they === "he" ? "him" : "them"} under the camera lens</span>
        </p>
        <SampleFrame
          snap={snap}
          replay={replay}
          ytRef={yt}
          showPlay={!started}
          onPlay={begin}
          controls={{ fixed, onFix: (l) => setFixed((f) => new Set([...f, l])), onStart: startTake, onVerdict: fromVerdict }}
        />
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
            <span className="text-xs text-zinc-500">
              live, as OnCue hears it · <span className="rounded bg-emerald-400/20 px-1 text-emerald-300">green</span> = words that ticked a point
            </span>
          </p>
          <p className="mt-1.5 min-h-[3.4rem] text-base leading-relaxed text-zinc-200 lg:text-lg">
            {snap.spoken.length === 0 ? (
              <span className="text-zinc-600">
                {snap.checking ? "Not recording yet: the before-you-start check is on screen." : inVerdict ? "Stopped. The verdict is on screen." : "Her words appear here as she talks."}
              </span>
            ) : (
              snap.spoken.map((w, i) => (
                <span key={w.id}>
                  <span className={w.hit ? "rounded bg-emerald-400/20 text-emerald-200" : i < snap.spoken.length - 24 ? "text-zinc-500" : ""}>{w.w}</span>
                  {w.last && w.hit && (
                    <span className="pop mx-1 inline-block rounded-full bg-emerald-400 px-2 align-middle text-xs font-semibold text-zinc-950">
                      ✓{" "}
                      {(() => {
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
        {/* step bar */}
        <div className="mt-3 flex gap-1" role="tablist" aria-label="Steps">
          {steps.map((s, i) => (
            <button key={s.title} role="tab" aria-selected={i === stepIdx} onClick={() => go(i)} className="group min-h-11 min-w-0 flex-1 py-2 text-left" title={s.title}>
              <span className={`block h-1.5 rounded-full ${i < stepIdx ? "bg-white/60" : i === stepIdx ? "bg-white" : "bg-white/10 group-hover:bg-white/20"}`} />
              <span className={`mt-1.5 hidden truncate text-xs xl:block ${i === stepIdx ? "text-zinc-100" : "text-zinc-500"}`}>{s.title}</span>
            </button>
          ))}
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
              <p className="mt-2 text-sm text-sky-300">It stops at every step. Read, then press Continue.</p>
              <button onClick={begin} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-500 py-3 font-semibold text-white hover:bg-red-600">
                <IconPlay /> Start
              </button>
            </>
          ) : (
            <>
              <p className="font-mono text-xs uppercase tracking-widest text-zinc-500">
                Step {stepIdx + 1} of {steps.length}
              </p>
              <h2 key={step.title} className="rise mt-2 text-2xl font-semibold tracking-tight">
                {step.title}
              </h2>
              <p key={step.body} className="rise mt-2 leading-relaxed text-zinc-300">
                {step.body}
              </p>
              <div className="mt-4 flex items-center gap-2">
                <button onClick={() => go(stepIdx - 1)} disabled={stepIdx === 0} className="flex min-h-11 items-center gap-1.5 rounded-xl border border-zinc-700 px-3 text-sm hover:border-zinc-500 disabled:opacity-40" aria-label="Previous step">
                  <IconArrowLeft /> Back
                </button>
                {playing && !inVerdict ? (
                  <button onClick={pause} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-zinc-100 text-sm font-semibold text-zinc-950 hover:bg-white">
                    <IconPause /> Pause
                  </button>
                ) : ended ? (
                  <button onClick={() => go(0)} className="flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-zinc-100 text-sm font-semibold text-zinc-950 hover:bg-white">
                    <IconReplay /> Watch again
                  </button>
                ) : (
                  <button
                    onClick={cont}
                    disabled={stepIdx === 0 && snap.phase === "intro" && needsFix}
                    className={`flex min-h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-sky-400 text-sm font-semibold text-zinc-950 hover:bg-sky-300 disabled:bg-zinc-700 disabled:text-zinc-200 ${inVerdict || (stepIdx === 0 && !needsFix) ? "" : ""}`}
                  >
                    {contLabel}
                  </button>
                )}
              </div>
              {!playing && !ended && <p className="mt-2 text-xs text-zinc-500">{inVerdict ? "Or click the button in the verdict, as the creator would." : "Paused so you can read. Continue when ready."}</p>}
            </>
          )}
        </div>

        {step.try === "code" && started && <CodeTry project={replay.project} />}
        {step.try === "meaning" && started && <MeaningTry project={replay.project} partId={snap.partId} />}

        {ended ? (
          <div className="rise space-y-2 rounded-2xl border border-zinc-800 bg-zinc-900 p-5">
            {next ? (
              <>
                <p className="font-semibold">Next: a brand deal</p>
                <p className="text-sm text-zinc-400">The same flow on a sponsored part: brand lines in amber, a wrong promo code caught, and a retake.</p>
                <button onClick={next} className="w-full rounded-xl bg-zinc-100 py-3 font-semibold text-zinc-950 hover:bg-white">
                  <span className="inline-flex items-center gap-2">
                    Go to sample 2 <IconArrowRight />
                  </span>
                </button>
              </>
            ) : (
              <p className="font-semibold">Now try it yourself</p>
            )}
            <button onClick={tryVoice} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-red-500 py-3 font-semibold text-white hover:bg-red-600">
              <IconRec /> Try it with your own voice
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
