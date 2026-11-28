"use client";
// The guided sample's viewfinder: real video (YouTube's player) or the animated creator, camera chrome,
// and the real OnCue overlay.
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Creator } from "@/components/Creator";
import { PrompterLine, SideRails, pointerText } from "@/components/hud";
import { StatusIcon } from "@/components/ui";
import { Replay, type SampleDef, type Snapshot } from "@/lib/replay";
import { fmtMs } from "@/lib/match/transcript";
import { loadYouTube, type YTPlayer } from "@/lib/youtube";
import type { MustSayItem } from "@/lib/types";

/** Playback clock over a Replay. With a video, the video's own clock drives the overlay until the clip ends. */
export function usePlayer(def: SampleDef, opts: { autoplay?: boolean; loopAt?: number } = {}) {
  const replay = useMemo(() => new Replay(def), [def]);
  const [snap, setSnap] = useState<Snapshot>(() => replay.at(-1)); // before anything happens (events at 0:00 apply on play)
  const [playing, setPlaying] = useState(!!opts.autoplay);
  const tRef = useRef(0);
  const yt = useRef<YTPlayer | null>(null);
  const loopAt = opts.loopAt;
  const clipEnd = def.video?.end;

  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let last = performance.now();
    let lastPaint = 0;
    const tick = (now: number) => {
      const dt = now - last;
      last = now;
      if (clipEnd !== undefined && tRef.current < clipEnd && yt.current) {
        const v = yt.current.getCurrentTime() * 1000;
        if (v > 0) tRef.current = v;
        if (tRef.current >= clipEnd) yt.current.pauseVideo();
      } else tRef.current += dt;
      if (loopAt && tRef.current > loopAt) tRef.current = 0;
      if (tRef.current >= def.total) {
        tRef.current = def.total;
        setSnap(replay.at(def.total));
        setPlaying(false);
        return;
      }
      if (now - lastPaint > 33) {
        lastPaint = now;
        setSnap(replay.at(tRef.current));
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, loopAt, clipEnd, def.total, replay]);

  const seek = useCallback(
    (t: number) => {
      tRef.current = Math.max(0, Math.min(def.total, t));
      if (yt.current && clipEnd !== undefined) {
        if (tRef.current < clipEnd) yt.current.seekTo(tRef.current / 1000, true);
        else yt.current.pauseVideo();
      }
      setSnap(replay.at(tRef.current));
    },
    [def.total, clipEnd, replay],
  );
  const play = useCallback(() => {
    if (tRef.current >= def.total) seek(0);
    if (yt.current && clipEnd !== undefined && tRef.current < clipEnd) yt.current.playVideo();
    setPlaying(true);
  }, [def.total, clipEnd, seek]);
  const pause = useCallback(() => {
    yt.current?.pauseVideo();
    setPlaying(false);
  }, []);
  return { replay, snap, playing, play, pause, seek, yt };
}

/** YouTube's own embedded player, filling the frame; clicks go to OnCue's controls, not YouTube's. */
function YouTubeBackground({ video, ytRef }: { video: NonNullable<SampleDef["video"]>; ytRef: RefObject<YTPlayer | null> }) {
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
        videoId: video.id,
        host: "https://www.youtube-nocookie.com",
        width: "100%",
        height: "100%",
        playerVars: { controls: 0, rel: 0, cc_load_policy: 0, playsinline: 1, disablekb: 1, iv_load_policy: 3, fs: 0, modestbranding: 1, start: Math.floor(video.start / 1000) },
        events: {
          onReady: (e) => {
            ytRef.current = e.target;
            e.target.unloadModule?.("captions"); // OnCue shows what it hears; hide YouTube's own captions
          },
          onStateChange: (e) => e.target.unloadModule?.("captions"),
        },
      });
    });
    return () => {
      dead = true;
      ytRef.current = null;
      p?.destroy();
      if (box) box.replaceChildren();
    };
  }, [video.id, video.start, ytRef]);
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

