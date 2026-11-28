"use client";
// Hands-on boxes for the walkthrough: the viewer tries OnCue's checks themselves.
//   CodeTry: the real exact matcher, in the browser (codes, links, names must match exactly; digits never fudged).
//   MeaningTry: the real live AI judge (/api/judge), on the viewer's own wording of one of the creator's points.
import { useMemo, useState } from "react";
import { CoverageEngine } from "@/lib/match/engine";
import { cueOf } from "@/components/hud";
import { StatusIcon } from "@/components/ui";
import type { ItemCoverage, MustSayItem, Project, TranscriptSegment } from "@/lib/types";

function asSegment(text: string): TranscriptSegment {
  const ws = text.trim().split(/\s+/).filter(Boolean);
  return { id: "try", text, startMs: 0, endMs: ws.length * 300, isFinal: true, words: ws.map((w, i) => ({ w, startMs: i * 300, endMs: i * 300 + 260 })) };
}

export function CodeTry({ project }: { project: Project }) {
  const items = useMemo(() => project.items.filter((i) => i.matchMode === "exact" && !/^s\d+-/.test(i.id) && i.kind === "promo_code"), [project]);
  const [text, setText] = useState("use code NIMBU 25 for twenty percent off");
  const cov = useMemo(() => {
    if (!text.trim()) return {} as Record<string, ItemCoverage>;
    const e = new CoverageEngine({ items });
    e.addFinal(asSegment(text));
    return e.coverage;
  }, [text, items]);
  const presets = ["use code NIMBU 25 for twenty percent off", "use code nimbu twenty for twenty percent off", "the code is N I M B U 2 0", "use code NIMBU 2 zero"];
  return (
    <div className="rise space-y-3 rounded-2xl border border-sky-400/40 bg-sky-400/[.06] p-5">
      <p className="font-mono text-xs uppercase tracking-widest text-sky-300">Try it yourself · the code check</p>
      <p className="text-sm text-zinc-300">Type what a creator might say. This is OnCue&apos;s real matcher, running in your browser: the brand&apos;s code is <b className="text-white">NIMBU20</b>.</p>
      <input
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-zinc-100 outline-none focus:border-sky-400"
        aria-label="What the creator says"
      />
      <div className="flex flex-wrap gap-1.5">
        {presets.map((p) => (
          <button key={p} onClick={() => setText(p)} className="rounded-full border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:border-zinc-500">
            {p}
          </button>
        ))}
      </div>
      {items.map((i) => {
        const c = cov[i.id];
        const st = c?.status ?? "missing";
        return (
          <p key={i.id} className="flex items-center gap-2 text-sm">
            <StatusIcon status={st} />
            <span className="font-semibold text-white">{i.textRequired}</span>
            <span className={st === "said" ? "text-emerald-300" : st === "maybe" ? "text-amber-300" : "text-zinc-500"}>
              {st === "said" ? "ticked: exact match" : st === "maybe" ? `not ticked: heard “${c?.heard}”, the digits don't match` : "not heard"}
            </span>
          </p>
        );
      })}
    </div>
  );
}

type JudgeOut = { covered: { itemId: string; evidenceQuote: string; confidence: "high" | "medium" }[]; ms?: number; error?: string };

export function MeaningTry({ project, partId }: { project: Project; partId?: string }) {
  const points = useMemo(() => project.items.filter((i) => i.matchMode === "semantic" && (!partId || i.segmentId === partId)), [project, partId]);
  const [pid, setPid] = useState(points[0]?.id ?? "");
  const item: MustSayItem | undefined = points.find((p) => p.id === pid) ?? points[0];
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [out, setOut] = useState<JudgeOut | null>(null);
  const check = async () => {
    if (!item || !text.trim()) return;
    setBusy(true);
    setOut(null);
    try {
      const res = await fetch("/api/judge", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          items: [{ id: item.id, kind: item.kind, textRequired: item.textRequired, matchMode: "semantic", own: true }],
          beats: [],
          newText: text,
          context: "",
          transcript: text,
        }),
      });
      const j = await res.json();
      setOut(res.ok ? j : { covered: [], error: j.error ?? "The AI check isn't available right now." });
    } catch {
      setOut({ covered: [], error: "The AI check isn't available right now." });
    } finally {
      setBusy(false);
    }
  };
  const hit = out?.covered.find((c) => c.itemId === item?.id);
  return (
    <div className="rise space-y-3 rounded-2xl border border-sky-400/40 bg-sky-400/[.06] p-5">
      <p className="font-mono text-xs uppercase tracking-widest text-sky-300">Try it yourself · say it your way</p>
      <p className="text-sm text-zinc-300">Pick one of her notes and say it in your own words. This calls OnCue&apos;s real live AI judge, the same one used while recording.</p>
      <select
        value={item?.id}
        onChange={(e) => {
          setPid(e.target.value);
          setOut(null);
        }}
        className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-zinc-100 outline-none focus:border-sky-400"
        aria-label="Her note"
      >
        {points.map((p) => (
          <option key={p.id} value={p.id}>
            {p.textRequired}
          </option>
        ))}
      </select>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        placeholder={item ? `e.g. a different way to say “${cueOf(item)}”` : ""}
        className="w-full rounded-xl border border-zinc-700 bg-zinc-950 px-3 py-2.5 text-zinc-100 outline-none placeholder:text-zinc-600 focus:border-sky-400"
        aria-label="Your words"
      />
      <button onClick={check} disabled={busy || !text.trim()} className="w-full rounded-xl bg-sky-400 py-2.5 font-semibold text-zinc-950 hover:bg-sky-300 disabled:opacity-40">
        {busy ? "Asking the AI…" : "Check with the AI"}
      </button>
      {out &&
        (out.error ? (
          <p className="text-sm text-amber-300">{out.error}</p>
        ) : hit ? (
          <p className="text-sm">
            <span className={hit.confidence === "high" ? "font-semibold text-emerald-300" : "font-semibold text-amber-300"}>
              {hit.confidence === "high" ? "✓ Ticked" : "? Not sure yet, so not ticked"}
            </span>
            <span className="text-zinc-400"> · quoting your words: </span>
            <span className="text-zinc-100">&ldquo;{hit.evidenceQuote}&rdquo;</span>
            {out.ms ? <span className="text-zinc-500"> · {(out.ms / 1000).toFixed(1)} s</span> : null}
          </p>
        ) : (
          <p className="text-sm text-zinc-400">Not ticked: the AI didn&apos;t find that point in your words.{out.ms ? ` (${(out.ms / 1000).toFixed(1)} s)` : ""}</p>
        ))}
    </div>
  );
}
