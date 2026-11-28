"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, shortLabel, Spinner, STATUS_META, StatusIcon } from "@/components/ui";
import { CoverageEngine, missingAtStop, type JudgeRequest } from "@/lib/match/engine";
import { createSttSession, keytermsFor, SimSession, SIM_PICKUP, SIM_TAKE, type SttSession } from "@/lib/stt/client";
import { fakeStream, getMedia, pickMime, stopStream, vibrate } from "@/lib/media";
import { audioKey, putMedia, useProject, uuid, videoKey } from "@/lib/store/local";
import { applyIntegrationPlacement, applyPlacement, brandSpanFor, runFinalPass } from "@/lib/finalize";
import { combinedCoverage } from "@/lib/report";
import { fmtMs } from "@/lib/match/transcript";
import type { Coverage, MustSayItem, Project, Take, TranscriptSegment } from "@/lib/types";

type Phase = "setup" | "live" | "stopping" | "done";

export default function RecordPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Recorder />
    </Suspense>
  );
}

const DRIFT_MS = 45_000;
const MAX_MS = 5 * 60_000; // recording cap (HACKATHON §6)
const MEDIA_OK = "sr:media-ok";

async function judgeFetch(req: JudgeRequest) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 7000);
  try {
    const res = await fetch("/api/judge", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(req), signal: ctrl.signal });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "judge failed");
    return res.json();
  } finally {
    clearTimeout(t);
  }
}