export function SampleFrame({
  snap,
  replay,
  ytRef,
  onPickup,
  onPlay,
  showPlay,
}: {
  snap: Snapshot;
  replay: Replay;
  ytRef?: RefObject<YTPlayer | null>;
  onPickup?: () => void;
  onPlay?: () => void;
  showPlay?: boolean;
}) {
  const { project, items, def } = replay;
  const live = snap.phase === "live" || snap.phase === "pickup";
  const takeT = snap.phase === "pickup" && def.pickupAt ? snap.t - def.pickupAt : snap.t;
  const missing = replay.missing(snap.confirmed);
  const brandMissing = missing.some((i) => !/^s\d+-/.test(i.id));
  const fallback = useRef<YTPlayer | null>(null);
  return (
    <div className={`@container relative aspect-video w-full overflow-hidden rounded-2xl bg-black ring-1 ring-white/10 ${def.video ? "" : "grain"}`}>
      {def.video ? <YouTubeBackground video={def.video} ytRef={ytRef ?? fallback} /> : <Creator level={snap.level} speaking={snap.speaking} />}
      {def.video && <div className="pointer-events-none absolute inset-0 z-[6] bg-gradient-to-b from-black/55 via-transparent to-black/30" />}
      <div className="vf-corners pointer-events-none absolute inset-[2.2cqw] z-[7]" />

      {/* camera chrome */}
      <div className="absolute left-[3cqw] top-[2.6cqw] z-20 flex items-center gap-[0.8cqw] font-mono text-[clamp(9px,1.3cqw,18px)] tabular">
        {live ? (
          <span className="flex items-center gap-[0.6cqw] rounded-md bg-red-500 px-[0.8cqw] py-[0.25cqw] font-semibold text-white">
            <span className="h-[0.8cqw] min-h-1.5 w-[0.8cqw] min-w-1.5 animate-pulse rounded-full bg-white" />
            {snap.phase === "pickup" ? "PICKUP" : "REC"}
          </span>
        ) : (
          <span className="rounded-md bg-white/15 px-[0.8cqw] py-[0.25cqw] font-semibold text-zinc-200">{snap.phase === "intro" ? "STANDBY" : "STOPPED"}</span>
        )}
        <span className="text-white/90 [text-shadow:0_1px_6px_rgba(0,0,0,.6)]">{fmtMs(Math.max(0, live ? takeT : snap.phase === "intro" ? 0 : def.stopAt))}</span>
      </div>
      {!def.video && <div className="absolute right-[3cqw] top-[2.6cqw] z-20 font-mono text-[clamp(9px,1.2cqw,16px)] text-white/70 [text-shadow:0_1px_6px_rgba(0,0,0,.6)]">1080p · 30</div>}
      <div className="absolute bottom-[2.8cqw] left-[3cqw] z-20">
        <Meter level={snap.level} t={snap.t} />
      </div>

      {/* OnCue overlay */}
      {(snap.phase === "intro" || live) && (
        <>
          <div className="absolute inset-x-0 top-[5.5cqw] z-10">
            <PrompterLine beats={project.beats} items={items} coverage={snap.coverage} hearing={snap.hearing} segId={snap.segId} live={live} offScript={snap.offScript} inFrame />
          </div>
          {snap.phase !== "pickup" && <SideRails beats={project.beats} items={items} coverage={snap.coverage} hearing={snap.hearing} segId={snap.segId} live={live} inFrame />}
          {snap.caption && (
            <div className="absolute inset-x-[18cqw] bottom-[2.6cqw] z-10 text-center">
              <span className="glass inline rounded-lg px-[1cqw] py-[0.3cqw] text-[clamp(10px,1.45cqw,22px)] leading-relaxed text-zinc-100 [box-decoration-break:clone]">
                <span className="text-zinc-400">Hearing </span>
                {snap.caption}
              </span>
            </div>
          )}
        </>
      )}

      {/* the wrap: what's missing before packing up */}
      {snap.phase === "wrap" && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/55 p-[3cqw]">
          <div className="glass rise w-full max-w-[62cqw] rounded-2xl p-[2.4cqw] text-[clamp(11px,1.55cqw,22px)]">
            <p className="font-semibold text-white">
              <span className="text-red-400">■</span> Stopped · {missing.length ? `${missing.length} ${missing.length === 1 ? "point" : "lines"} missing` : "nothing missing"}
            </p>
            <ul className="mt-[1.4cqw] space-y-[1cqw]">
              {missing.map((i) => (
                <MissingRow key={i.id} item={i} heard={snap.confirmed[i.id]?.heard} status={snap.confirmed[i.id]?.status ?? "missing"} />
              ))}
            </ul>
            {brandMissing && def.pickupAt ? (
              <div className="mt-[1.8cqw] flex items-center gap-[1.2cqw]">
                <button onClick={onPickup} className="rounded-xl bg-red-500 px-[1.6cqw] py-[0.8cqw] font-semibold text-white hover:bg-red-600">
                  ● Record a pickup
                </button>
                <span className="text-zinc-400">for the promo code: about ten seconds</span>
              </div>
            ) : (
              <p className="mt-[1.6cqw] text-zinc-400">No brand lines in this video, so nothing has to be re-shot. She can add it in a pickup, or let it go.</p>
            )}
          </div>
        </div>
      )}

      {snap.phase === "proof" && <Proof snap={snap} replay={replay} />}

      {showPlay && (
        <button onClick={onPlay} className="group absolute inset-0 z-40 flex items-center justify-center bg-black/40" aria-label="Play the sample">
          <span className="flex items-center gap-[1.2cqw] rounded-full bg-white px-[2.6cqw] py-[1.3cqw] text-[clamp(13px,1.8cqw,26px)] font-semibold text-zinc-950 shadow-2xl transition-transform group-hover:scale-105">
            <svg viewBox="0 0 24 24" className="h-[1.2em] w-[1.2em]" fill="currentColor" aria-hidden>
              <path d="M7 4.5v15l13-7.5z" />
            </svg>
            {def.video ? "Play with sound" : "Play the 90-second sample"}
          </span>
        </button>
      )}
    </div>
  );
}

