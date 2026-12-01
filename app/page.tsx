"use client";
// Home: neubrutalist studio. The product plays in the hero: the real-creator sample (CC BY footage), muted, looping.
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Logo } from "@/components/Logo";
import { SampleFrame, usePlayer } from "@/components/SampleFrame";
import { IconArrowRight, IconCheck, IconPlay, IconRec } from "@/components/Icons";
import { listProjects, newProject, saveProject } from "@/lib/store/local";
import { browserDefaultLang } from "@/lib/match/lang";
import { REAL } from "@/lib/samples/real";
import type { Project } from "@/lib/types";

const TICKER = ["India runs on voice", "Plan your parts", "Check your shot", "Shoot one part at a time", "Ticks as you talk", "Brand lines, exactly", "A verdict after every take", "No more reshoots"];

const PROBLEMS = [
  { n: "01", t: "You forget a point", b: "Mid-take you drift, skip the line you planned, and only notice in the edit.", bg: "bg-[var(--color-pop)]" },
  { n: "02", t: "You fluff the brand line", b: "Wrong promo code, missed disclosure. The brand notices. Sometimes they don't pay.", bg: "bg-amber-400" },
  { n: "03", t: "Teleprompters feel fake", b: "Reading every word sounds robotic. That's not how creators talk.", bg: "bg-sky-400" },
];

const STEPS = [
  { t: "Plan", b: "Your parts and points. The AI only adds a short cue for each point and an opening line. You decide everything." },
  { t: "Check", b: "Before each take: framing, light on your face, room noise, and a 10-second brief. All on your device." },
  { t: "Shoot", b: "Under the lens, the next point as a cue. Talk naturally; it ticks each point the moment you make it." },
  { t: "Verdict", b: "After every take: all said, or exactly what's missing. Retake just that part. The editor gets a shot list." },
];

/** The full demo (8½ min, normal speed), shot inside OnCue. The 3-minute sped-up cut is only for the form. */
const DEMO_VIDEO_ID = "T04fQE8NxbA";

/** The team, and how to reach them. Add a link only once its owner has agreed to show it. */
const TEAM: { name: string; role: string; links: { label: string; href: string }[] }[] = [
  {
    name: "Harshavardhan J",
    role: "Product and core build: the recording flow, the matcher and the live AI judge.",
    links: [
      { label: "Email", href: "mailto:harshavardhanjo@gmail.com" },
      { label: "LinkedIn", href: "https://www.linkedin.com/in/harshavardhan-jothi-kumar-259ba8185/" },
    ],
  },
  {
    name: "Divyansh Bhatia",
    role: "Reliability and languages: the Hinglish and Tanglish packs, editor export, the ops dashboard.",
    links: [
      { label: "Email", href: "mailto:divyanshbhatiajm19@gmail.com" },
      { label: "LinkedIn", href: "https://www.linkedin.com/in/divyansh-bhatia-956914199/" },
    ],
  },
];

/** Click to play: a poster until pressed, then the YouTube player (no-cookie host), so nothing loads up front. */
function DemoVideo({ play, setPlay }: { play: boolean; setPlay: (v: boolean) => void }) {
  return (
    <div className="nb-card relative aspect-video overflow-hidden bg-black p-0">
      {play ? (
        <iframe
          className="absolute inset-0 h-full w-full"
          src={`https://www.youtube-nocookie.com/embed/${DEMO_VIDEO_ID}?autoplay=1&rel=0`}
          title="OnCue demo video, shot inside OnCue"
          allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
          allowFullScreen
        />
      ) : (
        <button type="button" onClick={() => setPlay(true)} className="group absolute inset-0 h-full w-full" aria-label="Play the OnCue demo video (8 and a half minutes)">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/demo-poster.jpg" alt="" className="h-full w-full object-cover" />
          <span className="absolute inset-y-0 right-0 grid w-[58%] place-items-center">
            <span className="flex h-20 w-20 items-center justify-center rounded-full border-[3px] border-zinc-100 bg-[var(--color-pop)] text-3xl text-white shadow-[4px_4px_0_#111] transition-transform group-hover:scale-105">
              ▶
            </span>
          </span>
        </button>
      )}
    </div>
  );
}

