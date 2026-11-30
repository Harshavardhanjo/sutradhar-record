"use client";
// "How your shoot went": after a part-by-part shoot, what was said, what OnCue caught before you packed up, and
// exactly how the AI helped (cues written beforehand, live ticks on the device vs judged by the AI, verdicts).
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";
import { cueOf, pointerText } from "@/components/hud";
import { IconArrowRight, IconCheck, IconPlay } from "@/components/Icons";
import { EditorMarkerButtons } from "@/components/PartTakeExport";
import { Spinner } from "@/components/ui";
import { fmtMs } from "@/lib/match/transcript";
import { audioKey, getMedia, useProject, videoKey } from "@/lib/store/local";
import type { MustSayItem, Project, Take } from "@/lib/types";

const isOwn = (i: MustSayItem) => /^s\d+-/.test(i.id);
const LOCAL = new Set(["exact", "script_match"]);
const AI = new Set(["live_judge", "final_pass"]);

/** Why a heard line didn't tick, in the words that fit the line. */
function mismatch(i: MustSayItem) {
  if (i.matchMode !== "exact") return "not clearly enough to tick";
  if (i.kind === "promo_code" || i.kind === "price_offer") return "the digits didn't match";
  if (i.kind === "url") return "the link didn't match letter for letter";
  return "it didn't match exactly";
}

function median(xs: number[]) {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
}

export default function ReportPage() {
  const { project: id } = useParams<{ project: string }>();
  const { project } = useProject(id);
  if (project === undefined) return <Spinner />;
  if (!project) return <p>Project not found on this device.</p>;
  return <Report project={project} />;
}