function MissingRow({ item, heard, status }: { item: MustSayItem; heard?: string; status: "said" | "maybe" | "missing" | "forbidden" }) {
  const own = /^s\d+-/.test(item.id);
  return (
    <li className="flex items-start gap-[1cqw]">
      <StatusIcon status={status === "maybe" ? "maybe" : "missing"} />
      <span className="min-w-0">
        <span className="block font-medium text-white">{pointerText(item)}</span>
        <span className={own ? "text-zinc-400" : "text-amber-300"}>
          {own ? "Own point · the creator's call" : `Brand line · must fix${heard ? ` · heard “${heard}”` : ""}`}
        </span>
      </span>
    </li>
  );
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");

function Proof({ snap, replay }: { snap: Snapshot; replay: Replay }) {
  const brandSeg = replay.project.beats.find((b) => b.isIntegration);
  const own = replay.items.filter((i) => /^s\d+-p/.test(i.id));
  const ownSaid = own.filter((i) => snap.confirmed[i.id]?.status === "said").length;
  const skipped = own.filter((i) => snap.confirmed[i.id]?.status !== "said");
  const when = (id: string) => (id === "promo" ? Infinity : (snap.confirmed[id]?.startMs ?? Infinity));
  const rows = (brandSeg ? replay.items.filter((i) => i.segmentId === brandSeg.id && i.required) : own).sort((a, b) => when(a.id) - when(b.id));
  return (
    <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/65 p-[3cqw]">
      <div className="glass rise w-full max-w-[78cqw] rounded-2xl p-[2.4cqw] text-[clamp(10px,1.35cqw,20px)]">
        <p className="flex items-baseline justify-between gap-[2cqw]">
          <span className="text-[1.15em] font-semibold text-white">
            <span className="text-emerald-400">✓</span> {brandSeg ? `NimbuFresh: all ${rows.length} brand lines said` : `${ownSaid} of ${own.length} points said`}
          </span>
          <span className="shrink-0 font-mono text-zinc-400">take log</span>
        </p>
        <ul className="mt-[1.2cqw] divide-y divide-white/10">
          {rows.map((i) => {
            const c = snap.confirmed[i.id];
            const pickup = i.id === "promo";
            const said = c?.status === "said";
            return (
              <li key={i.id} className="grid grid-cols-[4.5em_1fr] gap-[1.2cqw] py-[0.5cqw]">
                <span className={`font-mono tabular ${said || pickup ? "text-zinc-400" : "text-red-400"}`}>{pickup ? "pickup" : said && c?.startMs !== undefined ? fmtMs(c.startMs) : "missed"}</span>
                <span className="min-w-0 truncate">
                  <span className={said ? "font-medium text-white" : "font-medium text-zinc-400"}>{pointerText(i)}</span>
                  {said && c?.evidenceQuote && !pickup && norm(c.evidenceQuote) !== norm(i.textRequired) && <span className="text-zinc-400">{`  “${c.evidenceQuote}”`}</span>}
                  {pickup && <span className="text-zinc-400">{"  “use code NIMBU20 for twenty percent off.”"}</span>}
                </span>
              </li>
            );
          })}
        </ul>
        {brandSeg && (
          <p className="mt-[1cqw] text-zinc-400">
            Own script: {ownSaid} of {own.length} points{skipped.length ? `. Skipped: “${pointerText(skipped[0])}”` : ""}
          </p>
        )}
      </div>
    </div>
  );
}
