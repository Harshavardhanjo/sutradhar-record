"use client";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button, shortLabel, Spinner, STATUS_META, StatusIcon } from "@/components/ui";
import { CaptureClip } from "@/components/dev/CaptureClip";
import { OFF_SCRIPT_MS, PART_OFF_SCRIPT_MS, isOffScript, newlySaid, partOffScript } from "@/lib/offscript";
import { keepTake } from "@/lib/takes";
import { PartPrompter, PartRails, PrompterLine, SideRails, cueOf, inSayOrder, partStatus, pointerText } from "@/components/hud";
import { CoverageEngine, missingAtStop, type JudgeRequest } from "@/lib/match/engine";
import { createSttSession, keytermsFor, SimSession, SIM_PARTS, SIM_PICKUP, SIM_SCRIPT_TAKE, SIM_TAKE, SttPrewarm, type SttSession } from "@/lib/stt/client";
import { fakeStream, getMedia, isExternalCamera, listDevices, pickMime, saveDevices, savedDevices, stopStream, vibrate, type DeviceChoice, type DeviceList } from "@/lib/media";
import { audioKey, putMedia, useProject, uuid, videoKey } from "@/lib/store/local";
import { applyIntegrationPlacement, applyPlacement, brandSpanFor, markUnconfirmed, runFinalPass, withFinalTiming } from "@/lib/finalize";
import { combinedCoverage } from "@/lib/report";
import { fmtMs } from "@/lib/match/transcript";
import { SegmentTracker } from "@/lib/match/segments";
import { projectLang, sttHint } from "@/lib/match/lang";
import { FramingCoach, type FramingCue } from "@/lib/framing";
import { detectFace, loadFaceDetector } from "@/lib/faceDetect";
import { lightingCheck, measureLuma, MicMeter, soundCheck, type CheckRow } from "@/lib/shootcheck";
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
const nowMs = () => performance.now();
const MEDIA_OK = "sr:media-ok";
/** While on the setup screen: check the pre-connected STT socket this often; re-mint only if it died. */
const PREWARM_EVERY_MS = 50_000;
/** close the pre-connected socket after this long with no tap or key on the setup screen */
const PREWARM_IDLE_MS = 120_000;
/** A 5-minute take: ~56 MB of 1.5 Mbps video plus the audio copy. Warn below this much free space (M3). */
const LOW_STORAGE_BYTES = 100 * 1024 * 1024;
/** An IndexedDB write that fails on quota can abort without an error event; don't wait on it forever. */
const MEDIA_SAVE_TIMEOUT_MS = 30_000;

