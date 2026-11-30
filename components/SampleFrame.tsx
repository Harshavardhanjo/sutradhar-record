"use client";
// The guided sample's viewfinder: real video (YouTube's player) or the animated creator, camera chrome, and the
// same part-by-part overlay the record screen uses (PartPrompter + PartRails), then the take verdict and the
// shot list. Nothing here shows the live transcript: the creator never sees captions (the sample page shows
// "what OnCue hears" below the frame, for viewers).
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Creator } from "@/components/Creator";
import { PartPrompter, PartRails, cueOf, pointerText, type PartStatus } from "@/components/hud";
import { StatusIcon } from "@/components/ui";
import { Replay, partItems, type SampleDef, type Snapshot } from "@/lib/replay";
import { fmtMs } from "@/lib/match/transcript";
import { loadYouTube, type YTPlayer } from "@/lib/youtube";
import { IconArrowRight, IconRec } from "@/components/Icons";

/**
 * Playback clock over a Replay. During a take with real footage, the video's own clock drives the overlay
 * (until the end of the speech); otherwise a frame clock. After each take the verdict holds the screen, then
 * the next take starts (the video seeks to its stretch).
 */
export function usePlayer(def: SampleDef, opts: { autoplay?: boolean; loop?: boolean; interactive?: boolean } = {}) {
  const interactive = !!opts.interactive;
  const replay = useMemo(() => new Replay(def), [def]);
  const [snap, setSnap] = useState<Snapshot>(() => replay.at(-1)); // before anything happens
  const [playing, setPlaying] = useState(!!opts.autoplay);
  const tRef = useRef(-1);
  const yt = useRef<YTPlayer | null>(null);
  const hold = useRef<{ until: number; next: number } | null>(null);
  const held = useRef(new Set<number>());
  const loop = !!opts.loop;

  const takeAt = useCallback((t: number) => def.takes.findIndex((k) => t >= k.start && t < k.stop), [def.takes]);
  const videoTo = useCallback(
    (t: number, play: boolean) => {
      const p = yt.current;
      const k = takeAt(t);
      if (!p || !def.video) return;
      const tk = def.takes[k];
      if (!tk || tk.videoOffset === undefined || (tk.videoEnd !== undefined && t >= tk.videoEnd)) {
        p.pauseVideo();
        return;
      }
      p.seekTo(Math.max(0, (t - tk.videoOffset) / 1000), true);
      if (play) p.playVideo();
      else p.pauseVideo();
      p.unloadModule?.("captions"); // YouTube may bring its captions back after a seek
    },
    [def, takeAt],
  );

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let lastPaint = 0;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      const h = hold.current;
      if (h) {
        if (now >= h.until) {
          hold.current = null;
          tRef.current = h.next;
          if (h.next >= def.total) {
            setSnap(replay.at(def.total));
            if (loop) {
              tRef.current = -1;
              held.current.clear();
            } else {
              setPlaying(false);
              return;
            }
          } else videoTo(h.next, true);
        }
      } else {
        const before = takeAt(tRef.current);
        const k = before;
        const tk = def.takes[k];
        const p = yt.current;
        if (tk && def.video && p && tk.videoOffset !== undefined && tk.videoEnd !== undefined && tRef.current < tk.videoEnd) {
          const v = p.getCurrentTime() * 1000 + tk.videoOffset;
          if (v > tRef.current - 50 && v < tk.stop) tRef.current = v; // follow the video (it may buffer)
          if (tRef.current >= tk.videoEnd) p.pauseVideo();
        } else tRef.current += dt;
        if (before < 0 && takeAt(tRef.current) >= 0) videoTo(tRef.current, true); // the check is done: roll
        // reached the end of a take: show the verdict and hold
        for (let i = 0; i < def.takes.length; i++) {
          const x = def.takes[i];
          if (!held.current.has(i) && tRef.current >= x.stop) {
            held.current.add(i);
            tRef.current = x.stop;
            yt.current?.pauseVideo();
            hold.current = { until: interactive ? Infinity : now + x.hold, next: def.takes[i + 1]?.start ?? def.total };
            break;
          }
        }
      }
      if (now - lastPaint > 33 || hold.current) {
        lastPaint = now;
        setSnap(replay.at(tRef.current));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, def, replay, takeAt, videoTo, loop, interactive]);

  /** Jump to t. Landing on a verdict (end of a take) holds it as if the take just stopped. */
  const seek = useCallback(
    (t: number, play = true) => {
      t = Math.max(-1, Math.min(def.total, t));
      tRef.current = t;
      held.current = new Set(def.takes.map((x, i) => (x.stop <= t ? i : -1)).filter((i) => i >= 0));
      hold.current = null;
      const ended = def.takes.findIndex((x) => x.stop === t);
      if (ended >= 0) {
        hold.current = { until: interactive ? Infinity : performance.now() + def.takes[ended].hold, next: def.takes[ended + 1]?.start ?? def.total };
        yt.current?.pauseVideo();
      } else videoTo(Math.max(t, def.takes[0].start), play && t >= def.takes[0].start);
      setSnap(replay.at(t));
    },
    [def, replay, videoTo, interactive],
  );
  const play = useCallback(() => {
    if (tRef.current >= def.total || tRef.current < 0) {
      seek(0, true); // from the before-you-start check
    } else if (!hold.current && tRef.current >= def.takes[0].start) videoTo(tRef.current, true);
    setPlaying(true);
  }, [def, seek, videoTo]);
  const pause = useCallback(() => {
    yt.current?.pauseVideo();
    setPlaying(false);
  }, []);
  /** Leave a verdict (the viewer clicked "Next part" / "Retake"): go to the next take and roll. */
  const advance = useCallback(() => {
    const h = hold.current;
    if (h) {
      hold.current = null;
      tRef.current = h.next;
      if (h.next >= def.total) {
        setSnap(replay.at(def.total));
        setPlaying(false);
        return;
      }
      videoTo(h.next, true);
      setSnap(replay.at(h.next));
    }
    setPlaying(true);
  }, [def.total, replay, videoTo]);
  const holding = () => !!hold.current;
  return { replay, snap, playing, play, pause, seek, advance, holding, yt };
}

