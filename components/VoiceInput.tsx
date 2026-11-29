"use client";
// Speak-to-text input: used for the spoken brief, add-item-by-voice, plan idea and edits.
import { useEffect, useRef, useState } from "react";
import { createSttSession, type SttSession } from "@/lib/stt/client";
import { getMedia, stopStream } from "@/lib/media";
import { segmentText } from "@/lib/match/transcript";
import { MicIcon } from "@/components/ui";
import type { TranscriptSegment } from "@/lib/types";

/** Auto-stop dictation after 2 minutes so a forgotten tab can't stream (and bill) STT for hours (cost review F5). */
const MAX_MS = 2 * 60_000;

export function VoiceInput({
  onText,
  label = "Speak",
  hint,
  keyterms = [],
  compact = false,
  languageHint = "ta-en",
}: {
  onText: (text: string) => void;
  label?: string;
  hint?: string;
  keyterms?: string[];
  compact?: boolean;
  /** N1: speech-to-text hint for the project's language (sttHint in lib/match/lang.ts). Default Tanglish. */
  languageHint?: string;
}) {
  const [state, setState] = useState<"idle" | "starting" | "listening" | "stopping">("idle");
  const [finals, setFinals] = useState<TranscriptSegment[]>([]);
  const [partial, setPartial] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [level, setLevel] = useState(0);
  const sess = useRef<SttSession | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const autoStop = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopRef = useRef<() => void>(() => {});
  const [capped, setCapped] = useState(false);

  useEffect(
    () => () => {
      if (autoStop.current) clearTimeout(autoStop.current);
      sess.current?.stop();
      stopStream(stream.current);
    },
    [],
  );

  const start = async () => {
    setError(null);
    setCapped(false);
    setFinals([]);
    setPartial("");
    setState("starting");
    const m = await getMedia({ video: false });
    if (!m.ok) {
      setError(m.message);
      setState("idle");
      return;
    }
    stream.current = m.stream;
    try {
      const s = await createSttSession({ keyterms, languageHint });
      s.onPartial((seg) => setPartial(seg.text));
      s.onFinal((seg) => {
        setFinals((f) => [...f, seg]);
        setPartial("");
      });
      s.onLevel((l) => setLevel(l));
      s.onError((msg) => setError(msg));
      await s.start(m.stream, { languageHint });
      sess.current = s;
      setState("listening");
      autoStop.current = setTimeout(() => {
        setCapped(true);
        stopRef.current();
      }, MAX_MS);
    } catch (e) {
      setError((e as Error).message);
      stopStream(m.stream);
      setState("idle");
    }
  };

  const stop = async () => {
    if (autoStop.current) clearTimeout(autoStop.current);
    autoStop.current = null;
    if (!sess.current) return;
    setState("stopping");
    const segs = (await sess.current?.stop()) ?? [];
    stopStream(stream.current);
    sess.current = null;
    const text = segs.map(segmentText).join(" ").trim() || [...finals.map(segmentText), partial].join(" ").trim();
    setState("idle");
    setPartial("");
    if (text) onText(text);
    else setError("Didn't catch anything. Try again, a little closer to the mic.");
  };

  useEffect(() => {
    stopRef.current = () => void stop();
  });

  const live = [...finals.map((f) => f.text), partial].join(" ").trim();

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={state === "listening" ? stop : start}
        disabled={state === "starting" || state === "stopping"}
        className={`flex w-full items-center justify-center gap-2 rounded-md border px-4 ${compact ? "min-h-10 py-2" : "min-h-12 py-3"} text-[15px] font-medium transition-colors ${
          state === "listening" ? "border-red-500 bg-red-500/10 text-red-200" : "border-zinc-700 bg-zinc-900 text-zinc-100 hover:border-zinc-500"
        }`}
      >
        {state === "listening" ? (
          <span className="h-2.5 w-2.5 rounded-full bg-red-500" style={{ boxShadow: `0 0 0 ${Math.round(level * 14)}px rgba(216,58,44,0.25)` }} />
        ) : (
          <MicIcon />
        )}
        {state === "idle" && label}
        {state === "starting" && "Starting mic…"}
        {state === "listening" && "Listening. Tap when you're done"}
        {state === "stopping" && "Finishing…"}
      </button>
      {hint && state === "idle" && !error && <p className="text-xs text-zinc-500">{hint}</p>}
      {(state === "listening" || state === "stopping") && (
        <p className="min-h-6 border-l-2 border-red-500 pl-3 font-script text-sm text-zinc-200">{live || <span className="text-zinc-500">Start speaking…</span>}</p>
      )}
      {capped && state === "idle" && !error && <p className="text-xs text-zinc-500">Stopped after 2 minutes. Tap again to keep going.</p>}
      {error && <p className="text-sm text-red-300">{error}</p>}
    </div>
  );
}
