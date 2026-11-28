"use client";
// "Your turn": the judge shoots the chai-machine review themselves, part by part, with OnCue cueing them,
// then gets a report on how it went and how the AI helped. The page leads with the script itself, laid out
// like a script page, so a first-timer knows exactly what to say before they press record.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Logo } from "@/components/Logo";
import { IconArrowRight, IconCheck, IconRec } from "@/components/Icons";
import { CHAI_READ, type ReadBit } from "@/lib/chai";
import { newChaiProject, saveProject } from "@/lib/store/local";

function Bit({ b }: { b: ReadBit }) {
  if (typeof b === "string") return <>{b}</>;
  if (b.exact)
    return (
      <mark className="rounded-md border-2 border-zinc-100 bg-[var(--color-cue)] px-1.5 font-bold text-zinc-100 [box-decoration-break:clone]">
        {b.say}
      </mark>
    );
  return <span className="font-semibold text-zinc-100 underline decoration-[var(--color-tick)] decoration-[5px] underline-offset-[6px]">{b.say}</span>;
}

const HOW = [
  { n: "1", t: "Read your lines", d: "Below. Two minutes, four tiny parts." },
  { n: "2", t: "Shoot part by part", d: "OnCue cues you and ticks each point as you say it." },
  { n: "3", t: "Get your report", d: "What landed, what slipped, how the AI helped." },
];