/** YouTube's own embedded player, filling the frame; clicks go to OnCue's controls, not YouTube's. */
function YouTubeBackground({ videoId, startMs, ytRef, muted }: { videoId: string; startMs: number; ytRef: RefObject<YTPlayer | null>; muted?: boolean }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let p: YTPlayer | null = null;
    let dead = false;
    const box = host.current;
    loadYouTube().then((YT) => {
      if (dead || !box) return;
      const el = document.createElement("div");
      box.appendChild(el);
      p = new YT.Player(el, {
        videoId,
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        playerVars: { controls: 0, rel: 0, cc_load_policy: 0, playsinline: 1, disablekb: 1, iv_load_policy: 3, fs: 0, modestbranding: 1, start: Math.floor(startMs / 1000) },
        events: {
          onReady: (e) => {
            // muted: browsers only autoplay muted video, and the overlay follows the video clock (the home hero)
            if (muted) e.target.mute();
            ytRef.current = e.target;
            e.target.unloadModule?.("captions"); // OnCue shows its own cues; hide YouTube's captions
          },
          onStateChange: (e) => e.target.unloadModule?.("captions"),
          onApiChange: (e) => e.target.unloadModule?.("captions"), // captions load lazily: switch them off when they do
        },
      });
    });
    // some viewers have captions on by default in their YouTube settings; keep them off
    const iv = setInterval(() => p?.unloadModule?.("captions"), 1000);
    return () => {
      clearInterval(iv);
      dead = true;
      ytRef.current = null;
      p?.destroy();
      if (box) box.replaceChildren();
    };
  }, [videoId, startMs, ytRef, muted]);
  return (
    <>
      <div ref={host} className="absolute inset-0 [&_iframe]:h-full [&_iframe]:w-full" />
      <div className="absolute inset-0 z-[5]" aria-hidden />
    </>
  );
}

function Meter({ level, t }: { level: number; t: number }) {
  return (
    <div className="flex h-[2.2cqw] min-h-3 items-end gap-[0.25cqw]" aria-hidden>
      {Array.from({ length: 10 }, (_, k) => {
        const v = level * (0.55 + 0.45 * Math.abs(Math.sin(t / 90 + k * 1.7)));
        const lit = v * 10 > k;
        return <span key={k} className={`w-[0.35cqw] min-w-[2px] rounded-full ${lit ? (k > 7 ? "bg-amber-400" : "bg-emerald-400") : "bg-white/20"}`} style={{ height: `${30 + k * 7}%` }} />;
      })}
    </div>
  );
}

