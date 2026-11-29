"use client";
// "Your turn": the judge is the creator of a long-form video, "5 money mistakes I made in my 20s" (~11 minutes,
// 7 parts, sponsored by a made-up savings app). Five parts are already shot; the judge shoots the other two in
// their own words, from short points (no lines to read), then gets the report for the whole video.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Logo } from "@/components/Logo";
import { IconArrowRight, IconCheck, IconRec } from "@/components/Icons";
import { MONEY_SHOOT } from "@/lib/money";
import { fmtMs } from "@/lib/match/transcript";
import { newMoneyProject, saveProject } from "@/lib/store/local";
import type { MustSayItem } from "@/lib/types";

const HOW = [
  { n: "1", t: "Glance at your points", d: "No script. Each point is a few words: say it your way." },
  { n: "2", t: "Shoot your 2 parts", d: "About 3 minutes. OnCue ticks each point as you say it." },
  { n: "3", t: "Get the whole-video report", d: "All 7 parts: what landed, what slipped, how the AI helped." },
];

const cue = (i: MustSayItem) => i.short ?? i.textRequired;

/** A point to say your own way. */
function Point({ i }: { i: MustSayItem }) {
  return (
    <li className="flex items-start gap-3">
      <span className="mt-2 h-2.5 w-2.5 shrink-0 rounded-full border-2 border-zinc-100 bg-[var(--color-tick)]" aria-hidden />
      <span className="text-[1.15rem] font-semibold leading-snug text-zinc-100">{cue(i)}</span>
    </li>
  );
}

/** A brand must-say: shown exactly, because it has to be said exactly. */
function Exact({ label, say, how }: { label: string; say: string; how?: string }) {
  return (
    <li className="flex flex-col gap-1">
      <span className="text-xs font-black uppercase tracking-wide text-zinc-500">{label}</span>
      <mark className="w-fit rounded-md border-2 border-zinc-100 bg-[var(--color-cue)] px-2 py-0.5 text-[1.1rem] font-bold text-zinc-100">{say}</mark>
      {how && <span className="text-sm font-semibold text-zinc-500">{how}</span>}
    </li>
  );
}

