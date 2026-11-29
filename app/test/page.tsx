"use client";
// M2 audio-only test page: live transcript, latency, and the demo checklist matching live.
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Button, Card, shortLabel, STATUS_META } from "@/components/ui";
import { createSttSession, keytermsFor, type SttProvider, type SttSession } from "@/lib/stt/client";
import { getMedia, stopStream } from "@/lib/media";
import { CoverageEngine } from "@/lib/match/engine";
import { DEMO_ITEMS } from "@/lib/demo";
import { fmtMs } from "@/lib/match/transcript";
import type { Coverage, TranscriptSegment } from "@/lib/types";

type Health = { llm: boolean; stt: SttProvider; sttProviders: SttProvider[]; db: boolean };

export default function TestPage() {
  const [health, setHealth] = useState<Health | null>(null);
  const [provider, setProvider] = useState<SttProvider | undefined>();
  const [lang, setLang] = useState("ta-en");
  const [running, setRunning] = useState(false);
  const [finals, setFinals] = useState<TranscriptSegment[]>([]);
  const [partial, setPartial] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [stats, setStats] = useState<{ connectMs?: number; firstPartialMs?: number; lastPartialLagMs?: number; finals: number }>({ finals: 0 });
  const [coverage, setCoverage] = useState<Coverage>({});
  const sess = useRef<SttSession | null>(null);
  const stream = useRef<MediaStream | null>(null);
  const speechStart = useRef<number | null>(null);
  const t0 = useRef(0);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => r.json())
      .then((h: Health) => {
        setHealth(h);
        setProvider(h.stt);
      })
      .catch(() => {});
  }, []);

  const start = async () => {
    setErr(null);
    setFinals([]);
    setPartial("");
    setStats({ finals: 0 });
    const m = await getMedia({ video: false });
    if (!m.ok) return setErr(m.message);
    stream.current = m.stream;
    t0.current = performance.now();
    const engine = new CoverageEngine({ items: DEMO_ITEMS });
    engine.onChange(setCoverage);
    setCoverage({ ...engine.coverage });
    try {
      const s = createSttSession({ provider, keyterms: keytermsFor(DEMO_ITEMS), languageHint: lang });
      s.onLevel((l) => {
        if (l > 0.08 && speechStart.current === null) speechStart.current = performance.now();
      });
      s.onPartial((seg) => {
        setPartial(seg.text);
        setStats((st) => ({
          ...st,
          firstPartialMs: st.firstPartialMs ?? Math.round(performance.now() - (speechStart.current ?? t0.current)),
        }));
      });
      s.onFinal((seg) => {
        setFinals((f) => [...f, seg]);
        setPartial("");
        engine.addFinal(seg);
        setStats((st) => ({ ...st, finals: st.finals + 1 }));
      });
      s.onError((e) => setErr(e));
      s.onNotice((m) => setErr(m));
      await s.start(m.stream, { languageHint: lang });
      setStats((st) => ({ ...st, connectMs: Math.round(performance.now() - t0.current) }));
      sess.current = s;
      speechStart.current = null;
      setRunning(true);
    } catch (e) {
      setErr((e as Error).message);
      stopStream(m.stream);
    }
  };
  const stop = async () => {
    await sess.current?.stop();
    stopStream(stream.current);
    setRunning(false);
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col gap-4 px-4 py-6">
      <Link href="/" className="text-sm text-zinc-400">
        ← Home
      </Link>
      <h1 className="text-xl font-bold">Mic &amp; transcription test</h1>
      <p className="text-sm text-zinc-400">
        Audio only. Say something like &ldquo;This video is sponsored by NimbuFresh, use code NIMBU20 for twenty percent off&rdquo; and watch the demo checklist tick.
      </p>
      {health && (
        <p className="text-xs text-zinc-500">
          Speech recognition: {health.sttProviders.join(", ")}. AI checks: {health.llm ? "on" : "off"}. Sharing: {health.db ? "on" : "off"}.
        </p>
      )}
      <div className="flex gap-2 text-sm">
        <select value={provider} onChange={(e) => setProvider(e.target.value as SttProvider)} disabled={running} className="min-h-11 flex-1 rounded-lg border border-zinc-700 bg-zinc-800 px-2">
          {(health?.sttProviders ?? ["webspeech"]).map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <select value={lang} onChange={(e) => setLang(e.target.value)} disabled={running} className="min-h-11 rounded-lg border border-zinc-700 bg-zinc-800 px-2">
          <option value="ta-en">Tamil + English</option>
          <option value="ta">Tamil</option>
          <option value="en">English</option>
        </select>
      </div>
      <Button onClick={running ? stop : start} variant={running ? "danger" : "primary"} className="min-h-14">
        {running ? "Stop" : "Start listening"}
      </Button>
      {err && <p className="text-sm text-red-300">{err}</p>}
      <Card className="space-y-1 text-xs text-zinc-400">
        <p>Mic ready: {stats.connectMs ?? "–"} ms (audio is queued until transcription connects)</p>
        <p>First partial after speech: {stats.firstPartialMs ?? "–"} ms (target ≤ 1500)</p>
        <p>Final segments: {stats.finals}</p>
      </Card>
      <div className="flex flex-wrap gap-1.5">
        {DEMO_ITEMS.filter((i) => !i.nonSpoken && (i.matchMode !== "forbidden" || coverage[i.id]?.status === "forbidden")).map((i) => {
          const st = coverage[i.id]?.status ?? "missing";
          return (
            <span key={i.id} className={`rounded-full border px-2 py-0.5 text-xs ${STATUS_META[st].chip}`}>
              {STATUS_META[st].icon} {shortLabel(i)}
            </span>
          );
        })}
      </div>
      <p className="text-xs text-zinc-500">Only exact items (brand, code, URL) tick here; meaning-based lines need the full Record flow.</p>
      <Card className="min-h-40 space-y-1 text-sm">
        {finals.map((f) => (
          <p key={f.id}>
            <span className="mr-2 font-mono text-xs text-zinc-500">{fmtMs(f.startMs)}</span>
            {f.text}
          </p>
        ))}
        {partial && <p className="text-zinc-500">{partial}</p>}
      </Card>
    </main>
  );
}