/** Shot-list status as of this moment in the sample. */
function statusAt(replay: Replay, snap: Snapshot): Record<string, PartStatus> {
  const out: Record<string, PartStatus> = {};
  for (const b of replay.project.beats) {
    const rs = snap.results.filter((r) => r.partId === b.id);
    out[b.id] = { takes: rs.length + (snap.phase === "live" && snap.partId === b.id ? 1 : 0), kept: rs.some((r) => r.missing.length === 0) || (b.id !== snap.partId && rs.length > 0 && snap.phase !== "intro") };
  }
  return out;
}

/** Hands-on controls when the viewer drives the walkthrough (the sample page); absent = it plays itself. */
export type FrameControls = { fixed: Set<string>; onFix: (label: string) => void; onStart: () => void; onVerdict: () => void };

export function SampleFrame({
  snap,
  replay,
  ytRef,
  onPlay,
  showPlay,
  controls,
  muted,
}: {
  snap: Snapshot;
  replay: Replay;
  ytRef?: RefObject<YTPlayer | null>;
  onPlay?: () => void;
  showPlay?: boolean;
  controls?: FrameControls;
  /** start the real footage muted, so it can autoplay (the home hero) */
  muted?: boolean;
}) {
  const { project, def } = replay;
  const live = snap.phase === "live";
  const fallback = useRef<YTPlayer | null>(null);
  const items = partItems(project, snap.partId);
  const takeN = snap.take >= 0 ? def.takes.slice(0, snap.take + 1).filter((x) => x.partId === def.takes[snap.take].partId).length : 1;
  const elapsed = live ? Math.max(0, snap.t - snap.takeStart) : 0;
  const status = statusAt(replay, snap);
  const firstVideoMs = def.takes[0].videoOffset !== undefined ? def.takes[0].start - def.takes[0].videoOffset : 0;
  return (
    <div className={`stage @container relative aspect-video w-full overflow-hidden rounded-2xl bg-black ring-1 ring-white/10 ${def.video ? "" : "grain"}`}>
      {def.video ? <YouTubeBackground videoId={def.video.id} startMs={firstVideoMs} ytRef={ytRef ?? fallback} muted={muted} /> : <Creator level={snap.level} speaking={snap.speaking} />}
      {def.video && <div className="pointer-events-none absolute inset-0 z-[6] bg-gradient-to-b from-black/60 via-transparent to-black/25" />}
      <div className="vf-corners pointer-events-none absolute inset-[2.2cqw] z-[7]" />

      {/* camera chrome */}
      <div className="absolute left-[3cqw] top-[2.6cqw] z-20 flex items-center gap-[0.8cqw] font-mono text-[clamp(9px,1.3cqw,18px)] tabular">
        {live ? (
          <span className="flex items-center gap-[0.6cqw] rounded-md bg-red-500 px-[0.8cqw] py-[0.25cqw] font-semibold text-white">
            <span className="h-[0.8cqw] min-h-1.5 w-[0.8cqw] min-w-1.5 animate-pulse rounded-full bg-white" />
            REC
          </span>
        ) : (
          <span className="rounded-md bg-white/15 px-[0.8cqw] py-[0.25cqw] font-semibold text-zinc-200">STBY</span>
        )}
        <span className="text-white/90 [text-shadow:0_1px_6px_rgba(0,0,0,.6)]">{fmtMs(elapsed)}</span>
        {snap.take >= 0 && <span className="text-white/70 [text-shadow:0_1px_6px_rgba(0,0,0,.6)]">take {takeN}</span>}
      </div>
      <div className="absolute bottom-[2.8cqw] left-[3cqw] z-20">
        <Meter level={snap.level} t={snap.t} />
      </div>

      {/* OnCue overlay: the same part prompter and rails as the record screen */}
      {(snap.phase === "intro" || live) && (
        <>
          <div className="absolute inset-x-0 top-[5.5cqw] z-10">
            <PartPrompter beats={project.beats} items={items} coverage={snap.coverage} hearing={snap.hearing} partId={snap.partId} live={live} elapsedMs={elapsed} offScript={snap.offScript} inFrame />
          </div>
          <PartRails beats={project.beats} items={items} coverage={snap.coverage} hearing={snap.hearing} partId={snap.partId} live={live} elapsedMs={elapsed} status={status} inFrame />
        </>
      )}

      {snap.checking && <PreShoot snap={snap} replay={replay} controls={controls} />}
      {live && snap.take === 0 && elapsed > 1200 && elapsed < 12_000 && <Callouts />}
      {snap.phase === "verdict" && <Verdict snap={snap} replay={replay} onAction={controls?.onVerdict} />}
      {snap.phase === "proof" && <ShotList snap={snap} replay={replay} />}

      {showPlay && (
        <button onClick={onPlay} className="group absolute inset-0 z-40 flex items-center justify-center bg-black/40" aria-label="Play the sample">
          <span className="flex items-center gap-[1.2cqw] rounded-full bg-white px-[2.6cqw] py-[1.3cqw] text-[clamp(13px,1.8cqw,26px)] font-semibold text-zinc-950 shadow-2xl transition-transform group-hover:scale-105">
            <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="currentColor" aria-hidden>
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
            {def.video ? "Play with sound" : "Play the sample"}
          </span>
        </button>
      )}
    </div>
  );
}