export default function TryPage() {
  const router = useRouter();
  const project = useMemo(() => newMoneyProject(), []);
  const first = MONEY_SHOOT[0];
  const start = () => {
    saveProject(project);
    router.push(`/p/${project.id}/record?part=${first}`);
  };
  const byId = (id: string) => project.items.find((i) => i.id === id)!;
  const pointsOf = (bid: string) => project.items.filter((i) => i.segmentId === bid && !i.nonSpoken && i.matchMode !== "forbidden");
  const forbidden = project.items.filter((i) => i.matchMode === "forbidden");
  const totalSec = project.beats.reduce((s, b) => s + (b.targetSec ?? 0), 0);
  const mine = new Set<string>(MONEY_SHOOT);
  const kept = (bid: string) => project.takes.find((t) => t.partId === bid && t.keep);
  let shootNo = 0;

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
        <span className="sticker -rotate-2 bg-[var(--color-pop)] text-sm text-zinc-100">
          Your turn · a ~{Math.round(totalSec / 60)}-minute video · you shoot 2 parts
        </span>
        <h1 className="font-display mt-5 text-[1.9rem] font-black leading-[1.15] text-balance sm:text-[2.5rem]">
          You&apos;re the creator. <span className="highlight">5 money mistakes I made in my 20s.</span>
        </h1>
        <p className="mt-4 max-w-2xl text-lg leading-relaxed text-zinc-400">
          A long-form talking-head video, sponsored by <b className="text-zinc-100">Paisaurus</b> (a made-up savings app). Five parts are already shot. You
          shoot the two in pink: one story, in your own words, and the sponsor break. There&apos;s no script to read.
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

      <section className="mt-12" aria-labelledby="outline-h">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 id="outline-h" className="font-display text-2xl font-black">
            The video, part by part
          </h2>
          <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm font-semibold text-zinc-400">
            <span className="flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-full border-2 border-zinc-100 bg-[var(--color-tick)]" aria-hidden /> point = say it your way
            </span>
            <span className="flex items-center gap-1.5">
              <mark className="rounded border-2 border-zinc-100 bg-[var(--color-cue)] px-1 text-zinc-100">brand line</mark> = say it exactly
            </span>
          </p>
        </div>

        <ol className="mt-5 space-y-3">
          {project.beats.map((b, i) => {
            const pts = pointsOf(b.id);
            if (!mine.has(b.id)) {
              const k = kept(b.id);
              return (
                <li key={b.id} className="nb-flat flex items-start gap-3 bg-zinc-900/60 px-4 py-3 opacity-80">
                  <span className="font-display grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-zinc-800 text-sm font-black text-zinc-400">{i + 1}</span>
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-baseline gap-x-3">
                      <span className="font-display font-black text-zinc-300">{b.title}</span>
                      <span className="flex items-center gap-1 text-sm font-semibold text-emerald-400">
                        <IconCheck className="h-3.5 w-3.5" /> Already shot{k ? ` · ${fmtMs(k.durationMs ?? 0)}` : ""}
                      </span>
                    </span>
                    <span className="mt-1 block text-sm text-zinc-500">{pts.map(cue).join(" · ")}</span>
                  </span>
                </li>
              );
            }
            shootNo++;
            return (
              <li key={b.id} className={`nb-card overflow-hidden p-0 ${b.isIntegration ? "bg-amber-400/25" : ""}`}>
                <div className={`flex flex-wrap items-center gap-3 border-b-[3px] border-zinc-100 px-5 py-3 ${b.isIntegration ? "bg-[var(--color-cue)]" : "bg-[var(--color-pop)]"}`}>
                  <span className="font-display grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-zinc-100 text-base font-black text-zinc-950">{i + 1}</span>
                  <span className="font-display text-lg font-black text-zinc-100">{b.title}</span>
                  <span className="sticker rotate-2 bg-zinc-100 text-xs text-zinc-950">You shoot this · {shootNo} of 2</span>
                  {b.targetSec && <span className="ml-auto font-mono text-sm font-semibold text-zinc-100/80">~{b.targetSec}s</span>}
                </div>
                <div className="px-5 py-5 sm:px-7">
                  {b.isIntegration ? (
                    <>
                      <p className="text-sm font-semibold text-zinc-400">
                        The brand paid for this break. Say the highlighted lines exactly; explain the app your way.
                      </p>
                      <ul className="mt-4 grid gap-4 sm:grid-cols-2">
                        <Exact label="Open with" say={byId("disclosure").textRequired} />
                        <Exact label="Brand name" say={byId("brand").textRequired} how="Said “pie-SAW-rus”." />
                        <li className="flex flex-col gap-1 sm:col-span-2">
                          <span className="text-xs font-black uppercase tracking-wide text-zinc-500">In your words</span>
                          <ul>
                            <Point i={byId("claim")} />
                          </ul>
                        </li>
                        <Exact label="Promo code" say={byId("promo").textRequired} how="₹50 in your first jar. Every digit must match." />
                        <Exact label="Link" say={byId("url").textRequired} how="Say “link in the description, paisaurus dot example slash on cue”." />
                      </ul>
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
                          <p className="mt-1 font-semibold leading-snug">First take, say &ldquo;PAISA 15&rdquo;. Watch OnCue refuse to tick it. Fix it on the retake.</p>
                        </div>
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="text-sm font-semibold text-zinc-400">Talk about this like it happened to you. Hit each point, in any order, in your own words.</p>
                      <ul className="mt-4 space-y-3">
                        {pts.map((p) => (
                          <Point key={p.id} i={p} />
                        ))}
                      </ul>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ol>
        <p className="mt-4 text-sm text-zinc-500">
          The five parts marked &ldquo;already shot&rdquo; are sample takes written for this demo (there&apos;s no recording of them). One of them shows OnCue catching a
          forgotten point. Your report covers all seven parts.
        </p>
      </section>

      <section className="mt-10 grid gap-4 sm:grid-cols-2">
        <div className="nb-flat bg-zinc-900 p-4">
          <p className="flex items-center gap-2 font-bold">
            <IconCheck className="h-5 w-5 text-[var(--color-tick)]" /> Nothing to memorise
          </p>
          <p className="mt-1 text-sm leading-relaxed text-zinc-500">
            While you shoot, the next point sits right under your camera as a few words. Glance, say it, it ticks.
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
            <IconRec className="h-4 w-4 text-red-600" /> Start shooting part {project.beats.findIndex((b) => b.id === first) + 1}
          </button>
        </div>
      </div>
    </main>
  );
}