function Report({ project }: { project: Project }) {
  const id = project.id;
  const partTakes = project.takes.filter((t) => t.partId && !t.parentTakeId);
  const parts = project.beats.filter((b) => partTakes.some((t) => t.partId === b.id));
  // /try demo: some parts come already shot (sample takes, no recording). Stats count only what the creator shot.
  const isPre = (pid: string) => partTakes.filter((t) => t.partId === pid).every((t) => t.preShot);
  const mine = parts.filter((b) => !isPre(b.id));
  const preCount = parts.length - mine.length;
  const myTakes = partTakes.filter((t) => !t.preShot);
  if (!mine.length)
    return (
      <div className="nb-card space-y-3 p-6">
        <p className="font-display text-xl font-black uppercase">Nothing shot yet</p>
        <p className="text-zinc-400">Shoot at least one part, then come back for your report.</p>
        <Link href={`/p/${id}/record`} className="nb-btn inline-flex min-h-11 items-center gap-2 bg-[var(--color-pop)] px-4 text-zinc-100">
          Go to the shoot <IconArrowRight />
        </Link>
      </div>
    );

  const kept = (pid: string) => partTakes.find((t) => t.partId === pid && t.keep) ?? [...partTakes.filter((t) => t.partId === pid)].sort((a, b) => b.idx - a.idx)[0];
  const itemsOf = (pid: string) => project.items.filter((i) => i.segmentId === pid && !i.nonSpoken && i.matchMode !== "forbidden");
  const shotItems = mine.flatMap((b) => itemsOf(b.id));
  const said = (t: Take, i: MustSayItem) => t.coverage[i.id]?.status === "said";
  const keptSaid = mine.flatMap((b) => itemsOf(b.id).filter((i) => said(kept(b.id), i)));
  const own = shotItems.filter(isOwn);
  const brand = shotItems.filter((i) => !isOwn(i));
  const ownSaid = keptSaid.filter(isOwn).length;
  const brandSaid = keptSaid.filter((i) => !isOwn(i)).length;
  const local = keptSaid.filter((i) => LOCAL.has(kept(i.segmentId!).coverage[i.id]?.source ?? "")).length;
  const ai = keptSaid.filter((i) => AI.has(kept(i.segmentId!).coverage[i.id]?.source ?? "")).length;
  const ticks = myTakes.flatMap((t) => t.timing?.ticks ?? []).map((x) => x.ms);
  const tickMid = median(ticks);
  const tickBest = ticks.length ? Math.min(...ticks) : null;
  const cuesWritten = project.items.filter((i) => i.short && i.matchMode === "semantic" && mine.some((b) => b.id === i.segmentId)).length;
  const openers = project.beats.filter((b) => b.opener).length;

  // what OnCue caught: points missing (or held at ?) in takes that weren't kept
  const caught: { part: string; take: number; item: MustSayItem; heard?: string; fixed: boolean; pre?: boolean }[] = [];
  for (const t of partTakes) {
    if (t.keep) continue;
    for (const i of itemsOf(t.partId!)) {
      const c = t.coverage[i.id];
      if (i.required && c?.status !== "said") caught.push({ part: t.partId!, take: t.idx, item: i, heard: c?.status === "maybe" ? c.heard : undefined, fixed: said(kept(t.partId!), i), pre: t.preShot });
    }
  }
  const forbiddenSaid = partTakes.flatMap((t) => project.items.filter((i) => i.matchMode === "forbidden" && t.coverage[i.id]?.status === "forbidden").map((i) => ({ t, i })));
  const overruns = mine
    .map((b) => ({ b, t: kept(b.id) }))
    .filter(({ b, t }) => b.targetSec && (t.durationMs ?? 0) > b.targetSec * 1000 + 3000);
  const title = (pid: string) => project.beats.find((b) => b.id === pid)?.title ?? pid;

  return (
    <div className="flex flex-col gap-8 pb-10">
      <header>
        <span className="sticker -rotate-2 bg-emerald-500 text-sm text-zinc-100">
          <IconCheck className="h-3.5 w-3.5" /> That&apos;s a wrap
        </span>
        <h1 className="font-display mt-4 text-3xl font-black uppercase leading-tight">How your shoot went</h1>
        <p className="mt-2 text-zinc-400">
          {mine.length} of {project.beats.length} parts shot by you, in {myTakes.length} {myTakes.length === 1 ? "take" : "takes"}
          {preCount ? `, plus ${preCount} that came already shot (sample takes). The takes below cover the whole video.` : "."}
        </p>
      </header>

      <section className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Stat bg="bg-emerald-500" big={`${ownSaid}/${own.length}`} label="of your points said, in your own words" />
        <Stat bg="bg-amber-400" big={brand.length ? `${brandSaid}/${brand.length}` : "—"} label={brand.length ? "brand lines, said exactly" : "no brand part shot"} />
        <Stat bg="bg-[var(--color-pop)]" big={String(caught.length + forbiddenSaid.length)} label="slips caught before you packed up" />
        <Stat bg="bg-sky-400" big={tickMid !== null ? `${(tickMid / 1000).toFixed(1)}s` : "—"} label={tickBest !== null ? `typical time to a tick (fastest ${(tickBest / 1000).toFixed(1)}s)` : "time to a tick"} />
      </section>

      <section className="nb-card p-6">
        <h2 className="font-display text-xl font-black uppercase">How the AI helped you</h2>
        <ul className="mt-4 space-y-3 leading-relaxed">
          <Help>
            <b>Before you started:</b> it turned your points into {cuesWritten} short cues{openers ? ` and ${openers} opening lines` : ""}, so you glanced instead of reading a script.
          </Help>
          <Help>
            <b>While you talked:</b> it ticked {keptSaid.length} {keptSaid.length === 1 ? "point" : "points"} live: {local} matched instantly on your device, {ai} judged on meaning by the AI
            {ai ? ", each with a quote of your exact words" : ""}.
          </Help>
          {caught.length > 0 ? (
            caught.map((c, k) => (
              <Help key={k} tone="pop">
                <b>Caught in {title(c.part)}, take {c.take}{c.pre ? " (already shot)" : ""}:</b> {cueOf(c.item)}
                {c.heard ? ` (heard “${c.heard.replace(/[.,]$/, "")}”, ${mismatch(c.item)})` : " wasn't said"}.{" "}
                {c.fixed ? (c.pre ? "The retake has it." : "You nailed it on the retake.") : c.pre ? "That take was kept anyway." : "You kept the take anyway; your call."}
              </Help>
            ))
          ) : (
            <Help>
              <b>After each take:</b> every verdict came back clean. No reshoots needed.
            </Help>
          )}
          {forbiddenSaid.map(({ t, i }, k) => (
            <Help key={`f${k}`} tone="red">
              <b>Ruled-out line said in {title(t.partId!)}, take {t.idx}:</b> {i.short ?? i.textRequired}. Flagged so the editor can cut it.
            </Help>
          ))}
          {overruns.map(({ b, t }) => (
            <Help key={b.id} tone="sky">
              <b>On time:</b> {b.title} ran {Math.round((t.durationMs ?? 0) / 1000)}s against a {b.targetSec}s target. The time bar turned amber to nudge you.
            </Help>
          ))}
        </ul>
      </section>

      <section className="space-y-5">
        <h2 className="font-display text-xl font-black uppercase">Your takes</h2>
        {parts.map((b) => {
          const t = kept(b.id);
          const n = partTakes.filter((x) => x.partId === b.id).length;
          const pre = !!t.preShot;
          return (
            <article key={b.id} className={`nb-card overflow-hidden ${b.isIntegration ? "" : ""}`}>
              <div className={`flex flex-wrap items-baseline justify-between gap-2 border-b-[3px] border-zinc-800 px-5 py-3 ${b.isIntegration ? "bg-amber-400" : "bg-zinc-950"}`}>
                <p className="font-display text-lg font-black uppercase">{b.title}</p>
                <p className="font-mono text-sm text-zinc-500">
                  {pre ? "already shot · " : ""}take {t.idx} kept{n > 1 ? ` of ${n}` : ""} · {fmtMs(t.durationMs ?? 0)}
                  {b.targetSec ? ` / ~${b.targetSec}s` : ""}
                </p>
              </div>
              <div className="grid gap-5 p-5 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
                {pre ? <PreShotWords take={t} /> : <TakeMedia take={t} />}
                <ul className="space-y-2.5">
                  {itemsOf(b.id).map((i) => {
                    const c = t.coverage[i.id];
                    const ok = c?.status === "said";
                    return (
                      <li key={i.id} className="flex items-start gap-3">
                        <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-[2.5px] border-zinc-800 ${ok ? "bg-emerald-500" : c?.status === "maybe" ? "bg-amber-400" : "bg-zinc-900"}`}>
                          {ok ? <IconCheck className="h-3.5 w-3.5" /> : c?.status === "maybe" ? <span className="text-xs font-black">?</span> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="font-bold">{cueOf(i)}</span>
                          {ok && c?.startMs !== undefined && <span className="ml-2 font-mono text-xs text-zinc-500">{fmtMs(c.startMs)}</span>}
                          <span className="block text-sm text-zinc-400">
                            {ok && c?.evidenceQuote ? <>{pre ? "said" : "you said"} &ldquo;{c.evidenceQuote}&rdquo;</> : ok ? "said" : c?.status === "maybe" ? `heard “${c.heard ?? ""}”` : `not said: ${pointerText(i)}`}
                            {ok && c?.source && !pre && (LOCAL.has(c.source) ? " · on device" : AI.has(c.source) ? " · AI, on meaning" : "")}
                          </span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 border-t-[3px] border-zinc-800 px-5 py-3">
                {pre ? <span className="text-sm text-zinc-500">Sample take written for the demo.</span> : <EditorMarkerButtons project={project} fallback={t} compact />}
                <Link href={`/p/${id}/takes/${t.id}`} className="inline-flex items-center gap-1 font-bold underline decoration-[3px] underline-offset-4">
                  Full take log <IconArrowRight />
                </Link>
              </div>
            </article>
          );
        })}
      </section>

      <div className="flex flex-wrap gap-4">
        <Link href={`/p/${id}/record`} className="nb-btn flex min-h-12 items-center gap-2 bg-zinc-900 px-5 text-zinc-100">
          Back to the shot list
        </Link>
        <Link href="/try" className="nb-btn flex min-h-12 items-center gap-2 bg-[var(--color-pop)] px-5 text-zinc-100">
          Shoot it again
        </Link>
        <Link href="/sample" className="nb-btn flex min-h-12 items-center gap-2 bg-amber-400 px-5 text-zinc-100">
          <IconPlay /> The walkthrough
        </Link>
      </div>
    </div>
  );
}

function Stat({ big, label, bg }: { big: string; label: string; bg: string }) {
  return (
    <div className={`nb-card ${bg} p-4`}>
      <p className="font-display text-3xl font-black">{big}</p>
      <p className="mt-1 text-sm font-bold leading-snug">{label}</p>
    </div>
  );
}

function Help({ children, tone }: { children: React.ReactNode; tone?: "pop" | "red" | "sky" }) {
  const dot = tone === "pop" ? "bg-[var(--color-pop)]" : tone === "red" ? "bg-red-500" : tone === "sky" ? "bg-sky-400" : "bg-emerald-500";
  return (
    <li className="flex items-start gap-3">
      <span className={`mt-1.5 h-3 w-3 shrink-0 rounded-full border-2 border-zinc-800 ${dot}`} aria-hidden />
      <span className="text-zinc-300 [&_b]:text-zinc-100">{children}</span>
    </li>
  );
}

/** An already-shot sample take (the /try demo): no recording, so show what the creator said. */
function PreShotWords({ take }: { take: Take }) {
  return (
    <div className="rounded-xl border-[3px] border-zinc-800 bg-zinc-950 p-4 text-sm leading-relaxed text-zinc-400">
      <p className="mb-2 text-xs font-black uppercase tracking-wide text-zinc-500">Already shot · excerpt of what was said</p>
      {take.segments.map((s) => (
        <p key={s.id}>{s.text}</p>
      ))}
    </div>
  );
}

/** The kept take's own video (or audio), from this device. */
function TakeMedia({ take }: { take: Take }) {
  const [media, setMedia] = useState<{ url: string; video: boolean } | null | undefined>(undefined);
  useEffect(() => {
    let url: string | null = null;
    (async () => {
      const v = take.hasVideo ? await getMedia(videoKey(take.id)) : null;
      const a = v ? null : await getMedia(audioKey(take.id));
      const b = v ?? a;
      if (b) {
        url = URL.createObjectURL(b);
        setMedia({ url, video: !!v });
      } else setMedia(null);
    })().catch(() => setMedia(null));
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [take.id, take.hasVideo]);
  if (media === undefined) return <div className="aspect-video rounded-xl border-[3px] border-zinc-800 bg-zinc-950" />;
  if (!media)
    return (
      <div className="flex aspect-video items-center justify-center rounded-xl border-[3px] border-zinc-800 bg-zinc-950 p-4 text-center text-sm text-zinc-500">
        No recording on this device for this take.
      </div>
    );
  return media.video ? (
    <video src={media.url} controls playsInline className="aspect-video w-full rounded-xl border-[3px] border-zinc-800 bg-black object-cover" />
  ) : (
    <audio src={media.url} controls className="w-full" />
  );
}