/** The take verdict, as on the record screen: said, missing, and what comes next. */
function Verdict({ snap, replay, onAction }: { snap: Snapshot; replay: Replay; onAction?: () => void }) {
  const r = snap.results.find((x) => x.take === snap.take);
  if (!r) return null;
  const { def, project } = replay;
  const part = project.beats.find((b) => b.id === r.partId);
  const items = partItems(project, r.partId);
  const n = def.takes.slice(0, snap.take + 1).filter((x) => x.partId === r.partId).length;
  const next = def.takes[snap.take + 1];
  const nextPart = next ? project.beats.find((b) => b.id === next.partId) : undefined;
  const ok = r.missing.length === 0;
  const brandMissing = r.missing.some((i) => !/^s\d+-/.test(i.id));
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-[3cqw]">
      <div className="glass rise w-full max-w-[60cqw] rounded-2xl p-[2.4cqw] text-[clamp(11px,1.5cqw,21px)]">
        <p className="font-mono text-[0.75em] uppercase tracking-widest text-zinc-400">
          {part?.title} · take {n} · {fmtMs(r.durationMs)}
        </p>
        {ok ? (
          <p className="mt-[0.6cqw] text-[1.6em] font-semibold tracking-tight text-white">
            <span className="text-emerald-400">✓</span> All {items.length} points said
          </p>
        ) : (
          <>
            <p className="mt-[0.6cqw] text-[1.35em] font-semibold text-amber-300">
              {r.missing.length} {r.missing.length === 1 ? "point" : "points"} missing
            </p>
            <ul className="mt-[0.8cqw] space-y-[0.8cqw]">
              {r.missing.map((i) => {
                const c = r.coverage[i.id];
                const own = /^s\d+-/.test(i.id);
                return (
                  <li key={i.id} className="flex items-start gap-[1cqw]">
                    <StatusIcon status={c?.status === "maybe" ? "maybe" : "missing"} />
                    <span className="min-w-0">
                      <span className="block font-semibold text-white">{cueOf(i)}</span>
                      <span className={own ? "text-zinc-400" : "text-amber-300"}>
                        {own ? `${pointerText(i)} · own point, the creator's call` : `Brand line, must be exact${c?.heard ? ` · heard “${c.heard}”` : ""}`}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          </>
        )}
        <div className="mt-[1.6cqw] flex flex-wrap items-center gap-[1cqw]">
          {(() => {
            const label =
              !ok && brandMissing ? (
                <>
                  <IconRec /> Retake {part?.title}
                </>
              ) : nextPart ? (
                next.partId === r.partId ? (
                  <>
                    <IconRec /> Retake {part?.title}
                  </>
                ) : (
                  <>
                    Next: {nextPart.title} <IconArrowRight />
                  </>
                )
              ) : (
                <>
                  Shot list <IconArrowRight />
                </>
              );
            const cls = `inline-flex items-center gap-[0.5em] rounded-xl px-[1.6cqw] py-[0.7cqw] font-semibold ${!ok && brandMissing ? "bg-red-500 text-white" : "bg-white text-zinc-950"}`;
            return onAction ? (
              <button onClick={onAction} className={`${cls} cta-pulse ring-[0.3cqw] ring-sky-400/70 hover:brightness-110`}>
                {label}
              </button>
            ) : (
              <span className={cls}>{label}</span>
            );
          })()}
          {!ok && !brandMissing && <span className="text-zinc-400">{nextPart && next.partId !== r.partId ? "keeping this take" : "or keep this take"}</span>}
          {onAction && <span className="text-sky-300">{`\u2190 click, as ${def.who.they} would`}</span>}
        </div>
      </div>
    </div>
  );
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The end of the shoot: each part with its kept take, and when each point was said, in the creator's words. */
function ShotList({ snap, replay }: { snap: Snapshot; replay: Replay }) {
  const { project, def } = replay;
  const parts = project.beats.filter((b) => snap.results.some((r) => r.partId === b.id));
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-[2.4cqw]">
      <div className="glass rise max-h-full w-full max-w-[82cqw] overflow-hidden rounded-2xl p-[2cqw] text-[clamp(9px,1.25cqw,18px)]">
        <p className="flex items-baseline justify-between">
          <span className="text-[1.2em] font-semibold text-white">Shot list</span>
          <span className="font-mono text-zinc-400">{parts.length} parts · {snap.results.length} takes</span>
        </p>
        <div className="mt-[0.8cqw] space-y-[0.9cqw]">
          {parts.map((b) => {
            const rs = snap.results.filter((r) => r.partId === b.id);
            const kept = rs.find((r) => r.missing.length === 0) ?? rs[rs.length - 1];
            const keptN = def.takes.filter((x, i) => x.partId === b.id && i <= kept.take).length;
            const items = partItems(project, b.id);
            return (
              <div key={b.id}>
                <p className="flex items-baseline gap-[0.8cqw]">
                  <span className={kept.missing.length ? "text-amber-300" : "text-emerald-400"}>{kept.missing.length ? "!" : "✓"}</span>
                  <span className={`font-semibold ${b.isIntegration ? "text-amber-200" : "text-white"}`}>{b.title}</span>
                  <span className="font-mono text-zinc-400">
                    take {keptN} kept{rs.length > 1 ? ` of ${rs.length}` : ""}
                  </span>
                </p>
                <ul className="pl-[1.8em]">
                  {items.map((i) => {
                    const c = kept.coverage[i.id];
                    const said = c?.status === "said";
                    return (
                      <li key={i.id} className="grid grid-cols-[3.6em_1fr] gap-[0.8cqw]">
                        <span className={`font-mono tabular ${said ? "text-zinc-500" : "text-amber-300"}`}>{said && c?.startMs !== undefined ? fmtMs(c.startMs - def.takes[kept.take].start) : "—"}</span>
                        <span className="min-w-0 truncate">
                          <span className={said ? "text-zinc-100" : "text-zinc-400"}>{cueOf(i)}</span>
                          {said && c?.evidenceQuote && norm(c.evidenceQuote) !== norm(i.textRequired) && <span className="text-zinc-500">{`  “${c.evidenceQuote}”`}</span>}
                          {!said && <span className="text-zinc-500"> · not said in the kept take</span>}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/** Numbered labels on the overlay during the first take, for people watching the sample. */
export const CALLOUTS = ["Her next point to say, under the lens", "What's left in this part", "Time on this part"];
function Callouts() {
  const pin = (n: number, cls: string, label: string) => (
    <div className={`rise pointer-events-none absolute z-20 flex items-center gap-[0.6cqw] ${cls}`}>
      <span className="flex h-[2.2cqw] min-h-4 w-[2.2cqw] min-w-4 items-center justify-center rounded-full bg-sky-400 text-[clamp(9px,1.3cqw,18px)] font-bold text-zinc-950 shadow-lg">{n}</span>
      <span className="rounded-md bg-sky-400 px-[0.7cqw] py-[0.2cqw] text-[clamp(9px,1.25cqw,17px)] font-semibold text-zinc-950 shadow-lg">{label}</span>
    </div>
  );
  return (
    <>
      {pin(1, "left-[3cqw] top-[10cqw]", "Her next point")}
      {pin(2, "right-[24cqw] bottom-[8cqw] hidden @2xl:flex", "What's left")}
      {pin(3, "right-[3cqw] top-[10cqw]", "Time on this part")}
    </>
  );
}

/** The before-you-start check, as the record screen shows it (here: an example reading for this shot). */
function PreShoot({ snap, replay, controls }: { snap: Snapshot; replay: Replay; controls?: FrameControls }) {
  const { def, project } = replay;
  const part = project.beats.find((b) => b.id === def.takes[0].partId);
  const pts = part ? partItems(project, part.id) : [];
  const rows = def.precheck.map((r) => {
    const warn = !!r.warn && (controls ? !controls.fixed.has(r.label) : r.fixAt === undefined || snap.t < r.fixAt);
    return { label: r.label, warn, text: warn ? r.warn! : r.ok, fixLabel: r.fixLabel };
  });
  const toFix = rows.filter((r) => r.warn).length;
  return (
    <>
      <div className="pointer-events-none absolute inset-x-[8%] top-[36%] z-[8] border-t border-dashed border-white/35" aria-hidden>
        <span className="absolute -top-[1.8cqw] left-0 text-[clamp(8px,1.05cqw,14px)] uppercase tracking-widest text-white/60">eyes about here</span>
      </div>
      <div className="absolute inset-x-[6cqw] bottom-[3cqw] z-20">
        <div className="glass rise rounded-[1.4cqw] p-[1.6cqw] text-[clamp(9px,1.3cqw,18px)]">
          <div className="flex items-baseline justify-between">
            <span className="font-mono uppercase tracking-widest text-zinc-400">Before you start</span>
            <span className={`font-semibold ${toFix ? "text-amber-300" : "text-emerald-300"}`}>{toFix ? `${toFix} to fix` : "All set ✓"}</span>
          </div>
          <div className="mt-[0.8cqw] grid grid-cols-3 gap-[0.8cqw]">
            {rows.map((r) => (
              <div key={r.label} className={`flex items-start gap-[0.6cqw] rounded-[0.8cqw] px-[1cqw] py-[0.6cqw] ${r.warn ? "bg-amber-400/15" : "bg-white/[.05]"}`}>
                <span className={`font-bold ${r.warn ? "text-amber-300" : "text-emerald-400"}`}>{r.warn ? "!" : "✓"}</span>
                <span>
                  <span className="block font-semibold text-zinc-100">{r.label}</span>
                  <span className={r.warn ? "text-amber-100" : "text-zinc-400"}>{r.text}</span>
                  {r.warn && controls && (
                    <button
                      onClick={() => controls.onFix(r.label)}
                      className="cta-pulse mt-[0.5cqw] block rounded-lg bg-amber-300 px-[0.9cqw] py-[0.3cqw] font-semibold text-zinc-950 ring-[0.3cqw] ring-sky-400/70"
                     
                    >
                      Fix it: {r.fixLabel ?? "she turns to the light"}
                    </button>
                  )}
                </span>
              </div>
            ))}
          </div>
          {part && (
            <p className="mt-[0.8cqw] border-t border-white/10 pt-[0.8cqw] text-zinc-300">
              <span className="font-semibold text-white">{part.title}</span>
              {part.targetSec ? <span className="text-zinc-400">{` · about ${part.targetSec}s`}</span> : null}
              {part.opener ? <span className="italic text-zinc-200">{` · open with “${part.opener}”`}</span> : null}
              {pts.length > 0 && <span className="text-emerald-300">{` · then ${pts.map((i) => cueOf(i)).join(" → ")}`}</span>}
            </p>
          )}
          {controls && (
            <div className="mt-[1cqw] flex items-center gap-[1cqw]">
              <button
                onClick={controls.onStart}
                disabled={toFix > 0}
                className={`inline-flex min-h-10 items-center gap-[0.5em] rounded-xl bg-red-500 px-[1.6cqw] py-[0.6cqw] font-semibold text-white ring-[0.3cqw] ring-sky-400/70 disabled:opacity-40 disabled:ring-0 ${toFix ? "" : "cta-pulse"}`}
               
              >
                <IconRec /> Start take
              </button>
              <span className="text-sky-300">{toFix ? "fix the check above first" : `\u2190 click, as ${def.who.they} would`}</span>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
