"use client";
// /pitch: shoot the submission's demo video in OnCue itself. The creator pitches OnCue to camera while OnCue
// cues them part by part and ticks each point; a screen recording of the browser captures both. Not linked from
// the nav: it's for the team, though anyone can open it.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Logo } from "@/components/Logo";
import { IconRec } from "@/components/Icons";
import { newPitchProject, saveProject } from "@/lib/store/local";

const STEPS = [
  { t: "Start a screen recording", d: "Of this browser window, with your mic on. Windows: Win + Alt + R (Game Bar). Mac: Cmd + Shift + 5." },
  { t: "Shoot part by part", d: "Press Space to start and stop each part. Glance at the points, say them your way, watch them tick." },
  { t: "Let OnCue catch a slip", d: "If a verdict says a point is missing, retake it on camera. That's the product working." },
  { t: "Stop the recording", d: "After the last verdict, open the report for a few seconds, then stop. That file is your demo video." },
];

export default function PitchPage() {
  const router = useRouter();
  const project = useMemo(() => newPitchProject(), []);
  const start = () => {
    saveProject(project);
    router.push(`/p/${project.id}/record?part=${project.beats[0].id}`);
  };
  const pointsOf = (bid: string) => project.items.filter((i) => i.segmentId === bid && !i.nonSpoken && i.matchMode !== "forbidden");
  const totalSec = project.beats.reduce((s, b) => s + (b.targetSec ?? 0), 0);

  return (
    <main className="mx-auto min-h-dvh max-w-[920px] px-5 pb-36 pt-4 safe-top lg:px-8">
      <nav className="flex items-center justify-between py-2">
        <Link href="/" aria-label="OnCue home">
          <Logo />
        </Link>
        <span className="sticker -rotate-2 bg-[var(--color-pop)] text-sm text-zinc-100">India Runs on Voice</span>
      </nav>

      <header className="mt-6">
        <span className="sticker -rotate-2 bg-zinc-100 text-sm text-zinc-950">For the submission · ~{Math.round(totalSec / 60)} min · {project.beats.length} parts</span>
        <h1 className="font-display mt-5 text-[1.9rem] font-black leading-[1.15] text-balance sm:text-[2.5rem]">
          Shoot the OnCue demo video <span className="highlight">in OnCue.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-zinc-400">
          You pitch OnCue to the camera. OnCue cues you through it and ticks every point as you make it. Record your screen while you shoot, and the video
          shows both: your pitch, and the product listening to it.
        </p>
        <p className="mt-3 text-sm font-semibold text-zinc-500">
          The full script, part by part, with a planned slip for OnCue to catch on camera:{" "}
          <a
            href="https://github.com/Harshavardhanjo/sutradhar-record/blob/main/docs/DEMO_VIDEO_SCRIPT.md"
            target="_blank"
            rel="noreferrer"
            className="text-zinc-100 underline decoration-[3px] underline-offset-4"
          >
            DEMO_VIDEO_SCRIPT.md
          </a>
        </p>
      </header>

      <ol className="mt-8 grid gap-3 sm:grid-cols-2">
        {STEPS.map((s, i) => (
          <li key={s.t} className="nb-flat flex gap-3 bg-zinc-900 p-3">
            <span className="font-display grid h-9 w-9 shrink-0 place-items-center rounded-full border-[3px] border-zinc-100 bg-[var(--color-cue)] text-sm font-black">{i + 1}</span>
            <span>
              <b className="block leading-tight">{s.t}</b>
              <span className="text-sm text-zinc-500">{s.d}</span>
            </span>
          </li>
        ))}
      </ol>

      <section className="mt-10">
        <h2 className="font-display text-2xl font-black">The parts</h2>
        <ol className="mt-4 space-y-3">
          {project.beats.map((b, i) => (
            <li key={b.id} className={`nb-card overflow-hidden p-0 ${b.isIntegration ? "bg-amber-400/25" : ""}`}>
              <div className={`flex items-center gap-3 border-b-[3px] border-zinc-100 px-5 py-2.5 ${b.isIntegration ? "bg-[var(--color-cue)]" : "bg-zinc-950"}`}>
                <span className="font-display grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-zinc-100 text-sm font-black text-zinc-950">{i + 1}</span>
                <span className="font-display font-black">{b.title}</span>
                {b.targetSec && <span className="ml-auto font-mono text-sm font-semibold text-zinc-500">~{b.targetSec}s</span>}
              </div>
              <ul className="flex flex-wrap gap-2 px-5 py-4">
                {pointsOf(b.id).map((p) =>
                  p.matchMode === "exact" ? (
                    <li key={p.id}>
                      <mark className="rounded-md border-2 border-zinc-100 bg-[var(--color-cue)] px-2 py-0.5 font-bold text-zinc-100">{p.textRequired}</mark>
                    </li>
                  ) : (
                    <li key={p.id} className="rounded-full border-2 border-zinc-100 bg-zinc-900 px-3 py-0.5 font-semibold">
                      {p.short ?? p.textRequired}
                    </li>
                  ),
                )}
              </ul>
              {b.isIntegration && (
                <p className="px-5 pb-4 text-sm font-semibold text-zinc-500">
                  OnCue is the brand here: its name and the link must be said exactly (&ldquo;oncue app dot vercel dot app&rdquo;).
                </p>
              )}
            </li>
          ))}
        </ol>
      </section>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t-[3px] border-zinc-100 bg-zinc-950/95 backdrop-blur safe-bottom">
        <div className="mx-auto flex max-w-[920px] items-center gap-4 px-5 py-3 lg:px-8">
          <p className="hidden text-sm font-semibold text-zinc-400 sm:block">Start your screen recording first, then allow the camera and mic.</p>
          <button onClick={start} className="nb-btn ml-auto flex min-h-13 w-full items-center justify-center gap-2 bg-[var(--color-pop)] px-7 text-lg text-zinc-100 sm:w-auto">
            <IconRec className="h-4 w-4 text-red-600" /> Start the shoot
          </button>
        </div>
      </div>
    </main>
  );
}