async function judgeFetch(req: JudgeRequest) {
  const ctrl = new AbortController();
  // Latency #3: a late live tick is worth little and the final pass catches the item anyway. The server
  // gives up at ~3.5 s with no retry (PR A); 4 s here covers that plus the network hop.
  const t = setTimeout(() => ctrl.abort(), 4000);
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
  const framingTest = search.get("framing") === "1"; // run the face detector even on the simulated camera
  const debug = sim || search.get("debug") === "1";
  const router = useRouter();
  const { project, update } = useProject(id);

  const [phase, setPhase] = useState<Phase>("setup");
  const [audioOnly, setAudioOnly] = useState(false);
  const [facing, setFacing] = useState<"user" | "environment">("user");
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [sttError, setSttError] = useState<string | null>(null);
  const [sttNotice, setSttNotice] = useState<string | null>(null);
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [freeBytes, setFreeBytes] = useState<number | null>(null);
  const [coverage, setCoverage] = useState<Coverage>({});
  const [partial, setPartial] = useState("");
  const [lastFinal, setLastFinal] = useState("");
  const [showWords, setShowWords] = useState(false); // the creator doesn't need to read back what they said
  // part-by-part shooting: which part this take is of (null = pick from the shot list); oneTake = whole video at once
  const [partId, setPartId] = useState<string | null>(search.get("part")); // ?part=s1 opens straight on that part
  const [oneTake, setOneTake] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  // the sound-only level ring is moved through a ref, not state: no re-render per 100 ms chunk (latency #9)
  const levelEl = useRef<HTMLDivElement>(null);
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
  // framing coach (on-device face detection): "move the phone to your left", "come a little closer"…
  const [framingOn, setFramingOn] = useState(true);
  const [framingCue, setFramingCue] = useState<FramingCue | null>(null);
  // before-you-start checks (all on the device): face seen, light on the face, room sound
  const [faceSeen, setFaceSeen] = useState<boolean | null>(null);
  const [light, setLight] = useState<CheckRow>({ status: "wait", text: "Checking the light on your face…" });
  const [sound, setSound] = useState<CheckRow>({ status: "wait", text: "Listening to the room…" });
  const [micAsleep, setMicAsleep] = useState(false);
  const [streamGen, setStreamGen] = useState(0);
  const meterRef = useRef<MicMeter | null>(null);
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
  const [provisional, setProvisional] = useState<Set<string>>(new Set());
  /** The AI's pick for the topic to cover next, from the live check (any order). */
  const [nextId, setNextId] = useState<string | null>(null);
  const lastPartialEnd = useRef<number | undefined>(undefined);
  const [toast, setToast] = useState<string | null>(null);
  const tracker = useRef<SegmentTracker | null>(null);
  const advancing = useRef(false);
  const lastOnScript = useRef(0);
  const tickDelays = useRef<{ itemId: string; ms: number; via: string }[]>([]);
  const [lastTick, setLastTick] = useState<{ ms: number; via: string } | null>(null);
  const [offScript, setOffScript] = useState(false);
  const segRef = useRef<string | null>(null);
  const phaseRef = useRef<Phase>("setup");
  phaseRef.current = phase;

  const videoEl = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const engine = useRef<CoverageEngine | null>(null);
  const stt = useRef<SttSession | null>(null);
  const recorders = useRef<{ main?: MediaRecorder; audio?: MediaRecorder }>({});
  const chunks = useRef<{ main: Blob[]; audio: Blob[] }>({ main: [], audio: [] });
  const recStart = useRef(0);
  const takeId = useRef<string>("");
  const wakeLock = useRef<{ release: () => Promise<void> } | null>(null);
  const prewarm = useRef<SttPrewarm | null>(null);
  /** opens once the first STT pre-connect attempt is done; MediaPipe loads after it (latency #5) */
  const [warmGate] = useState(() => {
    let open = () => {};
    const promise = new Promise<void>((r) => (open = r));
    return { promise, open };
  });
  const savingMedia = useRef(0);
  /** the full-take check is still running for the take just stopped */
  const finalPending = useRef(false);

  const parentTake = useMemo(() => (pickupOf && project ? project.takes.find((t) => t.id === pickupOf) : undefined), [pickupOf, project]);
  const canShootParts = !!project && project.mode === "script" && project.beats.length > 1 && !parentTake;
  const partMode = canShootParts && !!partId && !oneTake;

  // Items tracked in this recording: all spoken items, or (pickup) only those still missing.
  const items: MustSayItem[] = useMemo(() => {
    if (!project) return [];
    const spoken = project.items.filter((i) => !i.nonSpoken);
    if (partMode) return spoken.filter((i) => i.matchMode === "forbidden" || i.segmentId === partId);
    if (!parentTake) return spoken;
    const comb = combinedCoverage(project, parentTake);
    return spoken.filter((i) => i.matchMode !== "forbidden" ? i.required && comb[i.id]?.status !== "said" : true);
  }, [project, parentTake, partMode, partId]);

  const hudItems = items.filter((i) => i.matchMode !== "forbidden");
  // STT boosting uses every code/link/name in the project, not just this part's, so one pre-connected
  // socket serves any part (switching parts costs no extra token).
  // N3: words the creator taught with "I said it" (project confusions) are boosted too.
  const keyterms = useMemo(() => (project ? keytermsFor(project.items.filter((i) => !i.nonSpoken), project.confusions) : []), [project]);
  // N1: the project's language pack sets the speech-to-text hints and the matcher's words.
  const lang = projectLang(project);
  const LANG = sttHint(lang);
  const keytermKey = keyterms.join("\n");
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
    setStreamGen((g) => g + 1);
    if (!m.video && !audioOnly) setAudioOnly(true);
    if (!sim) listDevices().then(setDeviceList).catch(() => {});
    if (videoEl.current) {
      videoEl.current.srcObject = m.video ? m.stream : null;
      if (m.video) videoEl.current.play().catch(() => {});
    }
  }, [sim, audioOnly, facing, devices.videoId, devices.audioId]);

  useEffect(() => {
    if (sim || localStorage.getItem(MEDIA_OK)) return setPermReady(true);
    const q = navigator.permissions?.query?.({ name: "microphone" as PermissionName });
    if (!q) return setPermReady(false);
    q.then((r) => setPermReady(r.state === "granted")).catch(() => setPermReady(false));
  }, [sim]);

  useEffect(() => {
    if (phase !== "setup" || !stream.current) return;
    if (sim) {
      setSound({ status: "ok", text: "Simulated mic" });
      return;
    }
    const m = new MicMeter();
    if (!m.start(stream.current)) {
      setSound({ status: sim ? "ok" : "warn", text: sim ? "Simulated mic" : "No microphone found" });
      return;
    }
    meterRef.current = m;
    let n = 0;
    const iv = setInterval(() => {
      m.sample();
      if (++n % 5 === 0) {
        setSound(soundCheck(m.samples));
        setMicAsleep(!!m.suspended);
      }
    }, 100);
    return () => {
      clearInterval(iv);
      m.stop();
      meterRef.current = null;
    };
  }, [phase, streamGen, sim]);

  useEffect(() => {
    setDevices(savedDevices());
    setFramingOn(localStorage.getItem("sr:framing") !== "off");
  }, []);

  useEffect(() => {
    if (!framingOn || audioOnly || (sim && !framingTest) || phase === "done") {
      setFramingCue(null);
      return;
    }
    let stop = false;
    let raf = 0;
    let last = 0;
    // phone held in the hand vs laptop / tripod camera: changes how the advice is worded
    const handheld = !devices.videoId && navigator.maxTouchPoints > 0 && window.innerWidth < 1024;
    const coach = new FramingCoach(handheld ? "handheld" : "fixed");
    const lumaCanvas = document.createElement("canvas");
    let lastLight = 0;
    let lightCand = { text: "", since: 0 };
    // Latency #5: the 14.7 MB wasm compiles on the main thread, so let STT pre-connect first (or 4 s pass).
    // During the take, detection drops to 1 Hz: framing advice matters before you shoot, and the main thread
    // is needed for the socket, the matcher and the HUD.
    Promise.race([warmGate.promise, new Promise((r) => setTimeout(r, 4000))])
      .then(() => (stop ? null : loadFaceDetector()))
      .then((det) => {
      if (!det || stop) return;
      const tick = (t: number) => {
        if (stop) return;
        const v = videoEl.current;
        const every = phaseRef.current === "live" ? 1000 : 100;
        if (v && t - last >= every) {
          last = t;
          try {
            const { face, ok } = detectFace(det, v, t);
            if (ok) {
              setFaceSeen((prev) => (prev === !!face ? prev : !!face));
              // light on the face, twice a second, only while setting up; a new verdict must hold for ~1 s
              if (face && phaseRef.current === "setup" && t - lastLight >= 500) {
                lastLight = t;
                const row = lightingCheck(measureLuma(v, face, lumaCanvas));
                if (row.text !== lightCand.text) lightCand = { text: row.text, since: t };
                if (t - lightCand.since >= 1000 || row.status === "ok") setLight((prev) => (prev.text === row.text ? prev : row));
              }
              const cue = coach.update(face, t);
              setFramingCue((prev) => (prev?.issue === cue?.issue ? prev : cue));
            }
          } catch {
            /* a dropped frame is fine */
          }
        }
        raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
      });
    return () => {
      stop = true;
      cancelAnimationFrame(raf);
    };
  }, [framingOn, audioOnly, sim, framingTest, phase, devices.videoId, warmGate]);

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
    // Latency #6: boot the once-per-take functions while the creator sets up. Next answers OPTIONS itself for
    // a route handler that doesn't define it (docs: guides/backend-for-frontend.md), so this starts the
    // function without calling any provider, touching the rate limits, or logging a 405 in the console.
    for (const r of ["/api/stt-token", "/api/judge", "/api/final"]) fetch(r, { method: "OPTIONS", cache: "no-store" }).catch(() => {});
  }, []);

  // Latency #1: on the setup screen, mint the STT token and open the socket (kept alive), so Record streams
  // at once. Every 50 s, re-open (with a fresh token) only if the socket died; hidden tabs let it go.
  useEffect(() => {
    if (sim) return warmGate.open();
    if (phase !== "setup" || !permReady || !streamGen) return;
    let w = prewarm.current;
    if (!w || w.keyterms.join("\n") !== keytermKey || w.languageHint !== LANG) {
      w?.dispose();
      w = prewarm.current = new SttPrewarm(keyterms, LANG);
    }
    const warm = w;
    warm.prepare().finally(warmGate.open);
    // An untouched setup screen lets the socket go after PREWARM_IDLE_MS, so an abandoned tab doesn't hold a
    // Deepgram stream open. Any tap or key re-opens it; pressing Record waits for that open (claim()).
    let lastTouch = performance.now();
    const touch = () => {
      lastTouch = performance.now();
      void warm.prepare();
    };
    const iv = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (performance.now() - lastTouch > PREWARM_IDLE_MS) warm.idle();
      else void warm.prepare();
    }, PREWARM_EVERY_MS);
    const onVis = () => {
      if (document.visibilityState === "visible") touch();
    };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pointerdown", touch, { capture: true, passive: true });
    window.addEventListener("keydown", touch, { capture: true, passive: true });
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pointerdown", touch, { capture: true });
      window.removeEventListener("keydown", touch, { capture: true });
    };
    // keyterms is derived from keytermKey
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sim, phase, permReady, streamGen, keytermKey, LANG, warmGate]);

  // M3: a long take may not fit on a nearly full phone (or in incognito). Check before recording.
  useEffect(() => {
    if (phase !== "setup") return;
    navigator.storage
      ?.estimate?.()
      .then(({ quota, usage }) => setFreeBytes(quota !== undefined ? Math.max(0, quota - (usage ?? 0)) : null))
      .catch(() => {});
  }, [phase]);

  // L1: closing the tab mid-take (or while the video is still being saved) loses it, so ask first.
  useEffect(() => {
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      // also while the full-take check runs: the take is saved, but its lines only get their final ✓ then
      if (phaseRef.current !== "live" && phaseRef.current !== "stopping" && !savingMedia.current && !finalPending.current) return;
      ev.preventDefault();
      ev.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, []);

  useEffect(
    () => () => {
      stt.current?.stop();
      prewarm.current?.dispose();
      // L1: leaving mid-take also stops the recorders (they kept the camera and mic busy)
      for (const r of [recorders.current.main, recorders.current.audio])
        try {
          if (r && r.state !== "inactive") r.stop();
        } catch {}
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
      // off-script nudge: whole-video mode from the segment tracker; part mode (N5) from the last ✓ in this part
      const partLeft = partMode ? items.filter((i) => i.segmentId === partId && i.required && i.matchMode !== "forbidden" && e.coverage[i.id]?.status !== "said" && !e.provisional.has(i.id)).length : 0; // provisional ✓ counts, as on the prompter strip
      if (tracker.current || partMode) {
        const off = tracker.current
          ? isOffScript(now, performance.now() - lastOnScript.current, OFF_SCRIPT_MS)
          : partOffScript(now, lastOnScript.current - recStart.current, partLeft, PART_OFF_SCRIPT_MS);
        setOffScript((prev) => {
          if (off && !prev && vibeRef.current) vibrate(60);
          return off;
        });
      }
    }, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- items/partMode are fixed for the length of a take
  }, [phase, project?.beats.length, partMode]);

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
    if (st.currentId !== segRef.current) changeSeg(e, st.currentId, "auto");
  };

  const changeSeg = (e: CoverageEngine, next: string | null, via: "auto" | "complete" | "manual" | "hint" = "auto") => {
    const prev = segRef.current;
    if (!next || next === prev || !project) return;
    segRef.current = next;
    setSegId(next);
    if (vibeRef.current && project.beats.find((b) => b.id === next)?.isIntegration) vibrate([60, 80, 60]);
    const at = Math.round(performance.now() - recStart.current);
    e.beatEvents.push({ beatId: next, atMs: at, via });
    e.currentBeatId = next;
    e.lastBeatMatchMs = at;
    {
      // judge only what matters right now: this segment, the next one, and the brand segment
      const ids = project.beats.map((b) => b.id);
      const i = ids.indexOf(next);
      const brandId = project.beats.find((b) => b.isIntegration)?.id;
      e.focusIds = [next, ids[i + 1], brandId].filter((x): x is string => !!x);
    }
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
    changeSeg(e, sid, "manual");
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
    recStart.current = performance.now(); // provisional; reset when the recorder starts
    tickDelays.current = []; // per take (was carrying ticks over from earlier takes)
    setLastTick(null);
    const e = new CoverageEngine({ items, beats: project.beats, confusions: project.confusions, judge: judgeFetch, externalBeats: scriptMode, lang });
    tracker.current = scriptMode && !partMode ? new SegmentTracker(project.beats, items) : null;
    segRef.current = null;
    setSegId(null);
    lastOnScript.current = performance.now();
    setOffScript(false);
    setHearing(new Set());
    let prevSaid = new Set<string>();
    setNextId(null);
    e.onChange((confirmed, prov, next) => {
      setCoverage(confirmed);
      setProvisional(prov);
      setNextId(next);
      // what the creator sees: confirmed ticks + provisional ticks from in-progress speech
      const c: Coverage = { ...confirmed };
      for (const id of prov) c[id] = { ...(c[id] ?? { itemId: id }), itemId: id, status: "said", source: c[id]?.source ?? "provisional" };
      // latency: end of the spoken words → ✓ on screen (take time). Provisional ticks measured from the
      // end of the in-progress words they came from.
      const nowTake = nowMs() - recStart.current;
      for (const x of Object.values(c)) {
        if (x.status !== "said" || prevSaid.has(x.itemId)) continue;
        const end = prov.has(x.itemId) ? lastPartialEnd.current : x.endMs;
        if (end !== undefined && nowTake - end >= 0 && nowTake - end < 30_000) {
          const via = prov.has(x.itemId) ? "provisional" : (x.source ?? "");
          tickDelays.current.push({ itemId: x.itemId, ms: Math.round(nowTake - end), via });
          setLastTick({ ms: Math.round(nowTake - end), via });
        }
      }
      // a meaning-based pointer of a later segment was just covered → we're in that segment
      if (tracker.current) {
        for (const it of items) {
          if (c[it.id]?.status === "said" && !prevSaid.has(it.id) && it.segmentId && it.matchMode === "semantic") {
            tracker.current.hint(it.segmentId, e.wordList.length);
            if (tracker.current.currentId !== segRef.current) changeSeg(e, tracker.current.currentId, "hint");
          }
        }
        // every required point of the current segment said → move on to the next segment by itself
        const cur = segRef.current;
        const order = project.beats.map((b) => b.id);
        const nextId = cur ? order[order.indexOf(cur) + 1] : undefined;
        const req = items.filter((i) => i.segmentId === cur && i.required && i.matchMode !== "forbidden");
        // M7: move on only on CONFIRMED ticks (finished text). A provisional ✓ from interim text can still
        // vanish, and advancing on it would tell the creator a segment is done when it may not be.
        if (cur && nextId && req.length && req.every((i) => confirmed[i.id]?.status === "said") && !advancing.current) {
          advancing.current = true;
          setTimeout(() => {
            advancing.current = false;
            if (segRef.current !== cur || !tracker.current) return;
            tracker.current.hint(nextId, e.wordList.length, true);
            changeSeg(e, nextId, "complete");
          }, 900);
        }
        prevSaid = new Set(Object.values(c).filter((x) => x.status === "said").map((x) => x.itemId));
      } else {
        const saidNow = Object.values(c).filter((x) => x.status === "said").map((x) => x.itemId);
        // part mode: a new ✓ (confirmed or provisional) is progress, so the off-script clock restarts
        if (partMode && newlySaid(prevSaid, saidNow).length) {
          lastOnScript.current = nowMs();
          setOffScript(false);
        }
        prevSaid = new Set(saidNow);
      }
    });
    engine.current = e;
    setCoverage({ ...e.coverage });
    if (partMode && partId) {
      // one part per take: the segment is fixed, judge only this part
      segRef.current = partId;
      setSegId(partId);
      e.focusIds = [partId];
      e.currentBeatId = partId;
      e.beatEvents.push({ beatId: partId, atMs: 0, via: "manual" });
    } else if (tracker.current && project.beats[0]) {
      // start on the first segment straight away ("Now: Hook")
      tracker.current.hint(project.beats[0].id, 0);
      changeSeg(e, project.beats[0].id, "auto");
    }

    // STT first (latency #1): the mic → PCM worklet starts now and queues audio until the socket is open,
    // using the socket pre-connected on the setup screen when there is one. Nothing said after the tap is lost.
    const warm = prewarm.current;
    prewarm.current = null;
    setSttNotice(null);
    setSaveNote(null);
    const sess: SttSession = sim
      ? new SimSession(
          parentTake
            ? SIM_PICKUP
            : partMode && partId && SIM_PARTS[partId]
              ? SIM_PARTS[partId][Math.min(SIM_PARTS[partId].length - 1, project.takes.filter((t) => t.partId === partId).length)]
              : scriptMode
                ? SIM_SCRIPT_TAKE
                : SIM_TAKE,
        )
      : createSttSession({ keyterms, languageHint: LANG, warm: warm ?? undefined });
    sess.onPartial((seg) => {
      setPartial(seg.text);
      lastPartialEnd.current = seg.endMs + (sess.startedAt - recStart.current);
      setHearing(e.updatePartial(seg.text)); // clear matches tick right away (provisional)
      track(e, seg.text);
      if (e.partialWorthJudging()) e.requestJudge(Date.now()); // AI check on in-progress words too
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
      e.requestJudge(Date.now());
    });
    sess.onLevel((l) => {
      const el = levelEl.current;
      if (el) el.style.transform = `scale(${1 + Math.min(l * 3, 1.2)})`;
    });
    sess.onError((m) => setSttError(m));
    sess.onNotice((m) => setSttNotice(m));
    stt.current = sess;
    const sttStarted = sess
      .start(s, { languageHint: LANG })
      .then(() => setProvider(sess.provider))
      .catch((err) => setSttError(`${(err as Error).message}. Recording continues, but lines can't be ticked live.`));

    // recorders
    chunks.current = { main: [], audio: [] };
    const hasVideo = s.getVideoTracks().length > 0;
    try {
      const mime = pickMime(hasVideo);
      // 1080p takes (laptops, chosen webcams) get a higher bitrate so the saved take stays sharp
      const full = (s.getVideoTracks()[0]?.getSettings().height ?? 0) >= 1000;
      const main = new MediaRecorder(s, mime ? { mimeType: mime, videoBitsPerSecond: full ? 4_000_000 : 1_500_000 } : undefined);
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
    await sttStarted;
  };

  const stop = async () => {
    const e = engine.current;
    if (!e) return;
    setPhase("stopping");
    const stopAt = performance.now();
    const durationMs = stopAt - recStart.current;
    const stopRec = (r?: MediaRecorder) =>
      new Promise<void>((res) => {
        if (!r || r.state === "inactive") return res();
        r.onstop = () => res();
        r.stop();
      });
    const sess = stt.current;
    await Promise.all([stopRec(recorders.current.main), stopRec(recorders.current.audio), sess?.stop()]);
    // read after stop(): the provider can change mid-take (fallback), and t=0 is refined on the first chunk
    const offsetMs = sess ? Math.round(sess.startedAt - recStart.current) : 0;
    stt.current = null;
    wakeLock.current?.release().catch(() => {});

    // Latency #4 / L1: start the full-take check now, in parallel with saving the media, and save the take
    // right away with the live states. Both results patch the saved take when they land.
    // Save it as if the check fails (placement + markUnconfirmed applied), so a tab closed or killed before
    // the check lands can never leave a live-only brand ✓ saved. The check's result upgrades it below.
    const integId = project.beats.find((b) => b.isIntegration)?.id;
    const settle = (ok: boolean) => {
      const c = applyPlacement(project.items, { ...e.coverage });
      applyIntegrationPlacement(project.items, c, e.beatEvents, integId);
      // S2-3: no full-take check → brand lines ticked only live stay unconfirmed (?), not ✓
      if (!ok) markUnconfirmed(project.items, project.beats, c);
      return c;
    };
    const savedCoverage = settle(false);
    finalPending.current = true;
    const finP = runFinalPass(e, undefined, { stopAt, durationMs });
    const tid = takeId.current;
    const idx = parentTake
      ? project.takes.filter((t) => t.parentTakeId === parentTake.id).length + 1
      : partMode
        ? project.takes.filter((t) => t.partId === partId && !t.parentTakeId).length + 1
        : project.takes.filter((t) => !t.parentTakeId && !t.partId).length + 1;
    const hasVideo = !!recorders.current.main && (stream.current?.getVideoTracks().length ?? 0) > 0;
    const baseTake: Take = {
      id: tid,
      projectId: project.id,
      idx,
      parentTakeId: parentTake?.id ?? null,
      startedAt: new Date(Date.now() - durationMs).toISOString(),
      endedAt: new Date().toISOString(),
      durationMs: Math.round(durationMs),
      segments: e.segments,
      coverage: savedCoverage,
      hasVideo,
      hasAudio: !!recorders.current.main,
      sttProvider: sess?.provider ?? provider,
      offsetMs,
      beatEvents: e.beatEvents,
      timing: { ticks: [...tickDelays.current], judgeMs: [...e.judgeLatencies], judgeLog: [...e.judgeLog], judgeUsage: { ...e.judgeUsage } },
      partId: partMode && partId ? partId : undefined,
      finalPassDone: false,
    };
    const patch = (p: Partial<Take>) => {
      update((pr: Project) => ({ ...pr, takes: pr.takes.map((t) => (t.id === tid ? { ...t, ...p } : t)) }));
      setSavedTake((t) => (t && t.id === tid ? { ...t, ...p } : t));
    };
    // On screen, the live states with "Double-checking…" until the check lands; on disk, the cautious copy.
    setSavedTake({ ...baseTake, coverage: { ...e.coverage } });
    update((p: Project) => ({ ...p, takes: [...p.takes.filter((t) => t.id !== tid), baseTake] }));
    setPhase("done");
    setFinalChecking(true);

    // media → IndexedDB (local only). M3: on failure the take says it has no video/audio, and the creator is told.
    const mainBlob = chunks.current.main.length ? new Blob(chunks.current.main, { type: recorders.current.main?.mimeType || "video/webm" }) : null;
    const audioBlob = chunks.current.audio.length ? new Blob(chunks.current.audio, { type: recorders.current.audio?.mimeType || "audio/webm" }) : null;
    const save = (k: string, b: Blob) =>
      Promise.race([
        putMedia(k, b).then(() => true),
        new Promise<boolean>((r) => setTimeout(() => r(false), MEDIA_SAVE_TIMEOUT_MS)),
      ]).catch((err) => {
        console.warn("IndexedDB save failed", err);
        return false;
      });
    savingMedia.current++;
    const mediaP = (async () => {
      const mainOk = mainBlob ? await save(hasVideo ? videoKey(tid) : audioKey(tid), mainBlob) : false;
      const audioOk = audioBlob ? await save(audioKey(tid), audioBlob) : false;
      const videoSaved = hasVideo && mainOk;
      const audioSaved = audioOk || mainOk;
      if ((mainBlob && !mainOk) || (audioBlob && !audioOk)) {
        patch({ hasVideo: videoSaved, hasAudio: audioSaved });
        if (takeId.current === tid)
          setSaveNote(
            audioSaved
              ? "Couldn't save the video on this device (storage may be full). The audio, ticks and transcript are saved."
              : "Couldn't save the recording on this device (storage may be full). The ticks and transcript are saved, but there's nothing to play back.",
          );
      }
    })().finally(() => savingMedia.current--);

    const fin = await finP;
    let cov: ReturnType<typeof settle>;
    try {
      cov = settle(fin.ok);
      const update2: Partial<Take> = {
        coverage: cov,
        segments: e.segments,
        brandSpan: parentTake ? null : brandSpanFor(e, baseTake.durationMs ?? 0, fin.brandSegment),
        finalPassDone: fin.ok,
        timing: withFinalTiming(baseTake.timing, fin),
      };
      patch(update2);
      // part takes: keep the first complete take of a part automatically (the creator can change it). Decided on
      // the stored project, not the one captured at Stop: the creator may have kept another take of this part in
      // the take log while the check ran, and a part must never end up with two kept takes.
      const partDone = !!baseTake.partId && items.every((i) => !i.required || i.matchMode === "forbidden" || cov[i.id]?.status === "said");
      if (baseTake.partId && partDone) {
        let kept = false;
        update((pr: Project) => {
          if (pr.takes.some((t) => t.partId === baseTake.partId && !t.parentTakeId && t.keep)) return pr;
          kept = true;
          return keepTake(pr, tid);
        });
        if (kept) setSavedTake((t) => (t && t.id === tid ? { ...t, keep: true } : t));
      }
    } finally {
      finalPending.current = false;
    }
    if (takeId.current === tid) {
      setCoverage(cov);
      setFinalChecking(false);
    }
    if (vibeOn && missingAtStop(project.items, cov).missing.length) vibrate(200);
    await mediaP;
  };

  stopRef.current = () => {
    if (phase === "live") stop();
  };

  keysRef.current = {
    toggle: () => (phase === "setup" ? start() : phase === "live" ? stop() : undefined),
    move: (d: number) => {
      if (partMode && phase === "setup") {
        const i = project.beats.findIndex((b) => b.id === partId);
        const n = project.beats[Math.min(project.beats.length - 1, Math.max(0, i + d))];
        if (n) setPartId(n.id);
        return;
      }
      if (phase !== "live" || !project.beats.length || partMode) return;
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
  // on screen: confirmed + provisional (in-progress speech) ticks
  const liveCoverage: Coverage = { ...coverage };
  if (isLive) for (const pid of provisional) liveCoverage[pid] = { ...(coverage[pid] ?? { itemId: pid }), itemId: pid, status: "said" };
  const camLabel = deviceList.cameras.find((c) => c.deviceId === devices.videoId)?.label ?? "";
  // Mirror the preview for selfie cameras only; webcams/capture cards pointed at you from a tripod are not mirrored.
  const mirror = mirrorPref ?? (devices.videoId ? /integrated|facetime|built-in|front|user/i.test(camLabel) || !isExternalCamera(camLabel) : facing === "user");

  const hudBody = (size: "compact" | "panel") => (
    <>
      {(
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
          {(([...tickDelays.current.map((t) => t.ms)].sort((a, b) => a - b)[Math.floor(tickDelays.current.length / 2)] ?? 0) / 1000).toFixed(1)}s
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
        <video ref={videoEl} muted playsInline className={`absolute inset-0 h-full w-full object-cover ${mirror ? "-scale-x-100" : ""}`} />
      ) : (
        <div className="absolute inset-0 flex items-center justify-center bg-zinc-950">
          <div ref={levelEl} className="h-28 w-28 rounded-full border-2 border-zinc-600 transition-transform" />
          {phase !== "setup" && <p className="absolute bottom-1/3 text-sm text-zinc-500">Recording sound only</p>}
        </div>
      )}

      {/* top HUD */}
      <div className="relative z-10 bg-gradient-to-b from-black/85 via-black/55 to-transparent px-3 pb-10 pt-2 safe-top lg:px-10 lg:pt-4">
        <div className="flex items-center justify-between pb-2 text-sm">
          <Link href={`/p/${id}/${project.mode === "script" ? "script" : "checklist"}`} className="text-zinc-300 underline-offset-4 hover:underline" onClick={() => stopStream(stream.current)}>
            {parentTake ? `Pickup for take ${parentTake.idx}` : project.mode === "script" ? "Back to script" : "Back to checklist"}
          </Link>
          {canShootParts && phase === "setup" && (partId || oneTake) && (
            <button
              className="rounded-full bg-white/10 px-3 py-1 text-zinc-200 hover:bg-white/20"
              onClick={() => {
                setPartId(null);
                setOneTake(false);
              }}
            >
              Shot list
            </button>
          )}
          {/* tally light + timecode */}
          <span className="flex items-center gap-2 font-semibold tabular" style={{ fontStretch: "85%" }}>
            <span className={`rounded-sm px-1.5 py-0.5 text-xs ${isLive ? "bg-red-500 text-white" : "border border-zinc-600 text-zinc-400"}`}>
              {isLive ? "REC" : "STBY"}
            </span>
            <span className={isLive ? "text-zinc-100" : "text-zinc-400"}>{fmtMs(elapsed)}</span>
            {isLive && elapsed > MAX_MS - 30_000 && <span className="text-amber-300">stops at 5:00</span>}
          </span>
        </div>
        {partMode && partId ? (
          phase !== "setup" && phase !== "done" && <PartPrompter beats={project.beats} items={hudItems} coverage={liveCoverage} hearing={hearing} provisional={provisional} partId={partId} live={isLive} elapsedMs={elapsed} offScript={isLive && offScript} nextId={nextId} />
        ) : scriptMode && (!canShootParts || oneTake) ? (
          <PrompterLine beats={project.beats} items={hudItems} coverage={liveCoverage} hearing={hearing} provisional={provisional} segId={segId} live={isLive} offScript={isLive && offScript} nextId={nextId} />
        ) : (
          hudBody("compact")
        )}
        {scriptMode && toast && <p className="mx-auto mt-2 max-w-3xl text-center text-base text-red-300 lg:text-lg">{toast}</p>}
        {scriptMode && hitForbidden.length > 0 && (
          <p className="mx-auto mt-2 max-w-3xl text-center text-base font-semibold text-red-300 lg:text-lg">
            You said a line the brand ruled out: {hitForbidden.map((i) => shortLabel(i)).join(", ")}
          </p>
        )}
        {sttError && <p className="mt-2 rounded-lg bg-red-900/70 px-2 py-1 text-xs text-red-100">{sttError}</p>}
        {sttNotice && !sttError && isLive && <p className="mt-2 rounded-lg bg-zinc-900/80 px-2 py-1 text-xs text-zinc-200" role="status">{sttNotice}</p>}
        {isLive && (engine.current?.judgeFailures ?? 0) >= 2 && (
          <p className="mx-auto mt-2 max-w-xl rounded-lg bg-amber-400/90 px-3 py-1.5 text-center text-sm font-semibold text-zinc-950">
            The AI check is offline right now. Codes, links, names and close matches still tick; points said in very different words may not.
          </p>
        )}
        {phase === "setup" && !sim && health && (!health.llm || health.stt === "webspeech") && (
          <p className="mt-2 rounded-lg bg-zinc-900/80 px-2 py-1 text-xs text-zinc-300">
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
      <div className="relative z-10 max-h-[78dvh] space-y-2 overflow-y-auto bg-gradient-to-t from-black/90 via-black/60 to-transparent px-3 pt-8 safe-bottom">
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

        {isLive && (
          <div className="flex justify-end">
            <button className="text-xs text-zinc-400" onClick={() => setShowWords((s) => !s)}>
              {showWords ? "Hide what it hears" : "Show what it hears"}
            </button>
          </div>
        )}

        {phase === "setup" && permReady !== false && !(canShootParts && !partId && !oneTake) && !mediaError && (
          <PreShootCheck
            project={project}
            partId={partMode ? partId : null}
            framing={
              audioOnly
                ? { status: "ok", text: "Sound only" }
                : sim && !framingTest
                  ? { status: "ok", text: "Simulated camera" }
                  : !framingOn
                    ? { status: "ok", text: "Framing tips are off" }
                    : framingCue
                      ? { status: "warn", text: framingCue.text }
                      : faceSeen
                        ? { status: "ok", text: "You're well framed" }
                        : { status: "wait", text: "Looking for your face…" }
            }
            light={audioOnly ? { status: "ok", text: "Sound only" } : sim && !framingTest ? { status: "ok", text: "Simulated camera" } : light}
            sound={sound}
            micAsleep={micAsleep}
            onWakeMic={() => meterRef.current?.resume()?.then(() => setMicAsleep(false))}
            storageNote={
              freeBytes !== null && freeBytes < LOW_STORAGE_BYTES
                ? `Only about ${Math.round(freeBytes / (1024 * 1024))} MB free on this device. A 5-minute take needs about 60 MB, so a long take may not save. Free up space, keep the take short, or use Sound only.`
                : undefined
            }
          />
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
          <p className="pb-1 text-center text-xs text-zinc-400">
            Video stays on this device. Your voice goes to Deepgram to be transcribed; the brief and transcript are saved on our server and checked by AI (Anthropic&apos;s Claude). {parentTake ? "Say just the missing lines." : "Talk naturally — cues are silent."}
          </p>
        )}
        {phase === "setup" && (
          <div className="flex flex-wrap items-center justify-center gap-2 pb-1 text-xs">
            <button className="min-h-11 rounded-full bg-zinc-800/80 px-4 py-2 hover:bg-zinc-700/80" onClick={() => setAudioOnly((a) => !a)}>
              {audioOnly ? "Use the camera" : "Sound only"}
            </button>
            {!audioOnly && (
              <button className="min-h-11 rounded-full bg-zinc-800/80 px-4 py-2 hover:bg-zinc-700/80 lg:hidden" onClick={() => setFacing((f) => (f === "user" ? "environment" : "user"))}>
                Switch camera
              </button>
            )}
            {!sim && (
              <button className="min-h-11 rounded-full bg-zinc-800/80 px-4 py-2 hover:bg-zinc-700/80" onClick={() => setShowDevices((x) => !x)}>
                Camera and mic
              </button>
            )}
            <label className="flex min-h-11 items-center gap-2 rounded-full bg-zinc-800/80 px-4 py-2">
              <input type="checkbox" checked={vibeOn} onChange={(e) => setVibeOn(e.target.checked)} /> Vibrate cues
            </label>
            <label className="flex min-h-11 items-center gap-2 rounded-full bg-zinc-800/80 px-4 py-2">
              <input
                type="checkbox"
                checked={framingOn}
                onChange={(e) => {
                  setFramingOn(e.target.checked);
                  localStorage.setItem("sr:framing", e.target.checked ? "on" : "off");
                }}
              />{" "}
              Framing tips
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
      </div>


      {framingCue && phase !== "setup" && (
        <div className="pointer-events-none absolute inset-x-0 top-[34%] z-10 flex justify-center px-4" role="status" aria-live="polite">
          <p className="flex items-center gap-3 rounded-sm bg-black/70 px-4 py-2 text-lg font-semibold text-white backdrop-blur-sm lg:text-2xl">
            {framingCue.arrow && (
              <span className="text-amber-300" aria-hidden>
                {{ up: "↑", down: "↓", left: "←", right: "→", in: "+", out: "−" }[framingCue.arrow]}
              </span>
            )}
            {framingCue.text}
          </p>
        </div>
      )}

      {/* wide screens: parts of the video on the left edge, this part's points on the right edge */}
      {partMode && partId ? (
        phase !== "done" && (
        <PartRails
          beats={project.beats}
          items={hudItems}
          coverage={liveCoverage}
          hearing={hearing}
          provisional={provisional}
          partId={partId}
          live={isLive}
          elapsedMs={elapsed}
          nextId={nextId}
          status={partStatus(project.beats, project.takes)}
          onPick={phase === "setup" ? setPartId : undefined}
          liveList={false}
        />
        )
      ) : (
        scriptMode && (!canShootParts || oneTake) && <SideRails beats={project.beats} items={hudItems} coverage={liveCoverage} hearing={hearing} provisional={provisional} segId={segId} live={isLive} onJump={jumpTo} />
      )}

      {canShootParts && !partId && !oneTake && phase === "setup" && permReady !== false && (
        <ShotList
          onReport={() => {
            stopStream(stream.current);
            router.push(`/p/${id}/report`);
          }}
          project={project}
          onPick={setPartId}
          onOneTake={() => setOneTake(true)}
          onOpenLog={(tid) => {
            stopStream(stream.current);
            router.push(`/p/${id}/takes/${tid}`);
          }}
        />
      )}
      </div>

      {phase === "setup" && permReady === false && (
        <div className="absolute inset-0 z-20 flex items-end bg-black/80 lg:items-center lg:justify-center">
          <div className="paper w-full space-y-4 rounded-t-lg bg-zinc-900 p-6 text-zinc-100 safe-bottom lg:max-w-lg lg:rounded-sm" style={{ borderTop: "3px solid var(--color-rule)" }}>
            <p className="text-xl font-bold">Mic &amp; camera needed</p>
            <ul className="space-y-2 text-sm text-zinc-300">
              <li><b>Microphone</b>, so OnCue can hear you and tick off each point as you say it. Your voice goes to a speech-to-text service (Deepgram) to be transcribed. Your brief and transcript are saved on our server and checked by AI (Anthropic&apos;s Claude), unless you keep the project on this device only.</li>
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

      {process.env.NODE_ENV !== "production" && phase === "done" && savedTake && <CaptureClip project={project} take={savedTake} items={items} language={LANG} />}
      {phase === "done" && savedTake && partMode && partId && (
        <PartVerdict
          project={project}
          take={savedTake}
          items={hudItems}
          checking={finalChecking}
          saveNote={saveNote}
          onNext={(nid) => {
            setSavedTake(null);
            setPartId(nid);
            setPhase("setup");
          }}
          onRetake={() => {
            setSavedTake(null);
            setPhase("setup");
          }}
          onKeep={() => {
            const t = savedTake;
            update((p) => ({ ...p, takes: p.takes.map((x) => (x.partId === t.partId ? { ...x, keep: x.id === t.id } : x)) }));
            setSavedTake({ ...t, keep: true });
          }}
          onReport={() => {
            stopStream(stream.current);
            router.push(`/p/${id}/report`);
          }}
          onShotList={() => {
            setSavedTake(null);
            setPartId(null);
            setPhase("setup");
          }}
          onOpenLog={() => {
            stopStream(stream.current);
            router.push(`/p/${id}/takes/${savedTake.id}`);
          }}
        />
      )}
      {phase === "done" && savedTake && !partMode && (
        <StopCard
          project={project}
          take={savedTake}
          parent={parentTake}
          checking={finalChecking}
          saveNote={saveNote}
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
  saveNote,
  onPickup,
  onDoneAnyway,
  onOpenLog,
  onRetake,
}: {
  project: Project;
  take: Take;
  parent?: Take;
  checking: boolean;
  saveNote: string | null;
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
        {saveNote && <p className="rounded-lg bg-red-900/70 px-3 py-2 text-sm text-red-100">{saveNote}</p>}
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

/** The shot list: shoot one part at a time, or the whole video in one take. */
function ShotList({
  project,
  onPick,
  onOneTake,
  onOpenLog,
  onReport,
}: {
  project: Project;
  onPick: (id: string) => void;
  onOneTake: () => void;
  onOpenLog: (takeId: string) => void;
  onReport: () => void;
}) {
  const st = partStatus(project.beats, project.takes);
  const nextUp = project.beats.find((b) => !st[b.id]?.kept)?.id;
  const allDone = !nextUp;
  const kept = (pid: string) => project.takes.find((t) => t.partId === pid && t.keep);
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/70 p-4">
      <div className="glass w-full max-w-2xl rounded-2xl p-5 lg:p-6">
        <p className="font-mono text-xs uppercase tracking-widest text-zinc-400">Shot list</p>
        <h2 className="mt-1 text-2xl font-semibold tracking-tight">{allDone ? "Every part is in the can" : "Shoot one part at a time"}</h2>
        <p className="mt-1 text-sm text-zinc-400">
          {allDone ? "Each part has a take with every point said. Open a take log, or reshoot any part." : "Pick a part. The prompter shows only that part: how to open it, then each point as a short cue."}
        </p>
        <ol className="mt-4 divide-y divide-white/10 overflow-hidden rounded-xl border border-white/10">
          {project.beats.map((b, i) => {
            const s = st[b.id] ?? { takes: 0 };
            const k = kept(b.id);
            const pts = project.items.filter((x) => x.segmentId === b.id && !x.nonSpoken && x.matchMode !== "forbidden").length;
            return (
              <li key={b.id} className={`flex items-center gap-3 px-4 py-3 ${b.id === nextUp ? "bg-white/[.06]" : ""}`}>
                <span className="w-6 shrink-0 text-center font-mono text-sm">{s.kept ? <span className="text-emerald-400">✓</span> : <span className="text-zinc-500">{i + 1}</span>}</span>
                <span className="min-w-0 flex-1">
                  <span className={`block font-semibold ${b.isIntegration ? "text-amber-200" : "text-white"}`}>{b.title}</span>
                  <span className="block truncate text-sm text-zinc-400">
                    {s.kept && k ? `${k.preShot ? "Already shot (sample take)" : `Kept take ${k.idx}`} · ${fmtMs(k.durationMs ?? 0)}` : s.takes ? `${s.takes} ${s.takes === 1 ? "take" : "takes"}, none complete yet` : `${pts} ${pts === 1 ? "point" : "points"}${b.targetSec ? ` · ~${b.targetSec}s` : ""}${b.opener ? ` · \u201c${b.opener}\u201d` : ""}`}
                  </span>
                </span>
                {k && (
                  <button className="shrink-0 text-sm text-zinc-400 underline-offset-4 hover:text-white hover:underline" onClick={() => onOpenLog(k.id)}>
                    Log
                  </button>
                )}
                <button
                  onClick={() => onPick(b.id)}
                  className={`shrink-0 rounded-xl px-3 py-2 text-sm font-semibold ${b.id === nextUp ? "bg-red-500 text-white hover:bg-red-600" : "border border-white/15 text-zinc-200 hover:border-white/30"}`}
                >
                  {s.kept ? "Reshoot" : s.takes ? "Try again" : "Shoot"}
                </button>
              </li>
            );
          })}
        </ol>
        {project.takes.some((t) => t.partId) && (
          <button onClick={onReport} className={`nb-btn mt-4 flex min-h-12 w-full items-center justify-center gap-2 text-zinc-950 ${allDone ? "cta-pulse bg-[var(--color-pop)]" : "bg-zinc-100"}`}>
            {allDone ? "See how your shoot went \u2192" : "See your shoot report so far \u2192"}
          </button>
        )}
        <button onClick={onOneTake} className="mt-3 text-sm text-zinc-400 underline underline-offset-4 hover:text-white">
          Or record the whole video in one take
        </button>
      </div>
    </div>
  );
}

/** After a part take: did it cover the part? Then: next part, retake, or keep it anyway. */
function PartVerdict({
  project,
  take,
  items,
  checking,
  saveNote,
  onNext,
  onRetake,
  onKeep,
  onShotList,
  onOpenLog,
  onReport,
}: {
  project: Project;
  take: Take;
  items: MustSayItem[];
  checking: boolean;
  saveNote: string | null;
  onNext: (id: string) => void;
  onRetake: () => void;
  onKeep: () => void;
  onShotList: () => void;
  onReport: () => void;
  onOpenLog: () => void;
}) {
  const part = project.beats.find((b) => b.id === take.partId);
  const missing = items.filter((i) => i.required && i.matchMode !== "forbidden" && take.coverage[i.id]?.status !== "said");
  const forbidden = items.filter((i) => i.matchMode === "forbidden" && take.coverage[i.id]?.status === "forbidden");
  const said = items.filter((i) => i.matchMode !== "forbidden").length - missing.length;
  const st = partStatus(project.beats, [...project.takes.filter((t) => t.id !== take.id), take]);
  // the next part still to shoot: after this one first, then any earlier one that was skipped
  const at = project.beats.findIndex((b) => b.id === take.partId);
  const next = [...project.beats.slice(at + 1), ...project.beats.slice(0, Math.max(0, at))].find((b) => !st[b.id]?.kept) ?? null;
  const ok = missing.length === 0 && forbidden.length === 0;
  const long = part?.targetSec && (take.durationMs ?? 0) > part.targetSec * 1000 * 1.25;
  const partIdx = project.beats.findIndex((b) => b.id === take.partId);
  const spoken = items.filter((i) => i.matchMode !== "forbidden");
  const coveredItems = spoken.filter((i) => !missing.includes(i));
  const secondary = "min-h-11 rounded-xl border border-white/15 bg-white/5 px-3 text-sm font-medium text-zinc-200 hover:bg-white/10";
  return (
    <div className="absolute inset-0 z-20 flex items-end bg-black/75 backdrop-blur-[2px] lg:items-center lg:justify-center">
      <div className="glass w-full space-y-5 rounded-t-3xl p-6 safe-bottom lg:max-w-xl lg:rounded-3xl lg:p-7" role="dialog" aria-label={`How ${part?.title ?? "the take"} went`}>
        <header className="flex items-center gap-3">
          <span className="shrink-0 rounded-full bg-white/10 px-2.5 py-0.5 text-xs font-semibold tabular text-zinc-300">
            Part {partIdx + 1} of {project.beats.length}
          </span>
          <h2 className="min-w-0 flex-1 truncate text-lg font-semibold text-white">{part?.title}</h2>
          <span className={`shrink-0 text-sm tabular ${long ? "text-amber-300" : "text-zinc-400"}`}>
            Take {take.idx} · {fmtMs(take.durationMs ?? 0)}
            {long ? ` · ${Math.round((take.durationMs ?? 0) / 1000 - (part?.targetSec ?? 0))}s over` : ""}
          </span>
        </header>

        <div className="flex items-center gap-4">
          <span
            className={`grid h-14 w-14 shrink-0 place-items-center rounded-full text-2xl font-bold ${ok ? "bg-emerald-400 text-zinc-950" : "bg-amber-400 text-zinc-950"}`}
            aria-hidden
          >
            {ok ? "✓" : "!"}
          </span>
          <div>
            <p className="text-2xl font-semibold tracking-tight text-white lg:text-3xl">
              {ok
                ? said === 1
                  ? "The topic is covered"
                  : `All ${said} topics covered`
                : missing.length
                  ? `${missing.length} ${missing.length === 1 ? "topic" : "topics"} missing`
                  : "A ruled-out line was said"}
            </p>
            <p className="text-sm text-zinc-400">{ok ? "Nothing to fix. On to the next part." : "Fix it now, while the camera is still set up."}</p>
          </div>
        </div>

        <ul className="space-y-2 rounded-2xl bg-black/30 p-3">
          {missing.map((i) => {
            const c = take.coverage[i.id];
            return (
              <li key={i.id} className="flex items-start gap-3">
                <StatusIcon status={c?.status ?? "missing"} />
                <span className="min-w-0">
                  <span className="block font-semibold text-white">{cueOf(i)}</span>
                  <span className="block text-sm text-zinc-400">
                    {c?.status === "maybe" && c.heard ? `Heard “${c.heard}”` : pointerText(i)}
                    {!/^sd+-/.test(i.id) && i.matchMode === "exact" ? " · brand line, must be exact" : ""}
                  </span>
                </span>
              </li>
            );
          })}
          {forbidden.map((i) => (
            <li key={i.id} className="flex items-start gap-3 text-red-200">
              <StatusIcon status="forbidden" />
              <span>Ruled out by the brand: {shortLabel(i)}</span>
            </li>
          ))}
          {coveredItems.map((i) => (
            <li key={i.id} className="flex items-center gap-3 text-zinc-400">
              <StatusIcon status="said" />
              <span className="truncate">{cueOf(i)}</span>
            </li>
          ))}
        </ul>

        {checking && <Spinner label="Double-checking the take…" />}
        {saveNote && <p className="rounded-lg bg-red-900/70 px-3 py-2 text-sm text-red-100">{saveNote}</p>}
        <div className="flex flex-col gap-2.5">
          {ok ? (
            next ? (
              <Button onClick={() => onNext(next.id)} className="min-h-14 text-lg">
                Next: {next.title} →
              </Button>
            ) : (
              <Button variant="pop" onClick={onReport} className="min-h-14 text-lg">
                All parts done ✓ · See how your shoot went →
              </Button>
            )
          ) : (
            <Button variant="record" onClick={onRetake} className="min-h-14 text-lg">
              <span className="h-2.5 w-2.5 rounded-full bg-white" aria-hidden /> Retake {part?.title}
            </Button>
          )}
          <div className="grid grid-cols-3 gap-2">
            {ok ? (
              <button className={secondary} onClick={onRetake}>
                Retake anyway
              </button>
            ) : take.keep ? (
              <span className={`${secondary} grid place-items-center text-zinc-400`}>Kept</span>
            ) : (
              <button className={secondary} onClick={onKeep}>
                Keep anyway
              </button>
            )}
            <button className={secondary} onClick={onShotList}>
              Shot list
            </button>
            <button className={secondary} onClick={onOpenLog}>
              Take log
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Before the take: what to say in THIS take (opening line, every point in order, brand lines that must be
 * exact, lines to avoid), and the framing / light / sound checks as a slim row. Sits in the page flow above
 * the record button, so nothing hides behind it.
 */
function PreShootCheck({
  project,
  partId,
  framing,
  light,
  sound,
  micAsleep,
  onWakeMic,
  storageNote,
}: {
  project: Project;
  partId: string | null;
  framing: CheckRow;
  light: CheckRow;
  sound: CheckRow;
  micAsleep: boolean;
  onWakeMic: () => void;
  storageNote?: string;
}) {
  const rows: [string, CheckRow][] = [
    ["Framing", framing],
    ["Light", light],
    ["Sound", micAsleep ? { status: "wait", text: "Tap to test the mic" } : sound],
  ];
  const warns = rows.filter(([, r]) => r.status === "warn");
  const idx = partId ? project.beats.findIndex((b) => b.id === partId) : -1;
  const part = idx >= 0 ? project.beats[idx] : null;
  const pts = part
    ? inSayOrder(project.items.filter((i) => i.segmentId === part.id && !i.nonSpoken && i.matchMode !== "forbidden"))
    : [];
  const avoid = part?.isIntegration ? project.items.filter((i) => i.matchMode === "forbidden") : [];
  const total = project.beats.reduce((n, b) => n + (b.targetSec ?? 0), 0);
  return (
    <section
      aria-label="This take"
      className={`glass mx-auto max-h-[52dvh] w-full max-w-2xl overflow-y-auto rounded-2xl p-0 text-left lg:max-h-none lg:overflow-visible ${part?.isIntegration ? "ring-2 ring-amber-400/70" : ""}`}
    >
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-white/10 px-5 py-3">
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold tabular ${part?.isIntegration ? "bg-amber-400 text-zinc-950" : "bg-white/10 text-zinc-300"}`}>
          {part ? `Part ${idx + 1} of ${project.beats.length}` : "One take"}
        </span>
        <h2 className="text-lg font-semibold text-white lg:text-xl">{part ? part.title : "The whole video"}</h2>
        {part?.isIntegration && <span className="text-xs font-semibold uppercase tracking-wider text-amber-300">Brand paid for this</span>}
        <span className="ml-auto text-sm tabular text-zinc-400">
          {part?.targetSec ? `~${part.targetSec}s` : total ? `~${Math.round(total / 6) / 10} min` : ""}
        </span>
      </header>

      <div className="space-y-4 px-5 py-4">
        {part ? (
          <>
            {part.opener && (
              <p className="text-lg leading-snug text-zinc-100 lg:text-xl">
                <span className="mr-2 text-xs font-bold uppercase tracking-wider text-zinc-400">Open with</span>
                <span className="font-semibold">{`“${part.opener}”`}</span>
              </p>
            )}
            {pts.length > 0 && (
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
                  {pts.length === 1 ? "Cover this topic" : `Cover these ${pts.length} topics, in any order`}
                </p>
                <ul className="mt-2 space-y-2">
                  {pts.map((it) => (
                    <li key={it.id} className="flex items-start gap-3">
                      <span className={`mt-[0.6em] h-2 w-2 shrink-0 rounded-full ${it.matchMode === "exact" ? "bg-amber-400" : "bg-emerald-400"}`} aria-hidden />
                      {it.matchMode === "exact" ? (
                        <span className="text-base text-zinc-300 lg:text-lg">
                          <span className="mr-1.5 rounded-md bg-amber-400 px-1.5 font-bold text-zinc-950">{it.textRequired}</span>
                          <span className="text-xs font-bold uppercase tracking-wide text-amber-300">say it exactly</span>
                        </span>
                      ) : (
                        <span className="text-base leading-snug text-zinc-300 lg:text-lg">
                          <b className="text-zinc-100">{cueOf(it)}</b>
                          {pointerText(it) !== cueOf(it) && <span className="hidden text-zinc-400 sm:inline"> · {pointerText(it)}</span>}
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {avoid.length > 0 && (
              <p className="flex flex-wrap items-center gap-1.5 text-sm">
                <span className="mr-1 text-xs font-bold uppercase tracking-wider text-red-300">Never say</span>
                {avoid.map((f) => (
                  <span key={f.id} className="rounded-full border border-red-400/60 px-2 py-0.5 text-red-200 line-through decoration-red-400">
                    {(f.short ?? f.textRequired).replace(/[“”"]/g, "")}
                  </span>
                ))}
              </p>
            )}
          </>
        ) : (
          <p className="text-base text-zinc-300">{project.beats.map((b) => b.title).join(" → ")}</p>
        )}
      </div>

      <footer className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/10 px-5 py-2.5 text-sm">
        {rows.map(([k, r]) => (
          <button
            key={k}
            type="button"
            onClick={k === "Sound" && micAsleep ? onWakeMic : undefined}
            title={r.text}
            className={`flex items-center gap-1.5 ${k === "Sound" && micAsleep ? "underline underline-offset-4" : "cursor-default"}`}
          >
            <span className={`font-bold ${r.status === "ok" ? "text-emerald-400" : r.status === "warn" ? "text-amber-300" : "animate-pulse text-zinc-500"}`} aria-hidden>
              {r.status === "ok" ? "✓" : r.status === "warn" ? "!" : "•"}
            </span>
            <span className={r.status === "warn" ? "font-semibold text-amber-200" : "text-zinc-300"}>{k}</span>
          </button>
        ))}
        <span className="ml-auto hidden text-xs text-zinc-400 sm:inline">
          Ready? Press <kbd className="rounded border border-zinc-600 px-1 font-mono">Space</kbd> or the red button
        </span>
        {warns.length > 0 && (
          <p className="basis-full text-sm text-amber-200">
            {warns.map(([k, r]) => `${k}: ${r.text}`).join(" · ")}
          </p>
        )}
        {storageNote && <p className="basis-full text-sm text-amber-200">Storage: {storageNote}</p>}
      </footer>
    </section>
  );
}
