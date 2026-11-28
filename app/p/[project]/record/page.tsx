"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, shortLabel, Spinner, STATUS_META, StatusIcon } from "@/components/ui";
import { CoverageEngine, missingAtStop, type JudgeRequest } from "@/lib/match/engine";
import { createSttSession, keytermsFor, SimSession, SIM_PICKUP, SIM_SCRIPT_TAKE, SIM_TAKE, type SttSession } from "@/lib/stt/client";
import { fakeStream, getMedia, isExternalCamera, listDevices, pickMime, saveDevices, savedDevices, stopStream, vibrate, type DeviceChoice, type DeviceList } from "@/lib/media";
import { audioKey, putMedia, useProject, uuid, videoKey } from "@/lib/store/local";
import { applyIntegrationPlacement, applyPlacement, brandSpanFor, runFinalPass } from "@/lib/finalize";
import { combinedCoverage } from "@/lib/report";
import { fmtMs } from "@/lib/match/transcript";
import { SegmentTracker } from "@/lib/match/segments";
import type { Beat, Coverage, MustSayItem, Project, Take, TranscriptSegment } from "@/lib/types";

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
const nowMs = () => performance.now();
const OFF_SCRIPT_MS = 20_000; // improvising this long -> gentle "back to script" cue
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
  const debug = sim || search.get("debug") === "1";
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
  // camera/mic choice (laptop + webcam / capture card / virtual camera), remembered per browser
  const [devices, setDevices] = useState<DeviceChoice>({});
  const [deviceList, setDeviceList] = useState<DeviceList>({ cameras: [], mics: [] });
  const [showDevices, setShowDevices] = useState(false);
  const [mirrorPref, setMirrorPref] = useState<boolean | null>(null);
  const vibeRef = useRef(false);
  vibeRef.current = vibeOn;
  const [health, setHealth] = useState<{ llm: boolean; stt: string } | null>(null);
  // Explain mic/camera before the browser prompt (first visit only).
  const [permReady, setPermReady] = useState<boolean | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const keysRef = useRef<{ toggle: () => unknown; move: (d: number) => void } | null>(null);
  // script mode: live segment + "hearing it" preview on interim text
  const [segId, setSegId] = useState<string | null>(null);
  const [hearing, setHearing] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const tracker = useRef<SegmentTracker | null>(null);
  const lastOnScript = useRef(0);
  const tickDelays = useRef<number[]>([]);
  const [lastTick, setLastTick] = useState<{ ms: number; via: string } | null>(null);
  const [offScript, setOffScript] = useState(false);
  const segRef = useRef<string | null>(null);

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
  const scriptMode = !!project && project.mode === "script" && project.beats.length > 0 && !parentTake;
  const forbiddenItems = items.filter((i) => i.matchMode === "forbidden");

  // ---- camera preview ----
  const openMedia = useCallback(async () => {
    stopStream(stream.current);
    setMediaError(null);
    const m = sim
      ? { ok: true as const, stream: fakeStream(), video: !audioOnly }
      : await getMedia({ video: !audioOnly, facing, videoId: devices.videoId, audioId: devices.audioId });
    if (!m.ok) {
      setMediaError(m.message);
      return;
    }
    stream.current = m.stream;
    if (!m.video && !audioOnly) setAudioOnly(true);
    if (!sim) listDevices().then(setDeviceList).catch(() => {});
    if (videoEl.current) {
      videoEl.current.srcObject = m.video ? m.stream : null;
      if (m.video) videoEl.current.play().catch(() => {});
    }
  }, [audioOnly, facing, devices.videoId, devices.audioId]);

  useEffect(() => {
    if (sim || localStorage.getItem(MEDIA_OK)) return setPermReady(true);
    const q = navigator.permissions?.query?.({ name: "microphone" as PermissionName });
    if (!q) return setPermReady(false);
    q.then((r) => setPermReady(r.state === "granted")).catch(() => setPermReady(false));
  }, [sim]);

  useEffect(() => {
    setDevices(savedDevices());
  }, []);

  useEffect(() => {
    if (phase !== "setup" || !project || !permReady) return;
    openMedia().then(() => {
      if (stream.current) localStorage.setItem(MEDIA_OK, "1");
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioOnly, facing, !!project, permReady, devices.videoId, devices.audioId]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return;
      if (e.code === "Space" || e.key === "Enter") {
        e.preventDefault();
        keysRef.current?.toggle();
      } else if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === "ArrowDown") {
        e.preventDefault();
        keysRef.current?.move(1);
      } else if (e.key === "ArrowLeft" || e.key === "PageUp" || e.key === "ArrowUp") {
        e.preventDefault();
        keysRef.current?.move(-1);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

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
      if (e.wantsJudge(Date.now(), 2500)) e.runJudge(Date.now()).then(() => setBeatId(e.currentBeatId));
      if (project?.beats.length) setDrifting(now - (e.lastBeatMatchMs || 0) > DRIFT_MS && now > DRIFT_MS);
      if (tracker.current) {
        const off = performance.now() - lastOnScript.current > OFF_SCRIPT_MS && now > OFF_SCRIPT_MS;
        setOffScript((prev) => {
          if (off && !prev && vibeRef.current) vibrate(60);
          return off;
        });
      }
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

  /** Feed recent speech (finals + partial) to the segment tracker. */
  const track = (e: CoverageEngine, partialText: string) => {
    const t = tracker.current;
    if (!t) return;
    const words = e.wordList.slice(-30).map((w) => w.w);
    const pw = partialText.split(/\s+/).filter(Boolean);
    const st = t.update([...words, ...pw].join(" "), e.wordList.length + pw.length);
    if (st.onScript) lastOnScript.current = nowMs();
    if (st.currentId !== segRef.current) changeSeg(e, st.currentId);
  };

  const changeSeg = (e: CoverageEngine, next: string | null) => {
    const prev = segRef.current;
    if (!next || next === prev || !project) return;
    segRef.current = next;
    setSegId(next);
    if (vibeRef.current && project.beats.find((b) => b.id === next)?.isIntegration) vibrate([60, 80, 60]);
    const at = Math.round(performance.now() - recStart.current);
    e.beatEvents.push({ beatId: next, atMs: at });
    e.currentBeatId = next;
    e.lastBeatMatchMs = at;
    // moved forward past a segment with unsaid pointers → silent amber nudge
    const order = project.beats.map((b) => b.id);
    if (prev && order.indexOf(next) > order.indexOf(prev)) {
      const missed = items.filter((i) => i.segmentId === prev && i.required && i.matchMode !== "forbidden" && e.coverage[i.id]?.status !== "said");
      if (missed.length) {
        const title = project.beats.find((b) => b.id === prev)?.title ?? "Last segment";
        setToast(`You skipped ${missed.length === 1 ? "a point" : `${missed.length} points`} in ${title}: ${missed.map((m) => shortLabel(m)).join(", ")}`);
        setTimeout(() => setToast(null), 4000);
      }
    }
  };

  const jumpTo = (sid: string) => {
    const e = engine.current;
    if (!e || !tracker.current) return;
    tracker.current.hint(sid, e.wordList.length, true);
    changeSeg(e, sid);
  };

  const start = async () => {
    if (!stream.current) await openMedia();
    const s = stream.current;
    if (!s) return;
    setSttError(null);
    setCoverage({});
    setPartial("");
    setLastFinal("");
    takeId.current = uuid();
    const e = new CoverageEngine({ items, beats: project.beats, confusions: project.confusions, judge: judgeFetch, externalBeats: scriptMode });
    tracker.current = scriptMode ? new SegmentTracker(project.beats, items) : null;
    segRef.current = null;
    setSegId(null);
    lastOnScript.current = performance.now();
    setOffScript(false);
    setHearing(new Set());
    let prevSaid = new Set<string>();
    e.onChange((c) => {
      setCoverage(c);
      // latency: end of the spoken words → ✓ on screen (take time)
      const nowTake = nowMs() - recStart.current;
      for (const x of Object.values(c)) {
        if (x.status === "said" && !prevSaid.has(x.itemId) && x.endMs !== undefined && nowTake - x.endMs >= 0 && nowTake - x.endMs < 30_000) {
          tickDelays.current.push(Math.round(nowTake - x.endMs));
          setLastTick({ ms: Math.round(nowTake - x.endMs), via: x.source ?? "" });
        }
      }
      // a meaning-based pointer of a later segment was just covered → we're in that segment
      if (tracker.current) {
        for (const it of items) {
          if (c[it.id]?.status === "said" && !prevSaid.has(it.id) && it.segmentId && it.matchMode === "semantic") {
            tracker.current.hint(it.segmentId, e.wordList.length);
            if (tracker.current.currentId !== segRef.current) changeSeg(e, tracker.current.currentId);
          }
        }
        prevSaid = new Set(Object.values(c).filter((x) => x.status === "said").map((x) => x.itemId));
      } else prevSaid = new Set(Object.values(c).filter((x) => x.status === "said").map((x) => x.itemId));
    });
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
        ? new SimSession(parentTake ? SIM_PICKUP : scriptMode ? SIM_SCRIPT_TAKE : SIM_TAKE)
        : await createSttSession({ keyterms: keytermsFor(items), languageHint: "ta-en" });
      setProvider(sess.provider);
      sess.onPartial((seg) => {
        setPartial(seg.text);
        setHearing(e.peekPartial(seg.text));
        track(e, seg.text);
      });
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
        setHearing(new Set());
        setLastFinal(seg.text);
        track(e, "");
        if (e.wantsJudge(Date.now(), 2000)) e.runJudge(Date.now()).then(() => setBeatId(e.currentBeatId));
      });
      sess.onLevel((l) => setLevel(l));
      sess.onError((m) => setSttError(m));
      await sess.start(s, { languageHint: "ta-en" });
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

  keysRef.current = {
    toggle: () => (phase === "setup" ? start() : phase === "live" ? stop() : undefined),
    move: (d: number) => {
      if (phase !== "live" || !project.beats.length) return;
      const i = Math.max(0, project.beats.findIndex((b) => b.id === segRef.current));
      const n = Math.min(project.beats.length - 1, Math.max(0, (segRef.current ? i : -1) + d));
      jumpTo(project.beats[n].id);
    },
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
  const camLabel = deviceList.cameras.find((c) => c.deviceId === devices.videoId)?.label ?? "";
  // Mirror the preview for selfie cameras only; webcams/capture cards pointed at you from a tripod are not mirrored.
  const mirror = mirrorPref ?? (devices.videoId ? /integrated|facetime|built-in|front|user/i.test(camLabel) || !isExternalCamera(camLabel) : facing === "user");

  const hudBody = (size: "compact" | "panel") => (
    <>
      {scriptMode ? (
        <ScriptHud
          size={size}
          beats={project.beats}
          items={hudItems}
          coverage={coverage}
          hearing={hearing}
          segId={segId}
          live={isLive}
          offScript={isLive && offScript}
          onJump={jumpTo}
        />
      ) : (
        <div className="flex flex-wrap gap-1.5">
          {hudItems.map((i) => {
            const st = coverage[i.id]?.status ?? "missing";
            return (
              <span
                key={`${i.id}-${st}`}
                className={`inline-flex max-w-full items-center gap-1 rounded-full border px-2 py-0.5 backdrop-blur ${size === "panel" ? "text-lg" : "text-[12px]"} ${STATUS_META[st].chip} ${st === "said" ? "pop" : ""} ${!i.required ? "opacity-70" : ""}`}
              >
                <b>{STATUS_META[st].icon}</b>
                <span className="truncate">{shortLabel(i)}</span>
              </span>
            );
          })}
        </div>
      )}
      {hitForbidden.length > 0 && (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {hitForbidden.map((i) => (
            <span key={i.id} className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 ${size === "panel" ? "text-lg" : "text-[12px]"} ${STATUS_META.forbidden.chip}`}>
              <b>!</b> {shortLabel(i)}
            </span>
          ))}
        </div>
      )}
      {debug && isLive && lastTick && (
        <p className="mt-1 text-right font-mono text-[10px] text-zinc-400">
          tick +{(lastTick.ms / 1000).toFixed(1)}s ({lastTick.via}) · median +
          {(([...tickDelays.current].sort((a, b) => a - b)[Math.floor(tickDelays.current.length / 2)] ?? 0) / 1000).toFixed(1)}s
        </p>
      )}
      {toast && <p className={`mt-3 border-l-2 border-red-500 bg-black/60 py-1 pl-3 pr-2 text-zinc-200 ${size === "panel" ? "text-base" : "text-xs"}`}>{toast}</p>}
    </>
  );

  return (
    <div className="stage fixed inset-0 flex bg-black text-zinc-100">
      <div className="relative flex min-w-0 flex-1 flex-col">
      {/* viewfinder frame marks */}
      <div className="vf-corners pointer-events-none absolute inset-4 z-[5] lg:inset-8" aria-hidden />
      {/* preview */}
      {!audioOnly ? (
        <video ref={videoEl} muted playsInline className={`absolute inset-0 h-full w-full object-cover lg:object-contain ${mirror ? "-scale-x-100" : ""}`} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-950">
          <div
            className="h-28 w-28 rounded-full border-2 border-zinc-600 transition-transform"
            style={{ transform: `scale(${1 + Math.min(level * 3, 1.2)})` }}
          />
          <p className="absolute bottom-1/3 text-sm text-zinc-500">Recording sound only</p>
        </div>
      )}

      {/* top HUD */}
      <div className="relative z-10 bg-gradient-to-b from-black/70 to-transparent px-3 pb-6 pt-2 safe-top lg:px-10 lg:pt-6">
        <div className="flex items-center justify-between pb-2 text-sm">
          <Link href={`/p/${id}/${project.mode === "script" ? "script" : "checklist"}`} className="text-zinc-300 underline-offset-4 hover:underline" onClick={() => stopStream(stream.current)}>
            {parentTake ? `Pickup for take ${parentTake.idx}` : project.mode === "script" ? "Back to script" : "Back to checklist"}
          </Link>
          {/* tally light + timecode */}
          <span className="flex items-center gap-2 font-semibold tabular" style={{ fontStretch: "85%" }}>
            <span className={`rounded-sm px-1.5 py-0.5 text-xs ${isLive ? "bg-red-500 text-white" : "border border-zinc-600 text-zinc-400"}`}>
              {isLive ? "REC" : "STBY"}
            </span>
            <span className={isLive ? "text-zinc-100" : "text-zinc-400"}>{fmtMs(elapsed)}</span>
            {isLive && elapsed > MAX_MS - 30_000 && <span className="text-amber-300">stops at 5:00</span>}
          </span>
        </div>
        <div className="lg:hidden">{hudBody("compact")}</div>
        {sttError && <p className="mt-2 rounded-lg bg-red-900/70 px-2 py-1 text-xs text-red-100">{sttError}</p>}
        {phase === "setup" && !sim && health && (!health.llm || health.stt === "webspeech") && (
          <p className="mt-2 rounded-lg bg-zinc-900/80 px-2 py-1 text-[11px] text-zinc-300">
            {health.stt === "webspeech" && "Using the browser's built-in speech recognition (less accurate for Tamil-English). "}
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
        {isLive && !parentTake && !scriptMode && project.beats.length > 0 && (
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
          <p className="line-clamp-2 min-h-10 text-sm text-zinc-300 lg:mx-auto lg:max-w-3xl lg:text-center lg:text-base">
            <span>{lastFinal}</span> <span className="text-zinc-500">{partial}</span>
          </p>
        )}

        {phase === "setup" && (
          <div className="flex items-center justify-between gap-2 text-xs">
            <button className="rounded-full bg-zinc-800/80 px-3 py-2" onClick={() => setAudioOnly((a) => !a)}>
              {audioOnly ? "Use the camera" : "Sound only"}
            </button>
            {!audioOnly && (
              <button className="rounded-full bg-zinc-800/80 px-3 py-2 lg:hidden" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}>
                Switch camera
              </button>
            )}
            {!sim && (
              <button className="rounded-full bg-zinc-800/80 px-3 py-2" onClick={() => setShowDevices((x) => !x)}>
                Camera and mic
              </button>
            )}
            <label className="flex items-center gap-1 rounded-full bg-zinc-800/80 px-3 py-2">
              <input type="checkbox" checked={vibeOn} onChange={(e) => setVibeOn(e.target.checked)} /> Vibrate cues
            </label>
          </div>
        )}
        {phase === "setup" && showDevices && (
          <div className="mx-auto w-full max-w-xl space-y-2 rounded-2xl border border-zinc-700 bg-zinc-950/95 p-3 text-sm">
            <label className="block">
              <span className="text-xs text-zinc-400">Camera (webcam, capture card or virtual camera)</span>
              <select
                className="mt-1 min-h-10 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2"
                value={devices.videoId ?? ""}
                onChange={(e) => {
                  const d = { ...devices, videoId: e.target.value || undefined };
                  setDevices(d);
                  saveDevices(d);
                  setMirrorPref(null);
                }}
              >
                <option value="">Default camera</option>
                {deviceList.cameras.map((c, k) => (
                  <option key={c.deviceId} value={c.deviceId}>
                    {c.label || `Camera ${k + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs text-zinc-400">Microphone (lapel / USB mic recommended)</span>
              <select
                className="mt-1 min-h-10 w-full rounded-lg border border-zinc-700 bg-zinc-900 px-2"
                value={devices.audioId ?? ""}
                onChange={(e) => {
                  const d = { ...devices, audioId: e.target.value || undefined };
                  setDevices(d);
                  saveDevices(d);
                }}
              >
                <option value="">Default microphone</option>
                {deviceList.mics.map((m, k) => (
                  <option key={m.deviceId} value={m.deviceId}>
                    {m.label || `Microphone ${k + 1}`}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" checked={mirror} onChange={(e) => setMirrorPref(e.target.checked)} /> Mirror preview (the recording is never mirrored)
            </label>
            <p className="hidden text-xs text-zinc-500 lg:block">Keys: Space = start/stop · → / PageDown = next segment · ← / PageUp = previous (works with presentation clickers).</p>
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
            Video stays on this device. Audio is sent for transcription. {parentTake ? "Say just the missing lines." : "Talk naturally — cues are silent."}
          </p>
        )}
      </div>

      </div>

      {/* wide screens: big script panel beside the camera */}
      <aside className="hidden w-[min(42vw,600px)] shrink-0 flex-col overflow-y-auto bg-[#141414] p-6 lg:flex">
        {hudBody("panel")}
        {isLive && (lastFinal || partial) && (
          <p className="mt-auto pt-4 text-base text-zinc-400">
            <span>{lastFinal}</span> <span className="text-zinc-600">{partial}</span>
          </p>
        )}
        {phase === "setup" && <p className="mt-auto pt-4 text-sm text-zinc-500">Press Space to start. Arrow keys or a presentation clicker jump between segments.</p>}
      </aside>

      {phase === "setup" && permReady === false && (
        <div className="absolute inset-0 z-20 flex items-end bg-black/80 lg:items-center lg:justify-center">
          <div className="paper w-full space-y-4 rounded-t-lg bg-zinc-900 p-6 text-zinc-100 safe-bottom lg:max-w-lg lg:rounded-sm" style={{ borderTop: "3px solid var(--color-rule)" }}>
            <p className="text-xl font-bold">Mic &amp; camera needed</p>
            <ul className="space-y-2 text-sm text-zinc-300">
              <li><b>Microphone</b>, so OnCue can hear you and tick off each point as you say it. Only audio is sent, for transcription.</li>
              <li><b>Camera</b>: your webcam, capture card or phone camera. The video stays on this device and is never uploaded.</li>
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
  const { missing: unsorted, forbidden } = missingAtStop(project.items, cov);
  const order = project.beats.map((b) => b.id);
  const missing = [...unsorted].sort((a, b) => order.indexOf(a.segmentId ?? "") - order.indexOf(b.segmentId ?? ""));
  const segTitle = (i: MustSayItem) => (i.segmentId ? project.beats.find((b) => b.id === i.segmentId)?.title : undefined);
  const all = missing.length === 0;
  return (
    <div className="absolute inset-0 z-20 flex items-end bg-black/75 lg:items-center lg:justify-center">
      <div className="paper w-full space-y-4 rounded-t-lg bg-zinc-900 p-6 text-zinc-100 safe-bottom lg:max-w-xl lg:rounded-sm" style={{ borderTop: "3px solid var(--color-rule)" }}>
        {all ? (
          <div className="space-y-1">
            <p className="text-3xl font-bold tracking-tight" style={{ fontStretch: "85%" }}>
              <span className="text-emerald-400">✓</span> Every line covered
            </p>
            <p className="text-sm text-zinc-400">Everything said. {checking ? "Double-checking the full take…" : ""}</p>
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
                        {segTitle(i) && <span className="mr-1 text-xs font-normal text-zinc-400">{segTitle(i)} ·</span>}
                        {shortLabel(i)} <span className="text-sm font-normal text-zinc-400">{c?.status === "maybe" ? "— unclear" : "not said yet"}</span>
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
            <p className="font-semibold text-red-300">You said a line the brand ruled out</p>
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
              <span className="h-2.5 w-2.5 rounded-full bg-white" aria-hidden /> Record a pickup
            </Button>
          )}
          {all ? (
            <Button onClick={onOpenLog} className="min-h-14 text-lg">
              Open the take log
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
              Start a new take
            </button>
            {!all && (
              <button className="px-2 py-2 text-zinc-400" onClick={onOpenLog}>
                Open the take log
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Script mode HUD: segment strip + the current segment's pointers, big and glanceable. */
function ScriptHud({
  size = "compact",
  beats,
  items,
  coverage,
  hearing,
  segId,
  live,
  offScript,
  onJump,
}: {
  beats: Beat[];
  items: MustSayItem[];
  coverage: Coverage;
  hearing: Set<string>;
  segId: string | null;
  live: boolean;
  offScript: boolean;
  onJump: (id: string) => void;
  size?: "compact" | "panel";
}) {
  const P = size === "panel";
  const curIdx = Math.max(0, beats.findIndex((b) => b.id === segId));
  const cur = beats[curIdx];
  const next = beats[curIdx + 1];
  const segItems = (sid: string) => items.filter((i) => i.segmentId === sid);
  const loose = items.filter((i) => !i.segmentId || !beats.some((b) => b.id === i.segmentId));
  const segState = (sid: string, i: number) => {
    const req = segItems(sid).filter((x) => x.required);
    const done = req.filter((x) => coverage[x.id]?.status === "said").length;
    if (req.length && done === req.length) return "done";
    if (segId && i < curIdx && done < req.length) return "missed";
    return "open";
  };
  // ---- proactive cues ----
  const unsaid = (sid: string) => segItems(sid).filter((x) => x.required && coverage[x.id]?.status !== "said");
  const nextPointer = cur ? unsaid(cur.id)[0] : undefined;
  const brandIdx = beats.findIndex((b) => b.isIntegration);
  const brand = brandIdx >= 0 ? beats[brandIdx] : undefined;
  const brandLeft = brand ? unsaid(brand.id) : [];
  const list = (xs: MustSayItem[]) => xs.map((i) => shortLabel(i)).join(", ");
  let cue: { tone: "brand" | "warn" | "info"; text: string } | null = null;
  if (live && segId) {
    if (offScript && cur) {
      const back = nextPointer ? `: ${shortLabel(nextPointer)}` : next ? `, then ${next.title}` : "";
      cue = { tone: "info", text: `You're off script. Pick up with ${cur.title}${back}` };
    } else if (brand && cur?.id === brand.id && brandLeft.length) {
      cue = { tone: "brand", text: `Brand time. Still to say: ${list(brandLeft)}` };
    } else if (brand && curIdx === brandIdx - 1 && cur && !unsaid(cur.id).length) {
      cue = { tone: "brand", text: `Brand comes next: ${list(brandLeft)}` };
    } else if (brand && curIdx > brandIdx && brandLeft.length) {
      cue = { tone: "warn", text: `The brand part isn't finished. Still to say: ${list(brandLeft)}` };
    }
  }
  const pointerText = (i: MustSayItem) => (i.matchMode === "exact" ? i.textRequired : i.short && i.textRequired.length > 60 ? i.short : i.textRequired);

  return (
    <div className={`paper overflow-hidden rounded-sm bg-zinc-900 text-zinc-100 ${P ? "" : "shadow-lg"}`} style={{ borderTop: "3px solid var(--color-rule)" }}>
      {/* the order of the video: one tab per card */}
      <nav className={`flex gap-4 overflow-x-auto border-b border-zinc-800 ${P ? "px-6 pt-3" : "px-3 pt-2"}`} aria-label="Parts of your script">
        {beats.map((b, i) => {
          const st = segState(b.id, i);
          const active = b.id === cur?.id && !!(live || segId);
          return (
            <button
              key={b.id}
              onClick={() => onJump(b.id)}
              aria-current={active ? "step" : undefined}
              className={`-mb-px flex shrink-0 items-center gap-1.5 border-b-2 pb-2 ${P ? "text-[15px]" : "text-xs"} ${
                active ? "border-red-500 font-semibold text-zinc-100" : "border-transparent text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {st === "done" ? (
                <span className="font-bold text-emerald-400">✓</span>
              ) : st === "missed" ? (
                <span className="h-1.5 w-1.5 rounded-full bg-red-500" aria-label="points missed" />
              ) : (
                <span className="tabular text-zinc-500">{i + 1}</span>
              )}
              {b.title}
            </button>
          );
        })}
      </nav>

      {cur && (
        <div className={P ? "px-6 pb-6 pt-5" : "px-3 pb-3 pt-2"}>
          <div className="flex items-baseline justify-between gap-3">
            <p className={`font-bold leading-none tracking-tight ${P ? "text-5xl" : "text-2xl"}`} style={{ fontStretch: "82%" }}>
              {cur.title}
            </p>
            <p className={`shrink-0 text-zinc-500 tabular ${P ? "text-base" : "text-xs"}`}>
              {segId ? `${curIdx + 1} of ${beats.length}` : "Up first"}
            </p>
          </div>

          <ul className={`font-script ${P ? "mt-5 space-y-1 text-[1.7rem] leading-snug" : "mt-2 space-y-0.5 text-[15px] leading-snug"}`}>
            {segItems(cur.id).map((i) => {
              const st = coverage[i.id]?.status ?? "missing";
              const h = hearing.has(i.id) && st !== "said";
              const isNext = live && !!segId && nextPointer?.id === i.id && !h;
              return (
                <li key={`${i.id}-${st}`} className={`flex items-start border-l-[3px] ${P ? "gap-4 py-2 pl-3" : "gap-2 py-1 pl-2"} ${isNext ? "border-red-500" : "border-transparent"}`}>
                  <span className={P ? "pt-1.5" : "pt-0.5"}>
                    <StatusIcon status={st} className={`${st === "said" ? "pop" : ""} ${P ? "h-8 w-8 text-lg" : ""}`} />
                  </span>
                  <span
                    className={`${st === "said" ? "text-zinc-500" : h ? "highlight" : isNext ? "font-bold" : ""} ${i.matchMode === "exact" ? "font-bold" : ""} ${!i.required ? "text-zinc-500" : ""}`}
                  >
                    {pointerText(i)}
                  </span>
                </li>
              );
            })}
            {!segItems(cur.id).length && <li className="font-sans text-zinc-500">{cur.cue}</li>}
          </ul>

          {cue && (
            <p
              className={`${P ? "mt-5 text-xl" : "mt-2 text-sm"} font-medium ${
                cue.tone === "brand"
                  ? "bg-amber-400 px-3 py-2 text-zinc-100"
                  : cue.tone === "warn"
                    ? "border-l-[3px] border-red-500 py-1 pl-3 text-red-300"
                    : "border-l-[3px] border-emerald-400 py-1 pl-3 text-emerald-300"
              }`}
              role="status"
            >
              {cue.text}
            </p>
          )}
          {next && (
            <p className={`text-zinc-500 ${P ? "mt-5 text-lg" : "mt-2 truncate text-xs"}`}>
              Then {next.title}: {next.cue}
            </p>
          )}
        </div>
      )}
      {loose.length > 0 && (
        <div className={`flex flex-wrap gap-x-4 gap-y-1 border-t border-zinc-800 ${P ? "px-6 py-3 text-base" : "px-3 py-2 text-xs"}`}>
          {loose.map((i) => {
            const st = coverage[i.id]?.status ?? "missing";
            return (
              <span key={`${i.id}-${st}`} className="inline-flex items-center gap-1.5">
                <StatusIcon status={st} className="h-4 w-4 border text-[9px]" /> {shortLabel(i)}
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