function Recorder() {
  const { project: id } = useParams<{ project: string }>();
  const search = useSearchParams();
  const pickupOf = search.get("pickup");
  const sim = search.get("sim") === "1";
  const router = useRouter();
  const { project, update } = useProject(id);

  const [phase, setPhase] = useState<Phase>("setup");
  const [audioOnly, setAudioOnly] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [sttError, setSttError] = useState<string | null>(null);
  const [coverage, setCoverage] = useState<Coverage>({});
  const [partial, setPartial] = useState("");
  const [lastFinal, setLastFinal] = useState("");
  const [showWords, setShowWords] = useState(true);
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [beatId, setBeatId] = useState<string | null>(null);
  const [drifting, setDrifting] = useState(false);
  const [savedTake, setSavedTake] = useState<Take | null>(null);
  const [finalChecking, setFinalChecking] = useState(false);
  const [provider, setProvider] = useState<string>("");
  const [vibeOn, setVibeOn] = useState(false);
  const [health, setHealth] = useState<{ llm: boolean; stt: string } | null>(null);
  // Explain mic/camera before the browser prompt (first visit only).
  const [permReady, setPermReady] = useState<boolean | null>(null);
  const stopRef = useRef<(() => void) | null>(null);

  const videoEl = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const engine = useRef<CoverageEngine | null>(null);
  const stt = useRef<SttSession | null>(null);
  const recorders = useRef<{ main?: MediaRecorder; audio?: MediaRecorder }>({});
  const chunks = useRef<{ main: Blob[]; audio: Blob[] }>({ main: [], audio: [] });
  const recStart = useRef(0);
  const takeId = useRef<string>("");
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);

  const parentTake = useMemo(() => (pickupOf && project ? project.takes.find((t) => t.id === pickupOf) : undefined), [pickupOf, project]);

  // Items tracked in this recording: all spoken items, or (pickup) only those still missing.
  const items: MustSayItem[] = useMemo(() => {
    if (!project) return [];
    const spoken = project.items.filter((i) => !i.nonSpoken);
    if (!parentTake) return spoken;
    const comb = combinedCoverage(project, parentTake);
    return spoken.filter((i) => i.matchMode !== "forbidden" ? i.required && comb[i.id]?.status !== "said" : true);
  }, [project, parentTake]);

  const hudItems = items.filter((i) => i.matchMode !== "forbidden");
  const forbiddenItems = items.filter((i) => i.matchMode === "forbidden");

  // ---- camera preview ----
  const openMedia = useCallback(async () => {
    stopStream(stream.current);
    setMediaError(null);
    const m = sim ? { ok: true as const, stream: fakeStream(), video: !audioOnly } : await getMedia({ video: !audioOnly, facing });
    if (!m.ok) {
      setMediaError(m.message);
      return;
    }
    stream.current = m.stream;
    if (!m.video && !audioOnly) setAudioOnly(true);
    if (videoEl.current) {
      videoEl.current.srcObject = m.video ? m.stream : null;
      if (m.video) videoEl.current.play().catch(() => {});
    }
  }, [audioOnly, facing]);

  useEffect(() => {
    if (sim || localStorage.getItem(MEDIA_OK)) return setPermReady(true);
    const q = navigator.permissions?.query?.({ name: "microphone" as PermissionName });
    if (!q) return setPermReady(false);
    q.then((r) => setPermReady(r.state === "granted")).catch(() => setPermReady(false));
  }, [sim]);

  useEffect(() => {
    if (phase !== "setup" || !project || !permReady) return;
    openMedia().then(() => {
      if (stream.current) localStorage.setItem(MEDIA_OK, "1");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioOnly, facing, !!project, permReady]);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then(setHealth)
      .catch(() => {});
  }, []);

  useEffect(
    () => () => {
      stt.current?.stop();
      stopStream(stream.current);
      wakeLock.current?.release().catch(() => {});
    },
    [],
  );

  // ---- timer + drift + judge cadence ----
  useEffect(() => {
    if (phase !== "live") return;
    const t = setInterval(() => {
      const now = performance.now() - recStart.current;
      setElapsed(now);
      if (now >= MAX_MS) {
        stopRef.current?.();
        return;
      }
      const e = engine.current;
      if (!e) return;
      if (e.wantsJudge(Date.now())) e.runJudge(Date.now()).then(() => setBeatId(e.currentBeatId));
      if (project?.beats.length) setDrifting(now - (e.lastBeatMatchMs || 0) > DRIFT_MS && now > DRIFT_MS);
    }, 500);
    return () => clearInterval(t);
  }, [phase, project?.beats.length]);

  if (project === undefined) return <Spinner />;
  if (!project)
    return (
      <div className="p-6 text-center">
        Project not found. <Link href="/" className="underline">Home</Link>
      </div>
    );
  if (!project.items.length)
    return (
      <div className="space-y-4 p-6 text-center">
        <p>No checklist yet — add a brief first.</p>
        <Link href={`/p/${id}/brief`} className="inline-block rounded-xl bg-amber-400 px-4 py-2 font-semibold text-zinc-950">
          Add brief
        </Link>
      </div>
    );

  const start = async () => {
    if (!stream.current) await openMedia();
    const s = stream.current;
    if (!s) return;
    setSttError(null);
    setCoverage({});
    setPartial("");
    setLastFinal("");
    takeId.current = uuid();
    const e = new CoverageEngine({ items, beats: project.beats, confusions: project.confusions, judge: judgeFetch });
    e.onChange((c) => setCoverage(c));
    engine.current = e;
    setCoverage({ ...e.coverage });

    // recorders
    chunks.current = { main: [], audio: [] };
    const hasVideo = s.getVideoTracks().length > 0;
    try {
      const mime = pickMime(hasVideo);
      const main = new MediaRecorder(s, mime ? { mimeType: mime, videoBitsPerSecond: 1_500_000 } : undefined);
      main.ondataavailable = (ev) => ev.data.size && chunks.current.main.push(ev.data);
      recorders.current.main = main;
      if (hasVideo) {
        const amime = pickMime(false);
        const audio = new MediaRecorder(new MediaStream(s.getAudioTracks()), amime ? { mimeType: amime } : undefined);
        audio.ondataavailable = (ev) => ev.data.size && chunks.current.audio.push(ev.data);
        recorders.current.audio = audio;
      } else recorders.current.audio = undefined;
    } catch (err) {
      console.warn("MediaRecorder unavailable", err);
      recorders.current = {};
    }
    recStart.current = performance.now();
    recorders.current.main?.start(1000);
    recorders.current.audio?.start(1000);
    setPhase("live");
    setElapsed(0);
    try {
      wakeLock.current = await (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request("screen") ?? null;
    } catch {}

    // STT
    try {
      const sess = sim
        ? new SimSession(parentTake ? SIM_PICKUP : SIM_TAKE)
        : await createSttSession({ keyterms: keytermsFor(items), languageHint: "hi-en" });
      setProvider(sess.provider);
      sess.onPartial((seg) => setPartial(seg.text));
      sess.onFinal((seg) => {
        const off = sess.startedAt - recStart.current;
        const shifted: TranscriptSegment = {
          ...seg,
          startMs: seg.startMs + off,
          endMs: seg.endMs + off,
          words: seg.words?.map((w) => ({ ...w, startMs: w.startMs + off, endMs: w.endMs + off })),
        };
        e.addFinal(shifted);
        setPartial("");
        setLastFinal(seg.text);
        if (e.wantsJudge(Date.now(), 2500)) e.runJudge(Date.now()).then(() => setBeatId(e.currentBeatId));
      });
      sess.onLevel((l) => setLevel(l));
      sess.onError((m) => setSttError(m));
      await sess.start(s, { languageHint: "hi-en" });
      stt.current = sess;
    } catch (err) {
      setSttError(`${(err as Error).message}. Recording continues, but lines can't be ticked live.`);
    }
  };

  const stop = async () => {
    const e = engine.current;
    if (!e) return;
    setPhase("stopping");
    const durationMs = performance.now() - recStart.current;
    const stopRec = (r?: MediaRecorder) =>
      new Promise<void>((res) => {
        if (!r || r.state === "inactive") return res();
        r.onstop = () => res();
        r.stop();
      });
    const sess = stt.current;
    const offsetMs = sess ? Math.round(sess.startedAt - recStart.current) : 0;
    await Promise.all([stopRec(recorders.current.main), stopRec(recorders.current.audio), sess?.stop()]);
    stt.current = null;
    wakeLock.current?.release().catch(() => {});

    // show stop card immediately with live states, refine with final pass
    const tid = takeId.current;
    const idx = parentTake ? project.takes.filter((t) => t.parentTakeId === parentTake.id).length + 1 : project.takes.filter((t) => !t.parentTakeId).length + 1;
    const baseTake: Take = {
      id: tid,
      projectId: project.id,
      idx,
      parentTakeId: parentTake?.id ?? null,
      startedAt: new Date(Date.now() - durationMs).toISOString(),
      endedAt: new Date().toISOString(),
      durationMs: Math.round(durationMs),
      segments: e.segments,
      coverage: { ...e.coverage },
      hasVideo: !!recorders.current.main && (stream.current?.getVideoTracks().length ?? 0) > 0,
      hasAudio: !!recorders.current.main,
      sttProvider: sess?.provider ?? provider,
      offsetMs,
      beatEvents: e.beatEvents,
    };
    setSavedTake(baseTake);
    setPhase("done");
    setFinalChecking(true);

    // media → IndexedDB (local only)
    const mainBlob = chunks.current.main.length ? new Blob(chunks.current.main, { type: recorders.current.main?.mimeType || "video/webm" }) : null;
    const audioBlob = chunks.current.audio.length ? new Blob(chunks.current.audio, { type: recorders.current.audio?.mimeType || "audio/webm" }) : null;
    try {
      if (mainBlob) await putMedia(baseTake.hasVideo ? videoKey(tid) : audioKey(tid), mainBlob);
      if (audioBlob) await putMedia(audioKey(tid), audioBlob);
    } catch (err) {
      console.warn("IndexedDB save failed", err);
    }

    const fin = await runFinalPass(e);
    const cov = applyPlacement(project.items, { ...e.coverage });
    const integId = project.beats.find((b) => b.isIntegration)?.id;
    applyIntegrationPlacement(project.items, cov, e.beatEvents, integId);
    const take: Take = {
      ...baseTake,
      coverage: cov,
      segments: e.segments,
      brandSpan: parentTake ? null : brandSpanFor(e, baseTake.durationMs ?? 0, fin.brandSegment),
      finalPassDone: fin.ok,
    };
    setCoverage(cov);
    setSavedTake(take);
    setFinalChecking(false);
    update((p: Project) => ({ ...p, takes: [...p.takes.filter((t) => t.id !== take.id), take] }));
    if (vibeOn && missingAtStop(project.items, cov).missing.length) vibrate(200);
  };

  stopRef.current = () => {
    if (phase === "live") stop();
  };

  // ---------- render ----------
  const main = parentTake ?? savedTake;
  const isLive = phase === "live";
  const curBeatIdx = project.beats.findIndex((b) => b.id === beatId);
  const nextBeat = drifting
    ? project.beats.find((b, i) => i > curBeatIdx)
    : curBeatIdx >= 0
      ? project.beats[curBeatIdx + 1]
      : project.beats[0];
  const curBeat = curBeatIdx >= 0 ? project.beats[curBeatIdx] : null;
  const hitForbidden = forbiddenItems.filter((i) => coverage[i.id]?.status === "forbidden");

  return (
    <div className="fixed inset-0 flex flex-col bg-black text-white">
      {/* preview */}
      {!audioOnly ? (
        <video ref={videoEl} muted playsInline className={`absolute inset-0 h-full w-full object-cover ${facing === "user" ? "-scale-x-100" : ""}`} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-950">
          <div
            className="h-32 w-32 rounded-full bg-amber-400/20 transition-all"
            style={{ transform: `scale(${1 + Math.min(level * 3, 1.2)})` }}
          />
          <p className="absolute bottom-1/3 text-sm text-zinc-500">Audio-only mode</p>
        </div>
      )}

      {/* top HUD */}
      <div className="relative z-10 bg-gradient-to-b from-black/80 to-transparent px-2 pb-6 pt-2 safe-top">
        <div className="flex items-center justify-between px-1 pb-1.5 text-xs">
          <Link href={`/p/${id}/checklist`} className="text-zinc-300" onClick={() => stopStream(stream.current)}>
            ← {parentTake ? `Pickup for take ${parentTake.idx}` : "Checklist"}
          </Link>
          <span className={`font-mono ${isLive ? "text-red-400" : "text-zinc-400"}`}>
            {isLive && "● "}
            {fmtMs(elapsed)}
            {isLive && elapsed > MAX_MS - 30_000 && <span className="ml-1 text-amber-300">· auto-stop {fmtMs(MAX_MS - elapsed)}</span>}
          </span>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {hudItems.map((i) => {
            const st = coverage[i.id]?.status ?? "missing";
            return (
              <span
                key={`${i.id}-${st}`}
                className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] backdrop-blur ${STATUS_META[st].chip} ${st === "said" ? "pop" : ""} ${!i.required ? "opacity-70" : ""}`}
              >
                <b>{STATUS_META[st].icon}</b>
                <span className="truncate">{shortLabel(i)}</span>
              </span>
            );
          })}
          {hitForbidden.map((i) => (
            <span key={i.id} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[12px] ${STATUS_META.forbidden.chip}`}>
              <b>⚠</b> {shortLabel(i)}
            </span>
          ))}
        </div>
        {sttError && <p className="mt-2 rounded-lg bg-red-900/70 px-2 py-1 text-xs text-red-100">{sttError}</p>}
        {phase === "setup" && !sim && health && (!health.llm || health.stt === "webspeech") && (
          <p className="mt-2 rounded-lg bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-300">
            {health.stt === "webspeech" && "Using the browser's built-in speech recognition (less accurate for Hinglish). "}
            {!health.llm && "Meaning-based lines can't be checked right now — only codes, links and names will tick."}
          </p>
        )}
        {mediaError && (
          <div className="mt-2 space-y-2 rounded-lg bg-red-900/80 p-2 text-sm text-red-100">
            <p>{mediaError}</p>
            <button className="underline" onClick={openMedia}>
              Try again
            </button>
          </div>
        )}
      </div>

      <div className="flex-1" />

      {/* bottom: beat cue + transcript + controls */}
      <div className="relative z-10 space-y-2 bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 pt-8 safe-bottom">
        {isLive && !parentTake && project.beats.length > 0 && (
          <div className="flex items-center gap-2 text-sm">
            {drifting && <span className="rounded-full bg-amber-500/30 px-2 py-0.5 text-xs text-amber-100">drifting</span>}
            {curBeat && !drifting && <span className="text-zinc-400">{curBeat.title} →</span>}
            {nextBeat && (
              <span className="truncate text-zinc-100">
                <b>{nextBeat.title}:</b> {nextBeat.cue}
              </span>
            )}
          </div>
        )}
        {isLive && showWords && (
          <p className="line-clamp-2 min-h-10 text-sm text-zinc-300">
            <span>{lastFinal}</span> <span className="text-zinc-500">{partial}</span>
          </p>
        )}

        {phase === "setup" && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <button className="rounded-full bg-zinc-800/80 px-3 py-2" onClick={() => setAudioOnly((a) => !a)}>
              {audioOnly ? "🎥 Use camera" : "🎙 Audio only"}
            </button>
            {!audioOnly && (
              <button className="rounded-full bg-zinc-800/80 px-3 py-2" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}>
                ⟲ Flip
              </button>
            )}
            <label className="flex items-center gap-1 rounded-full bg-zinc-800/80 px-3 py-2">
              <input type="checkbox" checked={vibeOn} onChange={(e) => setVibeOn(e.target.checked)} /> Vibrate if missing
            </label>
          </div>
        )}
        {isLive && (
          <div className="flex justify-end">
            <button className="text-xs text-zinc-400" onClick={() => setShowWords((s) => !s)}>
              {showWords ? "Hide words" : "Show words"}
            </button>
          </div>
        )}

        <div className="flex items-center justify-center pb-2">
          {phase === "setup" && (
            <button
              onClick={start}
              disabled={!!mediaError && !stream.current}
              aria-label="Start recording"
              className="h-20 w-20 rounded-full border-4 border-white bg-red-600 shadow-lg active:scale-95 disabled:opacity-40"
            />
          )}
          {isLive && (
            <button onClick={stop} aria-label="Stop recording" className="flex h-20 w-20 items-center justify-center rounded-full border-4 border-white bg-transparent active:scale-95">
              <span className="h-8 w-8 rounded-md bg-red-600" />
            </button>
          )}
          {phase === "stopping" && <Spinner label="Saving…" />}
        </div>
        {phase === "setup" && (
          <p className="pb-1 text-center text-[11px] text-zinc-500">
            Video stays on this phone. Audio is sent for transcription. {parentTake ? "Say just the missing lines." : "Talk naturally — cues are silent."}
          </p>
        )}
      </div>

      {phase === "setup" && permReady === false && (
        <div className="absolute inset-0 z-20 flex items-end bg-black/80">
          <div className="w-full space-y-4 rounded-t-3xl border-t border-zinc-800 bg-zinc-950 p-5 safe-bottom">
            <p className="text-xl font-bold">Mic &amp; camera chahiye</p>
            <ul className="space-y-2 text-sm text-zinc-300">
              <li>🎙 <b>Mic</b> — so Sutradhar can hear you and tick off each paid line live. Audio is sent for transcription only.</li>
              <li>🎥 <b>Camera</b> — to record your video. The video stays on this phone; it is never uploaded.</li>
              <li>No camera? Use audio-only mode — ticking works the same.</li>
            </ul>
            <p className="text-xs text-zinc-500">Next, your browser will ask for permission. Tap <b>Allow</b>.</p>
            <div className="flex flex-col gap-2">
              <Button className="min-h-12" onClick={() => setPermReady(true)}>
                Allow mic &amp; camera
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  setAudioOnly(true);
                  setPermReady(true);
                }}
              >
                Mic only (audio mode)
              </Button>
            </div>
          </div>
        </div>
      )}

      {phase === "done" && savedTake && (
        <StopCard
          project={project}
          take={savedTake}
          parent={parentTake}
          checking={finalChecking}
          onPickup={() => {
            const parentId = parentTake?.id ?? savedTake.id;
            setPhase("setup");
            setSavedTake(null);
            router.replace(`/p/${id}/record?pickup=${parentId}${sim ? "&sim=1" : ""}`);
          }}
          onDoneAnyway={() => {
            const target = (main ?? savedTake).id;
            update((p) => ({ ...p, takes: p.takes.map((t) => (t.id === target ? { ...t, markedDoneAnyway: true } : t)) }));
            stopStream(stream.current);
            router.push(`/p/${id}/takes/${target}`);
          }}
          onOpenLog={() => {
            stopStream(stream.current);
            router.push(`/p/${id}/takes/${(parentTake ?? savedTake).id}`);
          }}
          onRetake={() => {
            setPhase("setup");
            setSavedTake(null);
            if (parentTake) router.replace(`/p/${id}/record`);
          }}
        />
      )}
    </div>
  );
}