export default function TryPage() {
  const router = useRouter();
  const project = useMemo(() => newChaiProject(), []);
  const start = () => {
    saveProject(project);
    router.push(`/p/${project.id}/record?part=${project.beats[0].id}`);
  };
  const forbidden = project.items.filter((i) => i.matchMode === "forbidden");
  return (
    <main className="mx-auto min-h-dvh max-w-[920px] px-5 pb-36 pt-4 safe-top lg:px-8">
      <nav className="flex items-center justify-between py-2">
        <Link href="/" aria-label="OnCue home">
          <Logo />
        </Link>
        <Link href="/sample" className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-zinc-400 hover:text-zinc-100">
          <span className="sm:hidden">Walkthrough</span>
          <span className="hidden sm:inline">Watch the walkthrough instead</span>
        </Link>
      </nav>

      <header className="mt-6">
        <span className="sticker -rotate-2 bg-[var(--color-pop)] text-sm text-zinc-100">Your turn · 2 minutes · 4 parts</span>
        <h1 className="font-display mt-5 text-[1.9rem] font-black leading-[1.15] text-balance sm:text-[2.5rem]">
          You&apos;re the creator. <span className="highlight">Review the office chai machine.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-zinc-400">
          It&apos;s sponsored by <b className="text-zinc-100">ChaiGPT</b> (made up). Read the lines below out loud, or say them your way.
        </p>
      </header>

      <ol className="mt-7 grid grid-cols-3 gap-2 sm:gap-3">
        {HOW.map((h) => (
          <li key={h.n} className="nb-flat flex flex-col items-start gap-2 bg-zinc-900 p-2.5 sm:flex-row sm:gap-3 sm:p-3">
            <span className="font-display grid h-9 w-9 shrink-0 place-items-center rounded-full border-[3px] border-zinc-100 bg-[var(--color-cue)] text-sm font-black">
              {h.n}
            </span>
            <span>
              <b className="block text-sm leading-tight sm:text-base">{h.t}</b>
              <span className="hidden text-sm text-zinc-500 sm:block">{h.d}</span>
            </span>
          </li>
        ))}
      </ol>

      <section className="mt-12" aria-labelledby="script-h">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="script-h" className="font-display text-2xl font-black">
            Your script
          </h2>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="underline decoration-[var(--color-tick)] decoration-[5px] underline-offset-4">point</span> = say it your way
            </span>
            <span className="flex items-center gap-1.5">
              <mark className="rounded border-2 border-zinc-100 bg-[var(--color-cue)] px-1 text-zinc-100">brand line</mark> = say it exactly
            </span>
          </p>
        </div>

        <ol className="mt-5 space-y-6">
          {project.beats.map((b, i) => {
            const read = CHAI_READ[b.id];
            return (
              <li key={b.id} className={`nb-card overflow-hidden p-0 ${b.isIntegration ? "bg-amber-400/25" : ""}`}>
                <div className={`flex items-center gap-3 border-b-[3px] border-zinc-100 px-5 py-3 ${b.isIntegration ? "bg-[var(--color-cue)]" : "bg-zinc-950"}`}>
                  <span className="font-display grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-zinc-100 text-base font-black text-zinc-950">{i + 1}</span>
                  <span className="font-display text-lg font-black">{b.title}</span>
                  {b.isIntegration && <span className="sticker rotate-2 bg-[var(--color-pop)] text-xs text-zinc-100">Brand paid for this</span>}
                  {b.targetSec && <span className="ml-auto font-mono text-sm font-semibold text-zinc-500">~{b.targetSec}s</span>}
                </div>
                <div className="px-5 py-5 sm:px-7">
                  {read ? (
                    <div className="space-y-2.5 text-[1.2rem] leading-[1.75] text-zinc-400 sm:text-[1.3rem]">
                      {read.lines.map((line, j) => (
                        <p key={j}>
                          {line.map((bit, k) => (
                            <Bit key={k} b={bit} />
                          ))}
                        </p>
                      ))}
                    </div>
                  ) : null}
                  {read?.note && <p className="mt-3 text-sm font-semibold text-zinc-500">{read.note}</p>}
                  {b.isIntegration && (
                    <div className="mt-5 grid gap-3 sm:grid-cols-2">
                      <div className="nb-flat bg-red-500/15 p-3">
                        <p className="text-xs font-black uppercase tracking-wide">Never say</p>
                        <ul className="mt-1.5 flex flex-wrap gap-2">
                          {forbidden.map((f) => (
                            <li key={f.id} className="rounded-full border-2 border-zinc-100 bg-zinc-900 px-2.5 py-0.5 text-sm font-semibold line-through decoration-[var(--color-rec)] decoration-2">
                              {(f.short ?? f.textRequired).replace(/[“”"]/g, "")}
                            </li>
                          ))}
                        </ul>
                      </div>
                      <div className="nb-flat bg-sky-400 p-3">
                        <p className="text-xs font-black uppercase tracking-wide">A dare</p>
                        <p className="mt-1 font-semibold leading-snug">
                          First take, say &ldquo;CHAI 24&rdquo;. Watch OnCue refuse to tick it. Fix it on the retake.
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
      </section>

      <section className="mt-10 grid gap-4 sm:grid-cols-2">
        <div className="nb-flat bg-zinc-900 p-4">
          <p className="flex items-center gap-2 font-bold">
            <IconCheck className="h-5 w-5 text-[var(--color-tick)]" /> You don&apos;t have to memorise it
          </p>
          <p className="mt-1 text-sm leading-relaxed text-zinc-500">
            While you shoot, a short cue for the next point sits right under your camera. Glance, say it, it ticks.
          </p>
        </div>
        <div className="nb-flat bg-zinc-900 p-4">
          <p className="flex items-center gap-2 font-bold">
            <IconCheck className="h-5 w-5 text-[var(--color-tick)]" /> Your video stays on your device
          </p>
          <p className="mt-1 text-sm leading-relaxed text-zinc-500">Only the audio goes out, for transcription. No sign-up. Best on a laptop in Chrome.</p>
        </div>
      </section>
      <p className="mt-6 text-sm text-zinc-500">
        No mic handy?{" "}
        <Link href="/sample" className="inline-flex items-center gap-1 font-semibold text-zinc-100 underline decoration-[3px] underline-offset-4">
          Watch the hands-on walkthrough <IconArrowRight />
        </Link>
      </p>

      {/* always-visible start button */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t-[3px] border-zinc-100 bg-zinc-950/95 backdrop-blur safe-bottom">
        <div className="mx-auto flex max-w-[920px] items-center gap-4 px-5 py-3 lg:px-8">
          <p className="hidden text-sm font-semibold text-zinc-400 sm:block">
            Allow the mic and camera, then press <kbd className="rounded border-2 border-zinc-100 bg-zinc-900 px-1.5 font-mono text-xs">Space</kbd> to record each part.
          </p>
          <button
            onClick={start}
            className="nb-btn ml-auto flex min-h-13 w-full items-center justify-center gap-2 bg-[var(--color-pop)] px-7 text-lg text-zinc-100 sm:w-auto"
          >
            <IconRec className="h-4 w-4 text-red-600" /> Start shooting part 1
          </button>
        </div>
      </div>
    </main>
  );
}