export default function Home() {
  const router = useRouter();
  const [recent, setRecent] = useState<Project[]>([]);
  useEffect(() => setRecent(listProjects()), []);
  // the hero plays the real-creator sample by itself, on a loop, muted (so it can autoplay), with no narration.
  // (The animated brand-deal sample is hidden until it is rebuilt from a real shoot.)
  const { replay, snap, yt } = usePlayer(REAL, { autoplay: true, loop: true });

  const startNew = () => {
    const p = newProject({ mode: "script", title: "My video", language: browserDefaultLang() });
    saveProject(p, { sync: false });
    router.push(`/p/${p.id}/script`);
  };
  const tryVoice = () => router.push("/try");
  // The demo video comes first: the hero button and the header scroll to it and start it.
  const [playDemo, setPlayDemo] = useState(false);
  const watchDemo = () => {
    document.getElementById("demo")?.scrollIntoView({ behavior: "smooth", block: "start" });
    setPlayDemo(true);
  };

  return (
    <main className="min-h-dvh overflow-x-hidden">
      <div className="mx-auto max-w-[1280px] px-5 pt-4 safe-top lg:px-10">
        <nav className="flex items-center justify-between gap-3 py-2">
          <span className="flex items-center gap-3">
            <Logo />
            <span className="sticker -rotate-2 hidden bg-[var(--color-pop)] text-sm text-zinc-100 sm:inline-flex">India Runs on Voice</span>
          </span>
          <div className="flex items-center gap-2 text-sm">
            <Link href="/test" className="hidden min-h-11 items-center rounded-xl px-3 font-semibold text-zinc-400 hover:text-zinc-100 sm:flex">
              Mic check
            </Link>
            <Link href="/sample" className="hidden min-h-11 items-center rounded-xl px-3 font-semibold text-zinc-400 hover:text-zinc-100 sm:flex">
              Walkthrough
            </Link>
            <button type="button" onClick={watchDemo} className="nb-btn flex min-h-11 items-center gap-2 bg-amber-400 px-4 text-zinc-100">
              <IconPlay /> Watch the demo
            </button>
          </div>
        </nav>

        {/* hero */}
        <section className="grid items-center gap-12 py-10 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-14 lg:py-16">
          <div>
            <span className="flex flex-wrap items-center gap-3">
              <span className="sticker -rotate-3 bg-zinc-100 text-sm text-zinc-950">
                <span className="h-2.5 w-2.5 animate-pulse rounded-full bg-red-500" aria-hidden /> A teleprompter that listens
              </span>
              {/* on phones the header has no room for it */}
              <span className="sticker rotate-2 bg-[var(--color-pop)] text-sm text-zinc-100 sm:hidden">India Runs on Voice</span>
            </span>
            <h1 className="font-display mt-6 text-[2.25rem] font-extrabold leading-[1.05] text-balance sm:text-[3.4rem] lg:text-[min(calc(5.6vw-8px),4rem)]">
              <span className="block">Shoot your script.</span>
              <span className="mt-3 inline-block -rotate-1 rounded-md border-[3px] border-zinc-100 bg-[var(--color-cue)] px-3 py-1 text-zinc-100 shadow-[5px_5px_0_#111]">
                Never miss a line.
              </span>
            </h1>
            <p className="mt-6 max-w-[34rem] text-lg leading-relaxed text-zinc-400">
              OnCue listens while you record. It cues you through each part of your video, ticks every point the moment you make it, and won&apos;t let you
              wrap until every line the brand paid for has landed.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-4">
              <button type="button" onClick={watchDemo} className="nb-btn flex min-h-14 items-center gap-2 bg-[var(--color-pop)] px-6 text-lg text-zinc-100">
                <IconPlay /> Watch the demo
              </button>
              <button onClick={tryVoice} className="nb-btn flex min-h-14 items-center gap-2 bg-zinc-900 px-6 text-lg text-zinc-100">
                <IconRec className="h-4 w-4 text-red-500" /> Try it with your voice
              </button>
            </div>
            <div className="mt-7 flex flex-wrap gap-3 text-sm">
              <span className="sticker rotate-2 bg-emerald-500 text-zinc-100">
                <IconCheck className="h-3.5 w-3.5" /> No sign-up
              </span>
              <span className="sticker -rotate-1 bg-sky-400 text-zinc-100">Runs in your browser</span>
              <span className="sticker rotate-1 bg-amber-400 text-zinc-100">English · Tanglish · Hinglish</span>
            </div>
            <p className="mt-6 text-sm text-zinc-500">
              Got your own plan?{" "}
              <button onClick={startNew} className="font-semibold text-zinc-100 underline decoration-[3px] underline-offset-4 hover:decoration-[var(--color-pop)]">
                Start with your script
              </button>
            </p>
          </div>

          <div>
            {/* The stickers hang off the frame itself, not the caption below it (on a phone the caption wraps and a sticker anchored to the block's bottom sat on it). */}
            <div className="relative">
            <Link href="/sample" aria-label="See the walkthrough" className="block rotate-[1.2deg] transition-transform hover:rotate-0">
              <div className="nb-card stage overflow-hidden !rounded-[22px] p-2.5" style={{ boxShadow: "10px 10px 0 #111", borderColor: "#111" }}>
                <SampleFrame snap={snap} replay={replay} ytRef={yt} muted />
              </div>
            </Link>
            <span className="sticker wobble pointer-events-none absolute -left-4 -top-5 bg-emerald-500 text-sm text-zinc-100" style={{ ["--r" as string]: "-7deg" }}>
              <IconCheck className="h-3.5 w-3.5" /> ticks as she talks
            </span>
            <span className="sticker wobble pointer-events-none absolute -bottom-5 right-6 bg-amber-400 text-sm text-zinc-100" style={{ ["--r" as string]: "5deg" }}>
              catches a missed point!
            </span>
            <span className="sticker pointer-events-none absolute -right-3 top-1/3 hidden rotate-6 bg-zinc-900 text-xs text-zinc-100 lg:inline-flex">her screen, live</span>
            </div>
            <p className="mt-12 text-xs text-zinc-500">
              Real creator footage: &ldquo;My First YouTube Video&rdquo; by Michelle Manuel (CC BY), with OnCue&apos;s overlay. Not affiliated with or endorsed by
              the creator.
            </p>
          </div>
        </section>
      </div>

      {/* ticker band */}
      <div className="overflow-hidden border-y-[3px] border-zinc-100 bg-amber-400 py-3" aria-hidden>
        <div className="marquee flex w-max gap-8 whitespace-nowrap font-display text-lg font-black uppercase">
          {[...TICKER, ...TICKER, ...TICKER, ...TICKER].map((t, i) => (
            <span key={i} className="flex items-center gap-8">
              {t} <span className="text-[var(--color-pop)]">✦</span>
            </span>
          ))}
        </div>
      </div>

      <div className="mx-auto max-w-[1280px] px-5 lg:px-10">
        {/* the demo video, shot inside OnCue: first thing after the hero */}
        <section id="demo" className="scroll-mt-4 py-16">
          <h2 className="font-display text-3xl font-black uppercase leading-tight lg:text-4xl">
            Watch the <span className="highlight">demo</span>
          </h2>
          <p className="mt-2 max-w-2xl text-zinc-400">
            8½ minutes, shot inside OnCue itself: every tick on screen is live. Also on{" "}
            <a className="font-semibold text-zinc-100 underline underline-offset-4" href={`https://www.youtube.com/watch?v=${DEMO_VIDEO_ID}`} target="_blank" rel="noopener noreferrer">
              YouTube
            </a>
            .
          </p>
          <div className="mt-6 max-w-5xl">
            <DemoVideo play={playDemo} setPlay={setPlayDemo} />
          </div>
        </section>

        {/* the problem */}
        <section className="pb-16">
          <h2 className="font-display text-3xl font-black uppercase leading-tight lg:text-4xl">
            The reshoot <span className="highlight">problem</span>
          </h2>
          <div className="mt-8 grid gap-6 md:grid-cols-3">
            {PROBLEMS.map((p, i) => (
              <div key={p.n} className={`nb-card ${p.bg} p-6 ${i === 1 ? "md:rotate-1" : i === 0 ? "md:-rotate-1" : "md:rotate-[0.6deg]"}`}>
                <p className="font-display text-4xl font-black">{p.n}</p>
                <p className="mt-3 text-xl font-extrabold">{p.t}</p>
                <p className="mt-2 font-medium leading-relaxed">{p.b}</p>
              </div>
            ))}
          </div>
        </section>

        {/* how it works */}
        <section className="pb-16">
          <h2 className="font-display text-3xl font-black uppercase leading-tight lg:text-4xl">How OnCue works</h2>
          <ol className="mt-8 grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {STEPS.map((s, i) => (
              <li key={s.t} className="nb-card p-6">
                <span className="flex h-11 w-11 items-center justify-center rounded-full border-[3px] border-zinc-100 bg-[var(--color-pop)] font-display text-lg font-black">{i + 1}</span>
                <p className="mt-4 text-xl font-extrabold">{s.t}</p>
                <p className="mt-2 leading-relaxed text-zinc-400">{s.b}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* call to action */}
        <section className="pb-16">
          <div className="nb-card flex flex-col items-start gap-6 bg-zinc-100 p-8 text-zinc-950 lg:flex-row lg:items-center lg:justify-between lg:p-10" style={{ boxShadow: "8px 8px 0 var(--color-pop)" }}>
            <div>
              <p className="font-display text-2xl font-black uppercase lg:text-3xl">See it on a real creator</p>
              <p className="mt-2 max-w-xl text-zinc-600">A 2-minute brief, then a hands-on walkthrough you drive: fix the light, start the take, try the checks yourself.</p>
            </div>
            <Link href="/sample" className="nb-btn flex min-h-14 shrink-0 items-center gap-2 bg-amber-400 px-6 text-lg text-[#111]" style={{ borderColor: "#fff6e5", boxShadow: "4px 4px 0 #fff6e5" }}>
              Start the walkthrough <IconArrowRight />
            </Link>
          </div>
        </section>

        {/* the team, and how to reach them */}
        <section className="pb-16">
          <h2 className="font-display text-3xl font-black uppercase leading-tight lg:text-4xl">Built by</h2>
          <p className="mt-2 max-w-2xl text-zinc-400">A two-person team. OnCue is a two-day MVP: if you&apos;re a creator, a talent manager or a brand and want to try it properly, get in touch.</p>
          <ul className="mt-6 grid gap-6 sm:grid-cols-2">
            {TEAM.map((m) => (
              <li key={m.name} className="nb-card p-6">
                <p className="font-display text-2xl font-black">{m.name}</p>
                <p className="mt-2 leading-relaxed text-zinc-400">{m.role}</p>
                {m.links.length ? (
                  <p className="mt-4 flex flex-wrap gap-3">
                    {m.links.map((l) => (
                      <a
                        key={l.label}
                        href={l.href}
                        target={l.href.startsWith("mailto:") ? undefined : "_blank"}
                        rel="noopener noreferrer"
                        className="nb-btn flex min-h-11 items-center bg-amber-400 px-4 text-[#111]"
                      >
                        {l.label}
                      </a>
                    ))}
                  </p>
                ) : (
                  <p className="mt-4 text-sm font-semibold text-zinc-500">Contact details coming soon.</p>
                )}
              </li>
            ))}
          </ul>
        </section>

        {recent.length > 0 && (
          <section className="pb-12">
            <h2 className="pb-3 text-sm font-extrabold uppercase tracking-wider text-zinc-500">On this device</h2>
            <ul className="nb-card divide-y-[3px] divide-zinc-800 overflow-hidden">
              {recent.slice(0, 5).map((p) => (
                <li key={p.id}>
                  <Link
                    href={p.mode === "script" ? `/p/${p.id}/script` : p.items.length ? `/p/${p.id}/checklist` : `/p/${p.id}/brief`}
                    className="flex min-h-12 items-center justify-between px-5 py-3 font-semibold hover:bg-amber-400/40"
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

        <footer className="flex flex-wrap items-center justify-between gap-3 border-t-[3px] border-zinc-100 py-6 text-sm font-semibold text-zinc-500">
          <span className="flex flex-col gap-1">
            <span>OnCue · works best on a laptop with your camera plugged in; phones work too.</span>
            <span>
              Made for <b className="text-zinc-100">India Runs on Voice</b>, the Scaler × Wispr Flow hackathon: a voice-first tool for India&apos;s creators.
            </span>
          </span>
          <span className="max-w-xl">
            Your video stays on your device. Your voice goes to a speech-to-text service (Deepgram) to be transcribed. Your brief, script and transcripts
            are saved on our server and checked by AI (Anthropic&apos;s Claude), unless you keep a project on this device only (on its Checklist page).
          </span>
        </footer>
      </div>
    </main>
  );
}