function StopCard({
  project,
  take,
  parent,
  checking,
  onPickup,
  onDoneAnyway,
  onOpenLog,
  onRetake,
}: {
  project: Project;
  take: Take;
  parent?: Take;
  checking: boolean;
  onPickup: () => void;
  onDoneAnyway: () => void;
  onOpenLog: () => void;
  onRetake: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  // For a pickup, judge against the parent + all its pickups (including this one).
  const proj = project.takes.some((t) => t.id === take.id) ? project : { ...project, takes: [...project.takes, take] };
  const comb = combinedCoverage(proj, parent ?? take);
  const cov: Coverage = Object.fromEntries(Object.entries(comb));
  const { missing, forbidden } = missingAtStop(project.items, cov);
  const all = missing.length === 0;
  return (
    <div className="absolute inset-0 z-20 flex items-end bg-black/70 backdrop-blur-sm">
      <div className="w-full space-y-4 rounded-t-3xl border-t border-zinc-800 bg-zinc-950 p-5 safe-bottom">
        {all ? (
          <div className="space-y-1">
            <p className="text-2xl font-bold text-emerald-400">✓ All paid lines covered</p>
            <p className="text-sm text-zinc-400">Sab bol diya. {checking ? "Double-checking the full take…" : ""}</p>
          </div>
        ) : (
          <div className="space-y-2">
            <p className="text-2xl font-bold text-amber-300">
              {missing.length} {missing.length === 1 ? "line" : "lines"} missing
            </p>
            <ul className="space-y-1.5">
              {missing.map((i) => {
                const c = cov[i.id];
                return (
                  <li key={i.id} className="flex items-start gap-2">
                    <StatusIcon status={c?.status ?? "missing"} />
                    <div>
                      <p className="font-semibold">
                        {shortLabel(i)} <span className="text-sm font-normal text-zinc-400">{c?.status === "maybe" ? "— unclear" : "nahi bola"}</span>
                      </p>
                      {c?.reason && <p className="text-xs text-zinc-400">{c.reason}</p>}
                    </div>
                  </li>
                );
              })}
            </ul>
            {checking && <Spinner label="Double-checking the full take…" />}
          </div>
        )}
        {forbidden.length > 0 && (
          <div className="rounded-xl border border-red-500/60 bg-red-500/10 p-3 text-sm">
            <p className="font-semibold text-red-200">⚠ Never-say line spoken</p>
            {forbidden.map((i) => (
              <p key={i.id} className="text-red-100">
                {i.textRequired}: &ldquo;{cov[i.id]?.evidenceQuote}&rdquo;
              </p>
            ))}
            <p className="mt-1 text-xs text-red-200/80">Cut this part in the edit, or re-record.</p>
          </div>
        )}
        <div className="flex flex-col gap-2">
          {!all && (
            <Button onClick={onPickup} className="min-h-14 text-lg">
              🎙 Record a pickup
            </Button>
          )}
          {all ? (
            <Button onClick={onOpenLog} className="min-h-14 text-lg">
              Open take log →
            </Button>
          ) : confirm ? (
            <div className="space-y-2 rounded-xl border border-zinc-700 p-3">
              <p className="text-sm">Sure? The take log will show these lines as not said.</p>
              <div className="flex gap-2">
                <Button variant="danger" className="flex-1" onClick={onDoneAnyway}>
                  Yes, mark done
                </Button>
                <Button variant="ghost" onClick={() => setConfirm(false)}>
                  Cancel
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="secondary" onClick={() => setConfirm(true)}>
              Mark as done anyway
            </Button>
          )}
          <div className="flex justify-between text-sm">
            <button className="px-2 py-2 text-zinc-400" onClick={onRetake}>
              ↺ New take
            </button>
            {!all && (
              <button className="px-2 py-2 text-zinc-400" onClick={onOpenLog}>
                Take log →
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
