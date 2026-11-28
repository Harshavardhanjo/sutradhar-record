"use client";
// "Your turn": the judge shoots the chai-machine review themselves, part by part, with OnCue cueing them,
// then gets a report on how it went and how the AI helped.
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo } from "react";
import { Logo } from "@/components/Logo";
import { IconArrowRight, IconRec } from "@/components/Icons";
import { cueOf } from "@/components/hud";
import { newChaiProject, saveProject } from "@/lib/store/local";

export default function TryPage() {
  const router = useRouter();
  const project = useMemo(() => newChaiProject(), []);
  const start = () => {
    saveProject(project);
    router.push(`/p/${project.id}/record?part=${project.beats[0].id}`);
  };
  const forbidden = project.items.filter((i) => i.matchMode === "forbidden");
  return (
    <main className="mx-auto min-h-dvh max-w-[1100px] px-5 pb-16 pt-4 safe-top lg:px-10">
      <nav className="flex items-center justify-between py-2">
        <Link href="/" aria-label="OnCue home">
          <Logo />
        </Link>
        <Link href="/sample" className="flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold text-zinc-400 hover:text-zinc-100">
          Watch the walkthrough instead
        </Link>
      </nav>

      <header className="mt-8 max-w-3xl">
        <span className="sticker -rotate-2 bg-[var(--color-pop)] text-sm text-zinc-100">Your turn · about 2 minutes</span>
        <h1 className="font-display mt-5 text-3xl font-black uppercase leading-[1.05] lg:text-5xl">
          Shoot a sponsored review of the <span className="highlight">office chai machine</span>
        </h1>
        <p className="mt-5 text-lg leading-relaxed text-zinc-400">
          You&apos;re a creator. Today you review the most dangerous thing in your office: the chai machine nobody has ever cleaned. The video is sponsored
          by <b className="text-zinc-100">ChaiGPT</b>, a made-up AI that answers every question with a chai recipe. Shoot it one part at a time; OnCue
          cues you, checks every take, and at the end shows you how it went.
        </p>
      </header>

      <section className="mt-10">
        <h2 className="font-display text-xl font-black uppercase">Your plan (you don&apos;t have to memorise it)</h2>
        <p className="mt-1 text-zinc-500">These are the cues you&apos;ll see under the lens. Say each point your own way.</p>
        <ol className="mt-5 grid gap-5 sm:grid-cols-2">
          {project.beats.map((b, i) => {
            const pts = project.items.filter((x) => x.segmentId === b.id && !x.nonSpoken && x.matchMode !== "forbidden");
            return (
              <li key={b.id} className={`nb-card p-5 ${b.isIntegration ? "bg-amber-400" : ""}`}>
                <p className="flex items-baseline justify-between">
                  <span className="font-display text-lg font-black uppercase">
                    {i + 1}. {b.title}
                  </span>
                  {b.targetSec && <span className="font-mono text-sm text-zinc-500">~{b.targetSec}s</span>}
                </p>
                {b.opener && <p className="mt-2 italic text-zinc-400">Open with &ldquo;{b.opener}&rdquo;</p>}
                <ul className="mt-3 space-y-1.5">
                  {pts.map((p) => (
                    <li key={p.id} className="flex items-start gap-2 font-semibold">
                      <span className="mt-2 h-2 w-2 shrink-0 rounded-full bg-zinc-100" aria-hidden />
                      <span>
                        {cueOf(p)}
                        {p.matchMode === "exact" && <span className="ml-2 text-xs font-bold uppercase tracking-wide text-zinc-500">say it exactly</span>}
                      </span>
                    </li>
                  ))}
                </ul>
                {b.isIntegration && (
                  <p className="mt-3 border-t-[3px] border-zinc-800 pt-2 text-sm font-semibold">
                    Never say: {forbidden.map((f) => f.short ?? f.textRequired).join(" · ")}
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </section>

      <section className="mt-10 grid gap-5 lg:grid-cols-[1.3fr_1fr]">
        <div className="nb-card p-6">
          <h2 className="font-display text-lg font-black uppercase">How it goes</h2>
          <ol className="mt-3 space-y-2 leading-relaxed text-zinc-400">
            <li>
              <b className="text-zinc-100">1.</b> Allow the mic and camera. Your video stays on this device; only audio is sent for transcription.
            </li>
            <li>
              <b className="text-zinc-100">2.</b> Before each take, OnCue checks your framing, light and sound, and shows a 10-second brief.
            </li>
            <li>
              <b className="text-zinc-100">3.</b> Press <b className="text-zinc-100">Space</b> (or the red button) and talk. Glance at the cue under the lens, say it your way.
            </li>
            <li>
              <b className="text-zinc-100">4.</b> Press Space to stop. You get a verdict: next part, or a retake.
            </li>
            <li>
              <b className="text-zinc-100">5.</b> After the last part: your report on how it went and how the AI helped.
            </li>
          </ol>
        </div>
        <div className="nb-card bg-sky-400 p-6">
          <h2 className="font-display text-lg font-black uppercase">A dare</h2>
          <p className="mt-2 font-semibold leading-relaxed">
            In the sponsor part, say the code wrong once, like &ldquo;CHAI 24&rdquo;. Watch OnCue refuse to tick it, then nail it on the retake.
          </p>
        </div>
      </section>

      <div className="mt-10 flex flex-wrap items-center gap-4">
        <button onClick={start} className="nb-btn flex min-h-14 items-center gap-2 bg-[var(--color-pop)] px-7 text-lg text-zinc-100">
          <IconRec className="h-4 w-4 text-red-600" /> Start shooting
        </button>
        <span className="text-sm text-zinc-500">Works best on a laptop in Chrome with a mic. No sign-up.</span>
      </div>
      <p className="mt-6 text-sm text-zinc-500">
        No mic handy?{" "}
        <Link href="/sample" className="inline-flex items-center gap-1 font-semibold text-zinc-100 underline decoration-[3px] underline-offset-4">
          Watch the hands-on walkthrough <IconArrowRight />
        </Link>
      </p>
    </main>
  );
}
